require('dotenv').config()

const express = require('express')
const cors = require('cors')
const bcrypt = require('bcryptjs')
const jwt = require('jsonwebtoken')
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const multer = require('multer')
const { createUserRateLimiter } = require('./middleware/userRateLimit')
const { UPLOAD_MAX_BYTES, UploadValidationError, validateUploadedFile } = require('./uploadSecurity')
const { query } = require('./db')
const { schemes } = require('./data')
const {
  analyzeReport,
  analyzeImaging,
  analyzeBrainMRI,
  canUseBrainMRI,
  analyzeDermatology,
  ModalityValidationError,
  MRIUnavailableError,
  ReportTextUnreadableError,
} = require('./ml/analyzer')
const { sendPasswordResetEmail } = require('./email')

const app = express()
const defaultDevelopmentOrigins = ['http://localhost:3000', 'http://127.0.0.1:3000', 'http://localhost:5173', 'http://127.0.0.1:5173']
const configuredFrontendOrigins = process.env.FRONTEND_ORIGINS
  ? process.env.FRONTEND_ORIGINS.split(',').map((origin) => origin.trim()).filter(Boolean)
  : process.env.NODE_ENV === 'production'
    ? (process.env.FRONTEND_URL ? [process.env.FRONTEND_URL] : [])
    : [...(process.env.FRONTEND_URL ? [process.env.FRONTEND_URL] : []), ...defaultDevelopmentOrigins]
const frontendOrigins = new Set(
  configuredFrontendOrigins,
)
app.use(cors({ origin: (origin, callback) => callback(null, !origin || frontendOrigins.has(origin)) }))
app.use(express.json({ limit: process.env.JSON_BODY_LIMIT || '1mb' }))

const uploadDirectory = path.join(__dirname, '..', 'uploads')
fs.mkdirSync(uploadDirectory, { recursive: true })

const allowedMimeTypes = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
const upload = multer({
  dest: uploadDirectory,
  limits: { fileSize: UPLOAD_MAX_BYTES },
  fileFilter: (req, file, callback) => {
    if (!allowedMimeTypes.has(file.mimetype)) {
      return callback(new UploadValidationError(415, 'UPLOAD_UNSUPPORTED_TYPE', 'The uploaded file type is not supported.'))
    }
    return callback(null, true)
  },
})
const analysisRateLimit = createUserRateLimiter({
  max: positiveInteger(process.env.ANALYSIS_RATE_LIMIT_MAX, 20),
  windowMs: positiveInteger(process.env.ANALYSIS_RATE_LIMIT_WINDOW_MS, 60_000),
})

async function removeTemporaryUpload(file, label) {
  if (!file?.path) return
  try {
    await fs.promises.unlink(file.path)
  } catch (error) {
    if (error.code === 'ENOENT') return
    console.error(`[${label}] Could not remove temporary upload.`)
    throw error
  }
}

async function withTemporaryUpload(file, label, analyze) {
  try {
    return await analyze()
  } finally {
    await removeTemporaryUpload(file, label)
  }
}

async function validateUploadContent(req, res, next) {
  if (!req.file) return next()
  try {
    req.file.detectedMimeType = await validateUploadedFile(req.file)
    return next()
  } catch (error) {
    try {
      await removeTemporaryUpload(req.file, 'upload validation')
    } catch {
      return res.status(500).json({ message: 'The temporary upload could not be securely removed.' })
    }
    return res.status(error.statusCode || 500).json({
      code: error.code || 'UPLOAD_PROCESSING_FAILED',
      message: error.message || 'The uploaded file could not be validated.',
    })
  }
}

function positiveInteger(raw, fallback) {
  const value = Number(raw)
  return Number.isSafeInteger(value) && value > 0 ? value : fallback
}

async function requireAiProcessingConsent(req, res, label) {
  if (req.body?.aiProcessingConsent === true || req.body?.aiProcessingConsent === 'true') return true
  try {
    await removeTemporaryUpload(req.file, label)
  } catch {
    res.status(500).json({ message: 'The temporary upload could not be securely removed.' })
    return false
  }
  res.status(400).json({ message: 'Confirm the AI processing notice before analysis.' })
  return false
}

