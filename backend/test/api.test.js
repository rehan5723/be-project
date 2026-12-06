const assert = require('node:assert/strict')
const test = require('node:test')
const app = require('../src/index')

let server
let baseUrl
let authToken

async function request(path, options) {
  const isFormData = options?.body instanceof FormData
  const headers = {
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
    ...(options?.headers || {}),
  }
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    headers,
  })
  const body = await response.json()
  return { status: response.status, body }
}

test.before(async () => {
  server = app.listen(0)
  await new Promise((resolve) => server.once('listening', resolve))
  baseUrl = `http://127.0.0.1:${server.address().port}`
})

test.after(async () => {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
})

// ── 1. Basic Health Check ───────────────────────────────────────────────────
test('health check reports that the backend is running', async () => {
  const result = await request('/api/hello')
  assert.equal(result.status, 200)
  assert.equal(result.body.message, 'SwasthaSetu backend is running.')
})

// ── 2. Auth Edge Cases ───────────────────────────────────────────────────────
test('registration validates required fields and rejects incomplete payloads', async () => {
  // Empty payload
  const emptyRes = await request('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({}),
  })
  assert.equal(emptyRes.status, 400)
  assert.match(emptyRes.body.message, /All fields are required/i)

  // Missing email
  const missingEmail = await request('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ name: 'User', mobile: '9876543210', password: 'secretpassword' }),
  })
  assert.equal(missingEmail.status, 400)

  // Missing password
  const missingPassword = await request('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ name: 'User', email: 'user@example.com', mobile: '9876543210' }),
  })
  assert.equal(missingPassword.status, 400)

  // Valid registration
  const stamp = Date.now()
  const email = `test-${stamp}@example.com`
  const mobile = `${Math.floor(1000000000 + Math.random() * 9000000000)}`
  const created = await request('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ name: 'Test User', email, mobile, password: 'secretpassword' }),
  })
  assert.equal(created.status, 201)
  assert.equal(created.body.token.split('.').length, 3)
  authToken = created.body.token
  assert.equal(created.body.user.email, email)
  assert.equal(Object.hasOwn(created.body.user, 'password'), false)

  // Edge case: Duplicate registration with same email
  const duplicateEmail = await request('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ name: 'Duplicate User', email, mobile: '9111111111', password: 'secretpassword' }),
  })
  assert.equal(duplicateEmail.status, 409)
  assert.match(duplicateEmail.body.message, /already exists/i)

  // Edge case: Duplicate registration with same mobile
  const duplicateMobile = await request('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ name: 'Duplicate Mobile', email: `other-${stamp}@example.com`, mobile, password: 'secretpassword' }),
  })
  assert.equal(duplicateMobile.status, 409)
  assert.match(duplicateMobile.body.message, /already exists/i)
})

test('login rejects edge cases: bad credentials, missing fields, and unregistered identifiers', async () => {
  // Empty payload
  const emptyLogin = await request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({}),
  })
  assert.equal(emptyLogin.status, 400)

  // Missing password
  const missingPass = await request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ identifier: 'user@example.com' }),
  })
  assert.equal(missingPass.status, 400)

  // Non-existent user
  const unknownUser = await request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ identifier: 'unknown_edge_case@example.com', password: 'wrong' }),
  })
  assert.equal(unknownUser.status, 401)

  // Register a dedicated user for login tests
  const loginStamp = Date.now() + 10
  const email = `login-tester-${loginStamp}@example.com`
  const loginMobile = `${Math.floor(1000000000 + Math.random() * 9000000000)}`
  await request('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ name: 'Login User', email, mobile: loginMobile, password: 'CorrectPassword123!' }),
  })

  // Incorrect password
  const wrongPass = await request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ identifier: email, password: 'WrongPassword' }),
  })
  assert.equal(wrongPass.status, 401)

  // Successful login via email
  const loggedInEmail = await request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ identifier: email, password: 'CorrectPassword123!' }),
  })
  assert.equal(loggedInEmail.status, 200)
  authToken = loggedInEmail.body.token
  assert.equal(loggedInEmail.body.user.email, email)

  // Successful login via mobile
  const loggedInMobile = await request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ identifier: loginMobile, password: 'CorrectPassword123!' }),
  })
  assert.equal(loggedInMobile.status, 200)
})

test('forgot-password and reset-password edge case handling', async () => {
  // Missing email
  const missing = await request('/api/auth/forgot-password', {
    method: 'POST',
    body: JSON.stringify({}),
  })
  assert.equal(missing.status, 400)

  // Whitespace email
  const whitespaceEmail = await request('/api/auth/forgot-password', {
    method: 'POST',
    body: JSON.stringify({ email: '   ' }),
  })
  assert.equal(whitespaceEmail.status, 400)

  // Non-existent email (should still return safe 200 to prevent user enumeration)
  const requested = await request('/api/auth/forgot-password', {
    method: 'POST',
    body: JSON.stringify({ email: 'unknown@example.com' }),
  })
  assert.equal(requested.status, 200)
  assert.match(requested.body.message, /If an account exists/)

  // Reset password edge cases: missing token or password too short (< 8 chars)
  const shortPass = await request('/api/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify({ token: 'some_token', password: 'short' }),
  })
  assert.equal(shortPass.status, 400)

  const missingToken = await request('/api/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify({ password: 'ValidPassword123!' }),
  })
  assert.equal(missingToken.status, 400)
})

// ── 3. Profile Edge Cases ───────────────────────────────────────────────────
test('profile retrieval and partial update edge cases', async () => {
  const profileRes = await request('/api/profile')
  assert.equal(profileRes.status, 200)
  assert.ok(profileRes.body.name)

  // Partial update: update only blood group
  const updateBlood = await request('/api/profile', {
    method: 'PUT',
    body: JSON.stringify({ bloodGroup: 'AB-' }),
  })
  assert.equal(updateBlood.status, 200)
  assert.equal(updateBlood.body.bloodGroup, 'AB-')

  // Empty update payload: retains existing data without error
  const emptyUpdate = await request('/api/profile', {
    method: 'PUT',
    body: JSON.stringify({}),
  })
  assert.equal(emptyUpdate.status, 200)
  assert.equal(emptyUpdate.body.bloodGroup, 'AB-')
})

// ── 4. Mock Data & Urgency Edge Cases ───────────────────────────────────────
test('retrieves critical, low-urgency, and specialized mock analyses', async () => {
  // 1. Critical emergency lab panel (rpt_critical_001)
  const criticalReport = await request('/api/analysis/rpt_critical_001')
  assert.equal(criticalReport.status, 200)
  assert.equal(criticalReport.body.urgencyLevel, 'critical')
  assert.equal(criticalReport.body.summary.highPriority, 4)
  const troponin = criticalReport.body.parameters.find(p => p.name === 'Troponin I')
  assert.ok(troponin)
  assert.equal(troponin.status, 'critical')

  // 2. Clean all-normal executive panel (rpt_clean_002)
  const cleanReport = await request('/api/analysis/rpt_clean_002')
  assert.equal(cleanReport.status, 200)
  assert.equal(cleanReport.body.urgencyLevel, 'low')
  assert.equal(cleanReport.body.summary.highPriority, 0)
  assert.equal(cleanReport.body.summary.attention, 0)

  // 3. High urgency imaging: acute pneumothorax (img_critical_002)
  const criticalImaging = await request('/api/analysis/img_critical_002')
  assert.equal(criticalImaging.status, 200)
  assert.equal(criticalImaging.body.urgencyLevel, 'high')
  assert.equal(criticalImaging.body.type, 'xray')

  // 4. MRI imaging modality (img_mri_003)
  const mriImaging = await request('/api/analysis/img_mri_003')
  assert.equal(mriImaging.status, 200)
  assert.equal(mriImaging.body.type, 'mri')
  assert.equal(mriImaging.body.region, 'Brain')

  // 5. High urgency dermatology: suspicious pigmented lesion (derm_melanoma_002)
  const melanomaDerm = await request('/api/analysis/derm_melanoma_002')
  assert.equal(melanomaDerm.status, 200)
  assert.equal(melanomaDerm.body.urgencyLevel, 'high')

  // 6. Low urgency dermatology: benign nevus (derm_benign_003)
  const benignDerm = await request('/api/analysis/derm_benign_003')
  assert.equal(benignDerm.status, 200)
  assert.equal(benignDerm.body.urgencyLevel, 'low')

  // 7. Non-existent analysis ID returns 404
  const missingAnalysis = await request('/api/analysis/non_existent_id_9999')
  assert.equal(missingAnalysis.status, 404)
  assert.match(missingAnalysis.body.message, /not found/i)
})