/* ─── In-memory development store ─── */
const users = []
const memorySessionVersions = new Map()
const memoryAnalyses = new Map()
const databaseEnabled = Boolean(process.env.DATABASE_URL)
if (process.env.NODE_ENV === 'production' && !databaseEnabled) {
  throw new Error('DATABASE_URL is required in production so medical records are persisted with an owner.')
}
if (process.env.NODE_ENV === 'production' && !process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET is required in production.')
}
if (process.env.NODE_ENV === 'production' && process.env.ML_API_URL && !process.env.ML_API_KEY) {
  throw new Error('ML_API_KEY is required when the production ML service is configured.')
}
function getJwtSecret() {
  const secret = process.env.JWT_SECRET
  return typeof secret === 'string' && secret.trim() ? secret.trim() : null
}
const allowedBiologicalSexes = new Set(['female', 'male', 'other', 'intersex', 'unknown', 'prefer_not_to_say'])
const allowedPregnancyStatuses = new Set(['pregnant', 'not_pregnant', 'not_applicable', 'unknown'])
const profileSelect = `SELECT id, name, email, mobile, avatar, state, district, dob::text AS dob, gender,
  biological_sex AS "biologicalSex", blood_group AS "bloodGroup",
  height_cm AS "heightCm", weight_kg AS "weightKg",
  existing_conditions AS "existingConditions", current_medications AS "currentMedications",
  known_allergies AS "knownAllergies", pregnancy_status AS "pregnancyStatus",
  created_at AS "joinedAt" FROM users`

function createToken(userId, sessionVersion = 0) {
  const secret = getJwtSecret()
  if (!secret) throw new Error('JWT_SECRET is not configured.')
  return jwt.sign({ sub: String(userId), sessionVersion }, secret, { algorithm: 'HS256', expiresIn: '7d' })
}

function publicUser(storedUser) {
  const { password, ...safeUser } = storedUser
  return { ...safeUser, profileComplete: isProfileComplete(safeUser) }
}

function isValidDob(value) {
  if (!value) return false
  const date = value instanceof Date ? value : new Date(`${String(value).slice(0, 10)}T00:00:00Z`)
  return Number.isFinite(date.getTime()) && date <= new Date()
}

function isProfileComplete(profile) {
  return Boolean(
    typeof profile.name === 'string' &&
    profile.name.trim() &&
    isValidDob(profile.dob) &&
    allowedBiologicalSexes.has(profile.biologicalSex)
  )
}

function profileWithCompletion(profile) {
  return { ...profile, profileComplete: isProfileComplete(profile) }
}

function ageDaysFromDob(value) {
  if (!isValidDob(value)) return null
  const dob = value instanceof Date
    ? new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()))
    : new Date(`${String(value).slice(0, 10)}T00:00:00Z`)
  const today = new Date()
  const todayUtc = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())
  return Math.floor((todayUtc - dob.getTime()) / 86400000)
}

function validateProfileUpdate(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return 'Profile data must be an object.'
  if (Object.hasOwn(body, 'name') && (typeof body.name !== 'string' || !body.name.trim())) return 'Full name is required.'
  if (Object.hasOwn(body, 'dob') && body.dob !== '' && body.dob !== null) {
    if (typeof body.dob !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(body.dob) || !isValidDob(body.dob) ||
      new Date(`${body.dob}T00:00:00Z`).toISOString().slice(0, 10) !== body.dob) {
      return 'Enter a valid date of birth that is not in the future.'
    }
  }
  if (Object.hasOwn(body, 'biologicalSex') && body.biologicalSex !== '' && body.biologicalSex !== null &&
    !allowedBiologicalSexes.has(body.biologicalSex)) return 'Choose a valid biological sex option.'
  if (Object.hasOwn(body, 'pregnancyStatus') && body.pregnancyStatus !== '' && body.pregnancyStatus !== null &&
    !allowedPregnancyStatuses.has(body.pregnancyStatus)) return 'Choose a valid pregnancy status option.'
  for (const [field, minimum, maximum] of [['heightCm', 30, 260], ['weightKg', 0.3, 500]]) {
    if (!Object.hasOwn(body, field) || body[field] === '' || body[field] === null) continue
    const value = Number(body[field])
    if (!Number.isFinite(value) || value < minimum || value > maximum) return `Enter a valid ${field === 'heightCm' ? 'height' : 'weight'}.`
  }
  for (const field of ['existingConditions', 'currentMedications', 'knownAllergies']) {
    if (Object.hasOwn(body, field) && body[field] !== null &&
      (typeof body[field] !== 'string' || body[field].length > 4000)) return `${field} must be 4,000 characters or fewer.`
  }
  return null
}

async function loadProfile(userId) {
  if (!databaseEnabled) {
    const storedUser = users.find(({ id }) => String(id) === userId)
    return storedUser ? publicUser(storedUser) : null
  }
  const result = await query(`${profileSelect} WHERE id = $1`, [userId])
  return result.rowCount ? profileWithCompletion(result.rows[0]) : null
}

async function requireAuth(req, res, next) {
  const authHeader = req.headers.authorization
  const match = typeof authHeader === 'string' ? authHeader.match(/^Bearer\s+(.+)$/i) : null
  const token = match ? match[1].trim() : ''
  if (!token) return res.status(401).json({ message: 'Authentication is required.' })

  const secret = getJwtSecret()
  if (!secret) {
    return res.status(503).json({ message: 'Authentication is unavailable because JWT_SECRET is not configured.' })
  }

  try {
    const payload = jwt.verify(token, secret, { algorithms: ['HS256'] })
    if (typeof payload.sub !== 'string' || !/^[1-9]\d*$/.test(payload.sub)) {
      return res.status(401).json({ message: 'Your session is invalid or has expired.' })
    }
    if (databaseEnabled) {
      const { rows } = await query('SELECT session_version FROM users WHERE id = $1', [payload.sub])
      // Tokens issued before versioning expire at the first reset or logout.
      if (!rows.length || rows[0].session_version !== (payload.sessionVersion ?? 0)) {
        return res.status(401).json({ message: 'Your session is invalid or has expired.' })
      }
    } else if ((memorySessionVersions.get(payload.sub) ?? 0) !== (payload.sessionVersion ?? 0)) {
      return res.status(401).json({ message: 'Your session is invalid or has expired.' })
    }
    req.userId = payload.sub
    req.sessionVersion = payload.sessionVersion ?? 0
  } catch {
    return res.status(401).json({ message: 'Your session is invalid or has expired.' })
  }
  next()
}

async function requireCompleteProfile(req, res, next) {
  try {
    const profile = await loadProfile(req.userId)
    if (!profile) return res.status(404).json({ message: 'User not found.' })
    if (!profile.profileComplete) {
      return res.status(403).json({
        code: 'PROFILE_INCOMPLETE',
        message: 'Complete your patient profile before accessing this feature.',
      })
    }
    req.patientProfile = profile
    next()
  } catch {
    return res.status(503).json({ message: 'Authentication database is unavailable.' })
  }
}

async function saveAnalysis(result, userId) {
  if (!/^[1-9]\d*$/.test(String(userId))) throw new Error('Authenticated owner is required to save analysis.')
  if (databaseEnabled) {
    await query(
      'INSERT INTO analyses (id, user_id, type, file_name, analyzed_at, result) VALUES ($1, $2, $3, $4, $5, $6)',
      [result.id, userId, result.type, result.fileName, result.analyzedAt, result]
    )
    return
  }
  memoryAnalyses.set(result.id, { userId: String(userId), result })
}

/* ─── POST /api/auth/register ─── */
app.post('/api/auth/register', async (req, res) => {
  if (!getJwtSecret()) {
    return res.status(503).json({ message: 'Authentication is unavailable because JWT_SECRET is not configured.' })
  }
  const { name, email, mobile, country, password } = req.body

  if (!name || !email || !mobile || !password) {
    return res.status(400).json({ message: 'All fields are required.' })
  }

  const normalizedCountry = country ? country.trim() : '+91'

  if (databaseEnabled) {
    const existing = await query('SELECT id FROM users WHERE email = $1 OR (mobile = $2 AND (country = $3 OR ($3 IS NULL AND country IS NULL)))', [email, mobile, normalizedCountry])
    if (existing.rowCount) return res.status(409).json({ message: 'An account with these details already exists.' })

    const passwordHash = await bcrypt.hash(password, 12)
    const result = await query(
      'INSERT INTO users (name, email, mobile, country, password_hash) VALUES ($1, $2, $3, $4, $5) RETURNING id, name, email, mobile, country, created_at',
      [name, email, mobile, normalizedCountry, passwordHash]
    )
    const createdUser = result.rows[0]
    return res.status(201).json({ message: 'Account created successfully.', token: createToken(createdUser.id), user: createdUser })
  }

  if (users.find(u => u.email === email)) return res.status(409).json({ message: 'An account with this email already exists.' })
  if (users.find(u => u.mobile === mobile && (u.country === normalizedCountry || !u.country))) return res.status(409).json({ message: 'An account with this mobile number already exists.' })

  const createdUser = {
    id: users.length + 1,
    name,
    email,
    mobile,
    country: normalizedCountry,
    password,
    avatar: null,
    state: null,
    district: null,
    dob: null,
    gender: null,
    biologicalSex: null,
    bloodGroup: null,
    heightCm: null,
    weightKg: null,
    existingConditions: null,
    currentMedications: null,
    knownAllergies: null,
    pregnancyStatus: null,
    createdAt: new Date().toISOString(),
  }
  users.push(createdUser)

  res.status(201).json({ message: 'Account created successfully.', token: createToken(createdUser.id), user: { ...createdUser, password: undefined } })
})