test('history returns diverse urgency levels and proper formatting', async () => {
  const historyRes = await request('/api/history')
  assert.equal(historyRes.status, 200)
  assert.ok(Array.isArray(historyRes.body))
  assert.ok(historyRes.body.length >= 7)

  // Verify multiple urgency levels are represented in history
  const urgencies = new Set(historyRes.body.map(item => item.urgency))
  assert.ok(urgencies.has('critical'))
  assert.ok(urgencies.has('high'))
  assert.ok(urgencies.has('moderate'))
  assert.ok(urgencies.has('low'))
})

// ── 5. Government Schemes Edge Cases ────────────────────────────────────────
test('schemes endpoint handles all India, state filtering, and unknown states', async () => {
  // 1. All schemes (no query param)
  const allSchemes = await request('/api/schemes')
  assert.equal(allSchemes.status, 200)
  assert.equal(allSchemes.body.length, 7)

  // 2. Maharashtra schemes (3 All India + 1 Maharashtra = 4)
  const maharashtraSchemes = await request('/api/schemes?state=Maharashtra')
  assert.equal(maharashtraSchemes.status, 200)
  assert.equal(maharashtraSchemes.body.length, 4)
  assert.ok(maharashtraSchemes.body.some(s => s.states === 'Maharashtra'))

  // 3. Karnataka schemes (3 All India + 1 Karnataka = 4)
  const karnatakaSchemes = await request('/api/schemes?state=Karnataka')
  assert.equal(karnatakaSchemes.status, 200)
  assert.equal(karnatakaSchemes.body.length, 4)
  assert.ok(karnatakaSchemes.body.some(s => s.name === 'Arogya Karnataka'))

  // 4. Gujarat schemes (3 All India + 1 Gujarat = 4)
  const gujaratSchemes = await request('/api/schemes?state=Gujarat')
  assert.equal(gujaratSchemes.status, 200)
  assert.equal(gujaratSchemes.body.length, 4)
  assert.ok(gujaratSchemes.body.some(s => s.name.includes('Mukhyamantri Amrutum')))

  // 5. Unknown / non-existent state edge case (should return only All India schemes without crashing)
  const unknownStateSchemes = await request('/api/schemes?state=NonExistentState123')
  assert.equal(unknownStateSchemes.status, 200)
  assert.equal(unknownStateSchemes.body.length, 3)
  assert.ok(unknownStateSchemes.body.every(s => s.states === 'All India'))
})

// ── 6. File Upload & Submissions Edge Cases ─────────────────────────────────
test('analysis submission endpoints handle empty bodies, modalities, and multipart uploads', async () => {
  // Submission without file: uses fallback filename
  const reportFallback = await request('/api/analysis/report', {
    method: 'POST',
    body: JSON.stringify({}),
  })
  assert.equal(reportFallback.status, 201)
  assert.ok(reportFallback.body.fileName)

  // Submission with MRI modality
  const mriPost = await request('/api/analysis/imaging', {
    method: 'POST',
    body: JSON.stringify({ fileName: 'brain_scan.mri', type: 'mri' }),
  })
  assert.equal(mriPost.status, 201)
  assert.equal(mriPost.body.type, 'mri')
  assert.equal(mriPost.body.region, 'Brain')

  // Submission with Dermatology symptoms
  const dermPost = await request('/api/analysis/dermatology', {
    method: 'POST',
    body: JSON.stringify({ symptoms: 'Persistent itchy dry skin on elbows', method: 'symptoms' }),
  })
  assert.equal(dermPost.status, 201)
  assert.equal(dermPost.body.type, 'dermatology')

  // Multipart form file upload
  const form = new FormData()
  form.append('file', new Blob(['sample lab report text'], { type: 'application/pdf' }), 'uploaded-lab-report.pdf')
  const uploadRes = await request('/api/analysis/report', {
    method: 'POST',
    body: form,
    headers: {},
  })
  assert.equal(uploadRes.status, 201)
  assert.equal(uploadRes.body.fileName, 'uploaded-lab-report.pdf')
  assert.equal(uploadRes.body.uploadedFile.originalName, 'uploaded-lab-report.pdf')
  assert.equal(uploadRes.body.uploadedFile.mimeType, 'application/pdf')
})