/* ─── POST /api/auth/login ─── */
app.post('/api/auth/login', async (req, res) => {
  if (!getJwtSecret()) {
    return res.status(503).json({ message: 'Authentication is unavailable because JWT_SECRET is not configured.' })
  }
  const { identifier, country, password } = req.body

  if (!identifier || !password) {
    return res.status(400).json({ message: 'Identifier and password are required.' })
  }

  const normalizedIdentifier = identifier.trim()
  const normalizedCountry = country ? country.trim() : null

  if (databaseEnabled) {
    const result = await query(
      `SELECT id, name, email, mobile, country, password_hash, session_version, created_at
       FROM users
       WHERE email = $1
          OR (mobile = $1 AND ($2::text IS NULL OR country = $2 OR country IS NULL))`,
      [normalizedIdentifier, normalizedCountry]
    )
    const storedUser = result.rows[0]
    if (!storedUser || !(await bcrypt.compare(password, storedUser.password_hash))) return res.status(401).json({ message: 'Invalid credentials. Please check your details and try again.' })
    const { password_hash: ignoredPasswordHash, session_version, ...safeUser } = storedUser
    return res.json({ message: 'Login successful.', token: createToken(storedUser.id, session_version), user: safeUser })
  }

  const storedUser = users.find(u =>
    (u.email === normalizedIdentifier || (u.mobile === normalizedIdentifier && (!normalizedCountry || !u.country || u.country === normalizedCountry))) &&
    u.password === password
  )

  if (!storedUser) {
    return res.status(401).json({ message: 'Invalid credentials. Please check your details and try again.' })
  }

  res.json({ message: 'Login successful.', token: createToken(storedUser.id, memorySessionVersions.get(String(storedUser.id))), user: { ...storedUser, password: undefined } })
})

app.post('/api/auth/logout', requireAuth, async (req, res, next) => {
  try {
    // Compare the issuing version so a repeated request cannot revoke a later login.
    if (databaseEnabled) {
      await query(
        'UPDATE users SET session_version = session_version + 1 WHERE id = $1 AND session_version = $2',
        [req.userId, req.sessionVersion],
      )
    } else {
      memorySessionVersions.set(req.userId, req.sessionVersion + 1)
    }
    res.json({ message: 'Signed out.' })
  } catch (error) {
    next(error)
  }
})

app.post('/api/auth/forgot-password', async (req, res) => {
  const email = req.body?.email?.trim()
  if (!email) return res.status(400).json({ message: 'Email is required.' })
  if (databaseEnabled) {
    const result = await query('SELECT id, name, email FROM users WHERE email = $1', [email])
    if (result.rowCount) {
      const rawToken = crypto.randomBytes(32).toString('hex')
      const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex')
      await query('UPDATE password_reset_tokens SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL', [result.rows[0].id])
      await query('INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, NOW() + INTERVAL \'1 hour\')', [result.rows[0].id, tokenHash])
      try {
        await sendPasswordResetEmail({ to: result.rows[0].email, name: result.rows[0].name, token: rawToken })
      } catch {
        await query('UPDATE password_reset_tokens SET used_at = NOW() WHERE token_hash = $1', [tokenHash])
        console.error('[password-reset] Email delivery failed.')
      }
    }
  }
  res.json({ message: 'If an account exists for that email, reset instructions will be sent.' })
})

app.post('/api/auth/reset-password', async (req, res) => {
  const { token, password } = req.body || {}
  if (typeof token !== 'string' || !token || typeof password !== 'string' || password.length < 8) return res.status(400).json({ message: 'A valid token and password of at least 8 characters are required.' })
  if (!databaseEnabled) return res.status(503).json({ message: 'Password reset requires PostgreSQL.' })

  const tokenHash = crypto.createHash('sha256').update(token).digest('hex')
  const tokenResult = await query('SELECT id FROM password_reset_tokens WHERE token_hash = $1 AND used_at IS NULL AND expires_at > NOW()', [tokenHash])
  if (!tokenResult.rowCount) return res.status(400).json({ message: 'This reset link is invalid or has expired.' })

  const passwordHash = await bcrypt.hash(password, 12)
  // Claim the link and revoke prior sessions in the same database statement.
  const changed = await query(
    `WITH claimed AS (
       UPDATE password_reset_tokens SET used_at = NOW()
       WHERE id = $1 AND used_at IS NULL AND expires_at > NOW()
       RETURNING user_id
     )
     UPDATE users SET password_hash = $2, updated_at = NOW(), session_version = session_version + 1
     FROM claimed WHERE users.id = claimed.user_id`,
    [tokenResult.rows[0].id, passwordHash],
  )
  if (!changed.rowCount) return res.status(400).json({ message: 'This reset link is invalid or has expired.' })
  res.json({ message: 'Password reset successfully. You can now sign in.' })
})

app.get('/api/profile', requireAuth, async (req, res) => {
  const profile = await loadProfile(req.userId)
  if (!profile) return res.status(404).json({ message: 'User not found.' })
  res.json(canUseBrainMRI(req.userId) ? { ...profile, mriDemo: true } : profile)
})

app.put('/api/profile', requireAuth, async (req, res) => {
  const validationError = validateProfileUpdate(req.body)
  if (validationError) return res.status(400).json({ message: validationError })
  if (!databaseEnabled) {
    const storedUser = users.find(({ id }) => String(id) === req.userId)
    if (!storedUser) return res.status(404).json({ message: 'User not found.' })
    const editableFields = [
      'name', 'mobile', 'avatar', 'state', 'district', 'dob', 'gender', 'biologicalSex', 'bloodGroup',
      'heightCm', 'weightKg', 'existingConditions', 'currentMedications', 'knownAllergies', 'pregnancyStatus',
    ]
    for (const field of editableFields) {
      if (!Object.hasOwn(req.body, field)) continue
      if (['dob', 'biologicalSex', 'heightCm', 'weightKg', 'existingConditions', 'currentMedications', 'knownAllergies', 'pregnancyStatus'].includes(field) && req.body[field] === '') {
        storedUser[field] = null
      } else if (['heightCm', 'weightKg'].includes(field) && req.body[field] !== null) {
        storedUser[field] = Number(req.body[field])
      } else {
        storedUser[field] = req.body[field]
      }
    }
    if (storedUser.biologicalSex !== 'female') storedUser.pregnancyStatus = null
    return res.json(publicUser(storedUser))
  }
  const {
    name, mobile, avatar, state, district, dob, gender, biologicalSex, bloodGroup,
    heightCm, weightKg, existingConditions, currentMedications, knownAllergies, pregnancyStatus,
  } = req.body
  const result = await query(
    `UPDATE users SET
      name = COALESCE($2, name), mobile = COALESCE($3, mobile), avatar = COALESCE($4, avatar),
      state = COALESCE($5, state), district = COALESCE($6, district),
      dob = CASE WHEN $7::boolean THEN NULLIF($8, '')::date ELSE dob END,
      gender = COALESCE($9, gender),
      biological_sex = CASE WHEN $10::boolean THEN NULLIF($11, '') ELSE biological_sex END,
      blood_group = CASE WHEN $12::boolean THEN NULLIF($13, '') ELSE blood_group END,
      height_cm = CASE WHEN $14::boolean THEN NULLIF($15, '')::numeric ELSE height_cm END,
      weight_kg = CASE WHEN $16::boolean THEN NULLIF($17, '')::numeric ELSE weight_kg END,
      existing_conditions = CASE WHEN $18::boolean THEN NULLIF($19, '') ELSE existing_conditions END,
      current_medications = CASE WHEN $20::boolean THEN NULLIF($21, '') ELSE current_medications END,
      known_allergies = CASE WHEN $22::boolean THEN NULLIF($23, '') ELSE known_allergies END,
      pregnancy_status = CASE
        WHEN (CASE WHEN $10::boolean THEN NULLIF($11, '') ELSE biological_sex END) IS DISTINCT FROM 'female' THEN NULL
        WHEN $24::boolean THEN NULLIF($25, '')
        ELSE pregnancy_status
      END,
      updated_at = NOW()
      WHERE id = $1
      RETURNING id, name, email, mobile, avatar, state, district, dob::text AS dob, gender,
        biological_sex AS "biologicalSex", blood_group AS "bloodGroup",
        height_cm AS "heightCm", weight_kg AS "weightKg",
        existing_conditions AS "existingConditions", current_medications AS "currentMedications",
        known_allergies AS "knownAllergies", pregnancy_status AS "pregnancyStatus",
        created_at AS "joinedAt"`,
    [
      req.userId, name?.trim(), mobile, avatar, state, district,
      Object.hasOwn(req.body, 'dob'), dob, gender,
      Object.hasOwn(req.body, 'biologicalSex'), biologicalSex,
      Object.hasOwn(req.body, 'bloodGroup'), bloodGroup,
      Object.hasOwn(req.body, 'heightCm'), heightCm,
      Object.hasOwn(req.body, 'weightKg'), weightKg,
      Object.hasOwn(req.body, 'existingConditions'), existingConditions,
      Object.hasOwn(req.body, 'currentMedications'), currentMedications,
      Object.hasOwn(req.body, 'knownAllergies'), knownAllergies,
      Object.hasOwn(req.body, 'pregnancyStatus'), pregnancyStatus,
    ]
  )
  if (!result.rowCount) return res.status(404).json({ message: 'User not found.' })
  res.json(profileWithCompletion(result.rows[0]))
})

app.get('/api/history', requireAuth, requireCompleteProfile, async (req, res) => {
  const analysesForUser = databaseEnabled
    ? (await query('SELECT result FROM analyses WHERE user_id = $1 AND user_id IS NOT NULL ORDER BY analyzed_at DESC', [req.userId])).rows.map(({ result }) => result)
    : [...memoryAnalyses.values()].filter(({ userId }) => userId === req.userId).map(({ result }) => result)
  res.json(analysesForUser.map((analysis) => ({
    id: analysis.id,
    type: analysis.type === 'xray' || analysis.type === 'mri' ? 'imaging' : analysis.type,
    ...(analysis.type === 'mri' ? { modality: 'mri', classification: analysis.classification } : {}),
    label: analysis.type === 'medical_report' ? 'Medical Report Analysis' : analysis.type === 'dermatology' ? 'Skin Concern Analysis' : `${(analysis.type || '').toUpperCase()} Analysis`,
    fileName: analysis.fileName,
    date: analysis.analyzedAt,
    urgency: analysis.urgencyLevel,
    ...(analysis.type === 'medical_report' && analysis.rangeAssessment
      ? { rangeAssessment: analysis.rangeAssessment } : {}),
    nextStep: analysis.nextStep || '',
    summary: typeof analysis.summary === 'string'
      ? analysis.summary
      : (analysis.explanation?.simple ||
         (analysis.summary && typeof analysis.summary === 'object'
            ? `${analysis.summary.total || 0} parameters analyzed · ${(analysis.summary.attention || 0) + (analysis.summary.highPriority || 0)} abnormal`
            : 'Analysis completed')),
  })))
})

app.get('/api/analysis/:id', requireAuth, requireCompleteProfile, async (req, res) => {
  if (databaseEnabled) {
    const stored = await query('SELECT result FROM analyses WHERE id = $1 AND user_id = $2 AND user_id IS NOT NULL', [req.params.id, req.userId])
    if (stored.rowCount) return res.json(stored.rows[0].result)
  } else {
    const stored = memoryAnalyses.get(req.params.id)
    if (stored?.userId === req.userId) return res.json(stored.result)
  }
  res.status(404).json({ message: 'Analysis not found.' })
})

app.delete('/api/analysis/:id', requireAuth, requireCompleteProfile, async (req, res) => {
  if (databaseEnabled) {
    const deleted = await query(
      'DELETE FROM analyses WHERE id = $1 AND user_id = $2 AND user_id IS NOT NULL RETURNING id',
      [req.params.id, req.userId]
    )
    if (!deleted.rowCount) return res.status(404).json({ message: 'Analysis not found.' })
  } else {
    const stored = memoryAnalyses.get(req.params.id)
    if (!stored || stored.userId !== req.userId) return res.status(404).json({ message: 'Analysis not found.' })
    memoryAnalyses.delete(req.params.id)
  }
  res.json({ message: 'Analysis deleted.' })
})

app.post('/api/analysis/report', requireAuth, requireCompleteProfile, analysisRateLimit, upload.single('file'), validateUploadContent, async (req, res) => {
  if (req.file && req.body.aiProcessingConsent !== 'true') {
    try { await removeTemporaryUpload(req.file, 'report') } catch {
      return res.status(500).json({ message: 'The temporary report could not be securely removed.' })
    }
    return res.status(400).json({ message: 'Consent is required to process this report.' })
  }

  const ageDays = ageDaysFromDob(req.patientProfile.dob)
  const biologicalSex = req.patientProfile.biologicalSex || 'unknown'
  const pregnancyStatus = req.patientProfile.pregnancyStatus || 'unknown'
  const patientInfo = { ageDays, biologicalSex, pregnancyStatus, weightKg: req.patientProfile.weightKg }
  let analysis
  try {
    analysis = await analyzeReport(req.file, patientInfo)
  } catch (error) {
    const reportTextUnreadable = error instanceof ReportTextUnreadableError
    if (reportTextUnreadable) console.warn('[report] Uploaded report text could not be extracted.')
    else console.error('[report] Analysis failed.')
    try {
      await removeTemporaryUpload(req.file, 'report')
    } catch {
      return res.status(500).json({ message: 'The report could not be analyzed or securely removed.' })
    }
    if (reportTextUnreadable) {
      return res.status(422).json({
        code: error.code,
        message: 'No laboratory parameters could be read from this report.',
      })
    }
    return res.status(error.statusCode || 500).json({
      code: error.code,
      message: error.statusCode ? error.message : 'The report could not be analyzed.',
    })
  }

  try {
    await removeTemporaryUpload(req.file, 'report')
  } catch {
    return res.status(500).json({ message: 'The report was analyzed but could not be securely removed.' })
  }

  const result = { ...analysis, id: `rpt_${crypto.randomUUID()}`, fileName: 'Medical report', analyzedAt: new Date().toISOString() }
  await saveAnalysis(result, req.userId)
  res.status(201).json(result)
})

function requestedModality(body, fallback) {
  const values = [body?.type, body?.modality].filter((value) => value !== undefined)
  if (!values.length) return fallback
  const normalized = values.map((value) => typeof value === 'string' ? value.trim().toLowerCase() : '')
  if (!['xray', 'mri'].includes(normalized[0]) || normalized.some((value) => value !== normalized[0])) {
    throw new UploadValidationError(400, 'INVALID_MODALITY', 'Choose one supported imaging modality.')
  }
  return normalized[0]
}

app.post('/api/analysis/mri', requireAuth, requireCompleteProfile, analysisRateLimit, upload.single('file'), validateUploadContent, async (req, res, next) => {
  if (!await requireAiProcessingConsent(req, res, 'mri')) return
  try {
    const analysis = await withTemporaryUpload(req.file, 'mri', () => {
      if (requestedModality(req.body, 'mri') !== 'mri') {
        throw new UploadValidationError(400, 'INVALID_MODALITY', 'Only brain MRI images are accepted here.')
      }
      if (!req.file) throw new UploadValidationError(400, 'UPLOAD_REQUIRED', 'Choose one brain MRI image.')
      if (!['image/jpeg', 'image/png'].includes(req.file.detectedMimeType)) {
        throw new UploadValidationError(415, 'UPLOAD_UNSUPPORTED_TYPE', 'Choose a JPEG or PNG brain MRI image.')
      }
      return analyzeBrainMRI(req.file, req.userId)
    })
    const result = {
      ...analysis, id: `mri_${crypto.randomUUID()}`, type: 'mri',
      fileName: 'Brain MRI image', analyzedAt: new Date().toISOString(),
    }
    await saveAnalysis(result, req.userId)
    return res.status(201).json(result)
  } catch (error) {
    if (error instanceof ModalityValidationError) {
      return res.status(error.statusCode).json({ code: 'MRI_VERIFICATION_FAILED', message: error.message })
    }
    if (error.statusCode) return next(error)
    return res.status(500).json({ code: 'MRI_PROCESSING_FAILED', message: 'The MRI request could not be completed.' })
  }
})

app.post('/api/analysis/imaging', requireAuth, requireCompleteProfile, analysisRateLimit, upload.single('file'), validateUploadContent, async (req, res) => {
  if (!await requireAiProcessingConsent(req, res, 'imaging')) return
  let analysis
  try {
    analysis = await withTemporaryUpload(req.file, 'imaging', () => {
      if (requestedModality(req.body, 'xray') === 'mri') throw new MRIUnavailableError()
      return analyzeImaging('xray', req.file)
    })
  } catch (error) {
    if (error instanceof MRIUnavailableError) {
      return res.status(error.statusCode).json({ code: error.code, message: error.message })
    }
    if (error instanceof ModalityValidationError) {
      return res.status(error.statusCode).json({ message: error.message })
    }
    console.error('[imaging] Analysis failed or temporary upload cleanup failed.')
    return res.status(error.statusCode || 500).json({
      code: error.code,
      message: error.statusCode ? error.message : 'The image could not be analyzed or securely removed.',
    })
  }
  const result = { ...analysis, id: `xray_${crypto.randomUUID()}`, type: 'xray', fileName: 'X-ray image', analyzedAt: new Date().toISOString() }
  await saveAnalysis(result, req.userId)
  res.status(201).json(result)
})

app.post('/api/analysis/dermatology', requireAuth, requireCompleteProfile, analysisRateLimit, upload.single('file'), validateUploadContent, async (req, res) => {
  if (!await requireAiProcessingConsent(req, res, 'dermatology')) return
  let analysis
  try {
    analysis = await withTemporaryUpload(req.file, 'dermatology', () => analyzeDermatology({ method: req.body.method || 'image', file: req.file, symptoms: req.body.symptoms }))
  } catch (error) {
    if (error instanceof ModalityValidationError) {
      return res.status(error.statusCode).json({ message: error.message })
    }
    console.error('[dermatology] Analysis failed or temporary upload cleanup failed.')
    return res.status(error.statusCode || 500).json({
      code: error.code,
      message: error.statusCode ? error.message : 'The input could not be analyzed or securely removed.',
    })
  }
  const result = { ...analysis, id: `derm_${crypto.randomUUID()}`, fileName: 'Skin concern analysis', analyzedAt: new Date().toISOString() }
  await saveAnalysis(result, req.userId)
  res.status(201).json(result)
})

app.get('/api/schemes', async (req, res) => {
  const state = req.query.state
  if (databaseEnabled) {
    const result = await query(
      `SELECT id, name, department, states, category, details
       FROM schemes
       ${state ? 'WHERE states = $1 OR states = \'All India\'' : ''}
       ORDER BY name`,
      state ? [state] : []
    )
    return res.json(result.rows.map(({ details, ...scheme }) => ({ ...scheme, ...details })))
  }
  res.json(state ? schemes.filter((scheme) => scheme.states === 'All India' || scheme.states === state) : schemes)
})

/* ─── Health check ─── */
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error)
  if (error instanceof multer.MulterError) {
    const tooLarge = error.code === 'LIMIT_FILE_SIZE'
    return res.status(tooLarge ? 413 : 400).json({
      code: tooLarge ? 'UPLOAD_TOO_LARGE' : 'UPLOAD_INVALID',
      message: tooLarge ? 'The uploaded file exceeds the configured size limit.' : 'The upload request is invalid.',
    })
  }
  if (error instanceof UploadValidationError) {
    return res.status(error.statusCode).json({ code: error.code, message: error.message })
  }
  if (error?.type === 'entity.too.large') {
    return res.status(413).json({ code: 'REQUEST_TOO_LARGE', message: 'The request exceeds the configured size limit.' })
  }
  if (error?.type === 'entity.parse.failed') {
    return res.status(400).json({ code: 'REQUEST_INVALID', message: 'The request body is invalid.' })
  }
  console.error('[backend] Request processing failed.')
  return res.status(error.statusCode || 500).json({
    code: error.code,
    message: error.statusCode ? error.message : 'The request could not be processed.',
  })
})

app.get('/api/hello', (req, res) => {
  res.json({ message: 'SwasthaSetu backend is running.' })
})

if (require.main === module) {
  const port = process.env.PORT || 4000
  app.listen(port, () => console.log('Backend listening on port ' + port))
}

module.exports = app
