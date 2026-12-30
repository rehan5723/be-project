const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
const jwt = require('jsonwebtoken')
process.env.DATABASE_URL = ''
process.env.GROQ_API_KEY = ''
process.env.ML_API_URL = ''
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-jwt-secret-for-suite'
process.env.FRONTEND_ORIGINS = 'http://trusted.test'
process.env.UPLOAD_MAX_BYTES = '1048576'
process.env.UPLOAD_MAX_PDF_PAGES = '20'
process.env.UPLOAD_MAX_IMAGE_PIXELS = '25000000'
process.env.ANALYSIS_RATE_LIMIT_MAX = '1000'
const app = require('../src/index')
const {
  normalizeMRIResult, brainMRIProviderPayload,
  analyzeReport, validateImageModality, verifyImageModality, normalizeImagingResult,
  normalizeDermatologyResult, ReportTextUnreadableError,
  MlServiceUnavailableError, MlServiceInternalError, requireReportParameters,
} = require('../src/ml/analyzer')
const { interpretParameter, interpretReportResult } = require('../src/ml/referenceRanges')
const { createUserRateLimiter } = require('../src/middleware/userRateLimit')
const { detectMimeType, UploadValidationError, validateUploadedFile } = require('../src/uploadSecurity')

const uploadDirectory = path.join(__dirname, '..', 'uploads')

let server
let baseUrl
let authToken
let loginTestCredentials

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

function minimalPdfBuffer(text = 'Haemoglobin 15 g/dL 13-17', pageCount = 1) {
  const pageIds = Array.from({ length: pageCount }, (_, index) => 3 + index * 2)
  const fontId = 3 + pageCount * 2
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageCount} >>`,
  ]
  for (let index = 0; index < pageCount; index += 1) {
    const pageId = pageIds[index]
    const streamId = pageId + 1
    const stream = `${text}\n`
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 100] /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${streamId} 0 R >>`)
    objects.push(`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}endstream`)
  }
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')
  let pdf = '%PDF-1.4\n'
  const offsets = [0]
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(pdf))
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`
  })
  const xrefOffset = Buffer.byteLength(pdf)
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  pdf += offsets.slice(1).map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  return Buffer.from(pdf)
}

test.before(async () => {
  server = app.listen(0)
  await new Promise((resolve) => server.once('listening', resolve))
  baseUrl = `http://127.0.0.1:${server.address().port}`
})

test.after(async () => {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
})

test('image modality validation rejects cross-modality and uncertain results', () => {
  assert.doesNotThrow(() => validateImageModality({ imageType: 'chest_xray', confidence: 0.96 }, 'xray'))
  assert.doesNotThrow(() => validateImageModality({ imageType: 'mri_scan', anatomy: 'brain', confidence: 0.96 }, 'mri'))
  assert.doesNotThrow(() => validateImageModality({ imageType: 'skin_photo', confidence: 0.96 }, 'dermatology'))
  assert.throws(
    () => validateImageModality({ imageType: 'skin_photo', confidence: 0.96 }, 'xray'),
    (error) => error.statusCode === 422,
  )
  assert.throws(
    () => validateImageModality({ imageType: 'chest_xray', confidence: 0.96 }, 'dermatology'),
    (error) => error.statusCode === 422,
  )
  assert.throws(
    () => validateImageModality({ imageType: 'uncertain', confidence: 0.55 }, 'xray'),
    (error) => error.statusCode === 422,
  )
})

test('image analysis verifies modality before continuing and fails closed when verification is unavailable', async () => {
  const fixtureDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'swasthasetu-modality-'))
  const fixturePath = path.join(fixtureDirectory, 'synthetic.png')
  const imageBytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEklEQVR4nGOMqpjGwMDAxAAGABDOAWyCKqPIAAAAAElFTkSuQmCC', 'base64')
  await fs.writeFile(fixturePath, imageBytes)
  const file = { path: fixturePath, mimetype: 'image/png' }
  const visionResult = (imageType, confidence = 0.96, anatomy) => ({
    chat: {
      completions: {
        create: async () => ({
          choices: [{ message: { content: JSON.stringify({ imageType, confidence, anatomy }) } }],
        }),
      },
    },
  })

  try {
    assert.equal(await validateUploadedFile({ ...file, size: imageBytes.length }), 'image/png')
    await verifyImageModality(file, 'xray', visionResult('chest_xray'))
    const verified = await verifyImageModality(file, 'mri', visionResult('mri_scan', 0.96, 'brain'))
    assert.equal(verified.anatomy, 'brain')
    const skinClient = visionResult('skin_photo')
    const create = skinClient.chat.completions.create
    skinClient.chat.completions.create = (payload, options) => {
      assert.equal(payload.reasoning_effort, 'none')
      assert.equal(payload.response_format.type, 'json_object')
      assert.equal(payload.max_tokens, 128)
      assert.equal(options.maxRetries, 1)
      assert.equal(options.signal.aborted, false)
      return create()
    }
    await verifyImageModality(file, 'dermatology', skinClient)
    await assert.rejects(
      verifyImageModality(file, 'xray', visionResult('skin_photo')),
      (error) => error.statusCode === 422,
    )
    await assert.rejects(
      verifyImageModality(file, 'dermatology', visionResult('other')),
      (error) => error.statusCode === 422,
    )
    await assert.rejects(
      verifyImageModality(file, 'xray', null),
      (error) => error.statusCode === 503,
    )
    await assert.rejects(
      verifyImageModality(null, 'xray', visionResult('chest_xray')),
      UploadValidationError,
    )
  } finally {
    await fs.rm(fixtureDirectory, { recursive: true, force: true })
  }
})

test('medical image response generation stays within supported classes and removes unvalidated certainty', () => {
  const normal = normalizeImagingResult({
    urgencyLevel: 'high',
    findings: [
      { label: 'Normal', finding: 'No lung abnormalities are present.', confidence: 0.99 },
      { label: 'Lung cancer', finding: 'Cancer detected.', confidence: 0.8 },
      { label: 'Pneumonia', finding: 'Confirmed pneumonia.', confidence: 0.75 },
    ],
    summary: 'The lungs are completely clear.',
    nextStep: 'Start treatment.',
    mlConfidence: 0.99,
  })
  assert.deepEqual(normal.findings.map((finding) => finding.label), ['Normal', 'Pneumonia'])
  assert.equal(normal.urgencyLevel, 'unknown')
  assert.ok(normal.findings.every((finding) => finding.confidence === null))
  assert.equal(normal.mlConfidence, null)
  assert.match(normal.summary, /does not rule out lung or other abnormalities/i)
  assert.doesNotMatch(normal.summary, /completely clear/i)
  assert.doesNotMatch(normal.nextStep, /treatment/i)

  const dermatology = normalizeDermatologyResult({
    urgencyLevel: 'high',
    possibleConditions: [
      { name: 'Melanoma', confidence: 0.99, matchingSymptoms: ['confirmed'], description: 'Confirmed cancer.' },
      { name: 'Unlisted condition', confidence: 0.9 },
    ],
    generalPrecautions: ['Use a prescription cream.'],
    thingsToAvoid: ['Avoid sunlight.'],
    nextStep: 'Start treatment urgently.',
    mlConfidence: 0.99,
  }, 'image')
  assert.deepEqual(dermatology.possibleConditions.map((condition) => condition.name), ['Melanoma'])
  assert.equal(dermatology.possibleConditions[0].confidence, null)
  assert.deepEqual(dermatology.possibleConditions[0].matchingSymptoms, [])
  assert.equal(dermatology.urgencyLevel, 'unknown')
  assert.equal(dermatology.mlConfidence, null)
  assert.deepEqual(dermatology.generalPrecautions, [])
  assert.deepEqual(dermatology.thingsToAvoid, [])
  assert.match(dermatology.possibleConditions[0].description, /not a confirmed diagnosis/i)
  assert.doesNotMatch(dermatology.nextStep, /urgently|treatment/i)
})

test('report providers cannot return an empty parameter list as a successful analysis', () => {
  const result = { parameters: [{ name: 'Hemoglobin', value: 14, unit: 'g/dL' }] }
  assert.equal(requireReportParameters(result), result)
  assert.throws(() => requireReportParameters({ parameters: [] }), ReportTextUnreadableError)
  assert.throws(() => requireReportParameters({}), ReportTextUnreadableError)
})

test('empty ML report response is surfaced as unreadable instead of a Groq/demo success', async () => {
  const originalFetch = global.fetch
  const originalMlUrl = process.env.ML_API_URL
  process.env.ML_API_URL = 'http://local-ml.test/analyze'
  global.fetch = async () => new Response(JSON.stringify({ parameters: [] }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })

  try {
    await assert.rejects(
      analyzeReport({ path: __filename, mimetype: 'application/pdf' }),
      ReportTextUnreadableError,
    )
  } finally {
    global.fetch = originalFetch
    process.env.ML_API_URL = originalMlUrl
  }
})

test('reference interpretation uses verified age, sex, pregnancy, and unit-aware ranges', () => {
  const adultInfo = { ageDays: 30 * 365.2425, biologicalSex: 'male', pregnancyStatus: 'not_applicable' }
  const infant = interpretParameter({ name: 'Hemoglobin', value: 8, unit: 'g/dL' }, { ageDays: 7, biologicalSex: 'female', pregnancyStatus: 'not_applicable' })
  assert.equal(infant.status, 'Low')
  assert.equal(infant.referencePopulation, '0–30 days')

  const teenageMale = interpretParameter({ name: 'Hemoglobin', value: 12.5, unit: 'g/dL' }, { ageDays: 16 * 365.2425, biologicalSex: 'male', pregnancyStatus: 'not_applicable' })
  const teenageFemale = interpretParameter({ name: 'Hemoglobin', value: 12.5, unit: 'g/dL' }, { ageDays: 16 * 365.2425, biologicalSex: 'female', pregnancyStatus: 'not_pregnant' })
  assert.equal(teenageMale.status, 'Low')
  assert.equal(teenageFemale.status, 'Normal')

  const unknownAge = interpretParameter({ name: 'Hemoglobin', value: 14, unit: 'g/dL' }, { biologicalSex: 'male', pregnancyStatus: 'not_applicable' })
  const unknownSex = interpretParameter({ name: 'Hemoglobin', value: 14, unit: 'g/dL' }, { ageDays: adultInfo.ageDays, biologicalSex: 'unknown', pregnancyStatus: 'not_applicable' })
  const pregnancyUnknown = interpretParameter({ name: 'Hemoglobin', value: 14, unit: 'g/dL' }, { ageDays: adultInfo.ageDays, biologicalSex: 'female', pregnancyStatus: 'unknown' })
  assert.equal(unknownAge.status, 'Unable to Interpret')
  assert.equal(unknownSex.status, 'Unable to Interpret')
  assert.equal(pregnancyUnknown.status, 'Unable to Interpret')

  const convertedWbc = interpretParameter({ name: 'WBC', value: 8500, unit: '/uL' }, adultInfo)
  assert.equal(convertedWbc.status, 'Normal')
  assert.equal(convertedWbc.refMin, 3.5)
  assert.equal(convertedWbc.referenceUnit, 'K/µL')

  const reportedRange = interpretParameter({ name: 'Hemoglobin', value: 13, unit: 'g/dL', refMin: 12, refMax: 15, referenceSource: 'laboratory_report' }, { ageDays: null, biologicalSex: 'unknown', pregnancyStatus: 'unknown' })
  assert.equal(reportedRange.status, 'Normal')
  assert.equal(reportedRange.referenceSource, 'Uploaded laboratory report')

  const staleVerificationFlag = interpretParameter({
    name: 'Hemoglobin', value: 13, unit: 'g/dL', refMin: 12, refMax: 15,
    referenceSource: 'laboratory_report', isUncertain: false, measurementUnverified: true,
  }, {}, { requireReportedRange: true })
  assert.equal(staleVerificationFlag.status, 'Normal')

  const labeledHemoglobin = interpretParameter({ name: 'Hemoglobin (Hb)', value: 14, unit: 'g/dL' }, adultInfo)
  const labeledCreatinine = interpretParameter({ name: 'Serum Creatinine', value: 1, unit: 'mg/dL' }, adultInfo)
  const labeledMcv = interpretParameter({ name: 'Mean Corpuscular Volume (MCV)', value: 90, unit: 'fL' }, adultInfo)
  assert.equal(labeledHemoglobin.referenceSource, 'OHSU Laboratory Services CBC reference intervals')
  assert.equal(labeledCreatinine.referenceSource, 'Labcorp Creatinine reference intervals')
  assert.equal(labeledMcv.referenceSource, 'OHSU Laboratory Services CBC reference intervals')
})

test('report limits retain strict operators and only classify determinate comparisons', () => {
  const base = { name: 'TSH', unit: 'µIU/mL', referenceUnit: 'mIU/L', referenceSource: 'laboratory_report' }
  for (const [value, refMin, refMax, expected] of [
    [0.4, 0.4, 4, 'Normal'], [4, 0.4, 4, 'Normal'], [4, null, '<4', 'High'],
    [4, null, '≤4', 'Normal'], [0.4, '>0.4', null, 'Low'], [0.4, '≥0.4', null, 'Normal'],
    ['<0.4', 0.4, 4, 'Low'], ['≤0.4', 0.4, 4, 'Unable to Interpret'],
    ['>4', 0.4, 4, 'High'], ['≥4', 0.4, 4, 'Unable to Interpret'],
    ['<4', null, '<4', 'Normal'], ['<=4', null, '<4', 'Unable to Interpret'],
    ['>=4', '≥4', null, 'Normal'], ['<2', 0.4, 4, 'Unable to Interpret'],
    [1, null, null, 'Unable to Interpret'], [1, 4, 0.4, 'Unable to Interpret'],
    [1, 'bad', 4, 'Unable to Interpret'], ['1.2.3', 0.4, 4, 'Unable to Interpret'],
  ]) {
    const row = interpretParameter({ ...base, value, refMin, refMax })
    assert.equal(row.status, expected, JSON.stringify({ value, refMin, refMax }))
    assert.equal(row.value, value)
    assert.equal(row.unit, base.unit)
  }
})

test('reported unit conversions are analyte specific and never overwrite measurements', () => {
  for (const [name, value, unit, refMax, referenceUnit, expected] of [
    ['Glucose', 5, 'mmol/L', 90, 'mg/dL', 'Normal'],
    ['Glucose', 90.01, 'mg/dL', 5, 'mmol/L', 'High'],
    ['TSH', 4001, 'μIU/L', 4, 'mIU/L', 'High'],
    ['TSH', 0.004, 'mIU/mL', 4, 'µIU/mL', 'Normal'],
    ['Haemoglobin', 150, 'g/L', 15, 'g/dL', 'Normal'],
    ['Creatinine', 1, 'mg/dL', 88.4, 'µmol/L', 'Normal'],
    ['Platelets', 401000, '/µL', 400, '10^9/L', 'High'],
    ['HbA1c', 6, '%', 7, 'mmol/mol', 'Unable to Interpret'],
    ['Glucose', 6, 'g/dL', 9, 'g/dL', 'Unable to Interpret'],
    ['TSH', 5, 'mIU/L', 4, 'mg/dL', 'Unable to Interpret'],
    ['Hemoglobin', 13, '', 16, 'g/dL', 'Unable to Interpret'],
  ]) {
    const row = interpretParameter({ name, value, unit, refMax, referenceUnit, referenceSource: 'laboratory_report' })
    assert.equal(row.status, expected, name)
    assert.deepEqual([row.value, row.unit, row.referenceUnit], [value, unit, referenceUnit])
  }
  const ambiguous = interpretReportResult({ parameters: [{
    name: 'Glucose', value: 100, valueOperator: '≤', unit: 'mg/dL',
    refMax: 100, refMaxOperator: '<', referenceSource: 'laboratory_report',
  }] })
  assert.equal(ambiguous.summary.unableToInterpret, 1)
  assert.deepEqual(ambiguous.parameters[0].dietaryGuidance, [])
})

test('blood report results require a printed range and leave uncertain extractions uninterpreted', () => {
  const patientInfo = { ageDays: 30 * 365.2425, biologicalSex: 'male', pregnancyStatus: 'not_applicable' }
  const missingRange = interpretReportResult({
    parameters: [{ name: 'Hemoglobin', value: 14, unit: 'g/dL' }],
  }, patientInfo, { requireReportedRange: true })
  assert.equal(missingRange.parameters[0].value, 14)
  assert.equal(missingRange.parameters[0].status, 'Unable to Interpret')
  assert.equal(missingRange.summary.unableToInterpret, 1)

  const uncertain = interpretReportResult({
    parameters: [{
      name: 'Hemoglobin', value: 14, unit: 'g/dL', refMin: 12, refMax: 16,
      referenceSource: 'laboratory_report', isUncertain: true, measurementUnverified: true,
    }],
  }, patientInfo, { requireReportedRange: true })
  assert.equal(uncertain.parameters[0].value, 14)
  assert.equal(uncertain.parameters[0].status, 'Unable to Interpret')
  assert.equal(uncertain.parameters[0].measurementUnverified, true)

  const ambiguousField = interpretReportResult({
    parameters: [{
      name: 'Hemoglobin', value: 14, unit: 'g/dL', refMin: 12, refMax: 16,
      referenceSource: 'laboratory_report', isUncertain: false, uncertainFields: ['value'],
    }],
  }, patientInfo, { requireReportedRange: true })
  assert.equal(ambiguousField.parameters[0].status, 'Unable to Interpret')
})

test('Flask missing limits allow demographic comparison only for reliable measurements', () => {
  const row = {
    name: 'Creatinine', value: 1.1, unit: 'mg/dL', rawReference: '', valueOperator: '=',
    isUncertain: true, uncertainFields: ['refMax', 'refMin'], status: 'unable_to_interpret',
    originalExtraction: { rawReference: '' }, measurementUnverified: false,
  }
  const profile = { ageDays: 12000, biologicalSex: 'female', pregnancyStatus: 'not_pregnant' }
  assert.equal(interpretParameter(row, profile).status, 'High')
  assert.equal(interpretParameter(row, { ...profile, biologicalSex: 'male' }).status, 'Normal')
  assert.equal(interpretParameter(row, { ...profile, pregnancyStatus: 'pregnant' }).status, 'Unable to Interpret')
  for (const changes of [{ measurementUnverified: true }, { rawReference: '0.5 - ?' },
    { valueOperator: '<' }, { originalExtraction: { rawReference: '', associationConflict: true } }]) {
    assert.equal(interpretParameter({ ...row, ...changes }, profile).status, 'Unable to Interpret')
  }
})

test('report analysis applies a unit-compatible demographic fallback when the uploaded result lacks a range', async () => {
  const originalFetch = global.fetch
  const originalMlUrl = process.env.ML_API_URL
  process.env.ML_API_URL = 'http://local-ml.test/analyze'
  global.fetch = async () => new Response(JSON.stringify({
    type: 'medical_report',
    parameters: [{ name: 'Hemoglobin', value: 14, unit: 'g/dL' }],
  }), { status: 200, headers: { 'Content-Type': 'application/json' } })
  try {
    const result = await analyzeReport({ path: __filename, mimetype: 'application/pdf' }, {
      ageDays: 30 * 365.2425, biologicalSex: 'male', pregnancyStatus: 'not_applicable',
    })
    assert.equal(result.parameters[0].value, 14)
    assert.equal(result.parameters[0].status, 'Normal')
    assert.equal(result.parameters[0].refMin, 13.5)
    assert.equal(result.parameters[0].refMax, 17.5)
  } finally {
    global.fetch = originalFetch
    process.env.ML_API_URL = originalMlUrl
  }
})

test('dietary guidance is limited to supported high glucose and lipid results', () => {
  const adultInfo = { ageDays: 30 * 365.2425, biologicalSex: 'male', pregnancyStatus: 'not_applicable' }
  const highHba1c = interpretReportResult({
    urgencyLevel: 'moderate',
    parameters: [{ name: 'HbA1c', value: 6.5, unit: '%', refMin: 4, refMax: 5.7, referenceSource: 'laboratory_report' }],
  }, adultInfo)
  assert.equal(highHba1c.parameters[0].status, 'High')
  assert.equal(highHba1c.parameters[0].dietaryGuidance[0].id, 'glucose')
  assert.match(highHba1c.parameters[0].dietaryGuidance[0].sourceUrl, /^https:\/\//)

  const highLdl = interpretReportResult({
    urgencyLevel: 'moderate',
    parameters: [{ name: 'LDL cholesterol', value: 190, unit: 'mg/dL', refMin: 0, refMax: 129, referenceSource: 'laboratory_report' }],
  }, adultInfo)
  assert.equal(highLdl.parameters[0].dietaryGuidance[0].id, 'lipids')

  const highHdl = interpretReportResult({
    urgencyLevel: 'moderate',
    parameters: [{ name: 'HDL cholesterol', value: 90, unit: 'mg/dL', refMin: 0, refMax: 60, referenceSource: 'laboratory_report' }],
  }, adultInfo)
  const highLipidRatio = interpretReportResult({
    urgencyLevel: 'moderate',
    parameters: [{ name: 'LDL/HDL ratio', value: 4, unit: '', refMin: 0, refMax: 3, referenceSource: 'laboratory_report' }],
  }, adultInfo)
  const urineGlucose = interpretReportResult({
    urgencyLevel: 'moderate',
    parameters: [{ name: 'Urine glucose', value: 6, unit: 'mmol/L', refMin: 0, refMax: 5, referenceSource: 'laboratory_report' }],
  }, adultInfo)
  assert.deepEqual(highHdl.parameters[0].dietaryGuidance, [])
  assert.deepEqual(highLipidRatio.parameters[0].dietaryGuidance, [])
  assert.deepEqual(urineGlucose.parameters[0].dietaryGuidance, [])

  const normalGlucose = interpretReportResult({
    urgencyLevel: 'low',
    parameters: [{ name: 'Glucose', value: 100, unit: 'mg/dL', refMin: 70, refMax: 110, referenceSource: 'laboratory_report' }],
  }, adultInfo)
  const lowGlucose = interpretReportResult({
    urgencyLevel: 'low',
    parameters: [{ name: 'Glucose', value: 60, unit: 'mg/dL', refMin: 70, refMax: 110, referenceSource: 'laboratory_report' }],
  }, adultInfo)
  const unsupportedMarker = interpretReportResult({
    urgencyLevel: 'moderate',
    parameters: [{ name: 'Sodium', value: 150, unit: 'mmol/L', refMin: 135, refMax: 145, referenceSource: 'laboratory_report' }],
  }, adultInfo)
  assert.deepEqual(normalGlucose.parameters[0].dietaryGuidance, [])
  assert.deepEqual(lowGlucose.parameters[0].dietaryGuidance, [])
  assert.deepEqual(unsupportedMarker.parameters[0].dietaryGuidance, [])
})

test('dietary guidance is suppressed for urgent results and stays non-personalized', () => {
  const highGlucose = [{ name: 'Glucose', value: 200, unit: 'mg/dL', refMin: 70, refMax: 110, referenceSource: 'laboratory_report' }]
  for (const urgencyLevel of ['high', 'critical']) {
    const urgentResult = interpretReportResult({ urgencyLevel, parameters: highGlucose }, {
      ageDays: 30 * 365.2425,
      biologicalSex: 'male',
      pregnancyStatus: 'not_applicable',
    })
    assert.deepEqual(urgentResult.parameters[0].dietaryGuidance, [])
  }

  const minorResult = interpretReportResult({ urgencyLevel: 'moderate', parameters: highGlucose }, {
    ageDays: 16 * 365.2425,
    biologicalSex: 'female',
    pregnancyStatus: 'not_pregnant',
  })
  const pregnancyUnknownResult = interpretReportResult({ urgencyLevel: 'moderate', parameters: highGlucose }, {
    ageDays: 30 * 365.2425,
    biologicalSex: 'female',
    pregnancyStatus: 'unknown',
  })
  assert.equal(minorResult.parameters[0].dietaryGuidance[0].id, 'glucose')
  assert.equal(pregnancyUnknownResult.parameters[0].dietaryGuidance[0].id, 'glucose')
})

// ── 1. Basic Health Check ───────────────────────────────────────────────────
test('health check reports that the backend is running', async () => {
  const result = await request('/api/hello')
  assert.equal(result.status, 200)
  assert.equal(result.body.message, 'SwasthaSetu backend is running.')
})

test('CORS sends headers only for the configured frontend origin', async () => {
  const allowed = await fetch(`${baseUrl}/api/hello`, { headers: { Origin: 'http://trusted.test' } })
  assert.equal(allowed.headers.get('access-control-allow-origin'), 'http://trusted.test')
  const denied = await fetch(`${baseUrl}/api/hello`, { headers: { Origin: 'https://untrusted.test' } })
  assert.equal(denied.headers.get('access-control-allow-origin'), null)
})

test('per-user analysis limiter throttles one account without affecting another', () => {
  let now = 1000
  const limiter = createUserRateLimiter({ max: 1, windowMs: 5000, now: () => now })
  const call = (userId) => {
    const result = { statusCode: null, body: null, headers: {} }
    const res = {
      set: (key, value) => { result.headers[key] = value; return res },
      status: (code) => { result.statusCode = code; return res },
      json: (body) => { result.body = body; return res },
    }
    let continued = false
    limiter({ userId }, res, () => { continued = true })
    result.continued = continued
    return result
  }
  assert.equal(call('user-1').continued, true)
  assert.equal(call('user-1').statusCode, 429)
  assert.equal(call('user-2').continued, true)
  now += 5001
  assert.equal(call('user-1').continued, true)
})

test('ML provider failures preserve internal, unavailable, and processing timeout statuses', async () => {
  const originalFetch = global.fetch
  const originalMlUrl = process.env.ML_API_URL
  process.env.ML_API_URL = 'http://local-ml.test/analyze'
  try {
    global.fetch = async () => new Response(JSON.stringify({ error: 'model_not_ready' }), { status: 503 })
    await assert.rejects(analyzeReport({ path: __filename, mimetype: 'application/pdf' }), (error) => error instanceof MlServiceUnavailableError && error.statusCode === 503)

    global.fetch = async () => new Response(JSON.stringify({ error: 'Internal ML service error' }), { status: 500 })
    await assert.rejects(analyzeReport({ path: __filename, mimetype: 'application/pdf' }), (error) => error instanceof MlServiceInternalError && error.statusCode === 500)

    global.fetch = async () => new Response(JSON.stringify({ code: 'PROCESSING_TIMEOUT' }), { status: 504 })
    await assert.rejects(analyzeReport({ path: __filename, mimetype: 'application/pdf' }), (error) => error.statusCode === 504 && error.code === 'ML_PROCESSING_TIMEOUT')

    global.fetch = async () => { throw new TypeError('connection refused') }
    await assert.rejects(analyzeReport({ path: __filename, mimetype: 'application/pdf' }), (error) => error instanceof MlServiceUnavailableError && error.statusCode === 503)
  } finally {
    global.fetch = originalFetch
    process.env.ML_API_URL = originalMlUrl
  }
})

test('private endpoints reject requests without a verified bearer token', async () => {
  const unauthenticated = await request('/api/history', { headers: { Authorization: '' } })
  assert.equal(unauthenticated.status, 401)

  const filesBefore = new Set(await fs.readdir(uploadDirectory))
  const form = new FormData()
  form.append('file', new Blob(['private report'], { type: 'application/pdf' }), 'private-report.pdf')
  const rejectedUpload = await request('/api/analysis/report', {
    method: 'POST',
    body: form,
    headers: { Authorization: '' },
  })
  assert.equal(rejectedUpload.status, 401)
  assert.deepEqual(new Set(await fs.readdir(uploadDirectory)), filesBefore)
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
  loginTestCredentials = { identifier: email, password: 'CorrectPassword123!' }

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
  assert.equal(profileRes.body.profileComplete, false)

  const analysisBeforeProfileCompletion = await request('/api/analysis/report', {
    method: 'POST',
    body: JSON.stringify({}),
  })
  assert.equal(analysisBeforeProfileCompletion.status, 403)
  assert.equal(analysisBeforeProfileCompletion.body.code, 'PROFILE_INCOMPLETE')

  const historyBeforeProfileCompletion = await request('/api/history')
  assert.equal(historyBeforeProfileCompletion.status, 403)
  const imagingBeforeProfileCompletion = await request('/api/analysis/imaging', {
    method: 'POST',
    body: JSON.stringify({ aiProcessingConsent: true }),
  })
  assert.equal(imagingBeforeProfileCompletion.status, 403)
  const dermatologyBeforeProfileCompletion = await request('/api/analysis/dermatology', {
    method: 'POST',
    body: JSON.stringify({ symptoms: 'test', aiProcessingConsent: true }),
  })
  assert.equal(dermatologyBeforeProfileCompletion.status, 403)

  // Partial update: update only blood group
  const updateBlood = await request('/api/profile', {
    method: 'PUT',
    body: JSON.stringify({ bloodGroup: 'AB-', userId: 9999 }),
  })
  assert.equal(updateBlood.status, 200)
  assert.equal(updateBlood.body.bloodGroup, 'AB-')
  assert.equal(updateBlood.body.id, profileRes.body.id)

  // Empty update payload: retains existing data without error
  const emptyUpdate = await request('/api/profile', {
    method: 'PUT',
    body: JSON.stringify({}),
  })
  assert.equal(emptyUpdate.status, 200)
  assert.equal(emptyUpdate.body.bloodGroup, 'AB-')

  const setBiologicalSex = await request('/api/profile', {
    method: 'PUT',
    body: JSON.stringify({ biologicalSex: 'female' }),
  })
  assert.equal(setBiologicalSex.body.biologicalSex, 'female')

  const clearBiologicalSex = await request('/api/profile', {
    method: 'PUT',
    body: JSON.stringify({ biologicalSex: '' }),
  })
  assert.equal(clearBiologicalSex.body.biologicalSex, null)

  const invalidProfilePayload = await request('/api/profile', {
    method: 'PUT',
    body: JSON.stringify([]),
  })
  assert.equal(invalidProfilePayload.status, 400)

  const completedProfile = await request('/api/profile', {
    method: 'PUT',
    body: JSON.stringify({
      dob: '1990-01-01',
      biologicalSex: 'female',
      heightCm: '172.5',
      weightKg: '68',
      existingConditions: 'None reported',
      currentMedications: '',
      knownAllergies: 'Unknown',
      pregnancyStatus: 'unknown',
    }),
  })
  assert.equal(completedProfile.status, 200)
  assert.equal(completedProfile.body.profileComplete, true)
  assert.equal(completedProfile.body.heightCm, 172.5)
  assert.equal(completedProfile.body.weightKg, 68)
  assert.equal(completedProfile.body.existingConditions, 'None reported')
  assert.equal(completedProfile.body.pregnancyStatus, 'unknown')

  const invalidDob = await request('/api/profile', {
    method: 'PUT',
    body: JSON.stringify({ dob: 'not-a-date' }),
  })
  assert.equal(invalidDob.status, 400)

  const loginAgain = await request('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(loginTestCredentials),
  })
  assert.equal(loginAgain.status, 200)
  authToken = loginAgain.body.token
  const persistedProfile = await request('/api/profile')
  assert.equal(persistedProfile.body.profileComplete, true)
  assert.equal(persistedProfile.body.dob, '1990-01-01')
  assert.equal(persistedProfile.body.biologicalSex, 'female')
  assert.equal(persistedProfile.body.knownAllergies, 'Unknown')

  const maleProfile = await request('/api/profile', {
    method: 'PUT',
    body: JSON.stringify({ biologicalSex: 'male' }),
  })
  assert.equal(maleProfile.body.biologicalSex, 'male')
  assert.equal(maleProfile.body.pregnancyStatus, null)

  for (const biologicalSex of ['intersex', 'unknown', 'prefer_not_to_say', 'other']) {
    const saved = await request('/api/profile', {
      method: 'PUT', body: JSON.stringify({ biologicalSex, bloodGroup: 'Unknown' }),
    })
    assert.equal(saved.body.profileComplete, true)
    await request('/api/profile', { method: 'PUT', body: JSON.stringify({ bloodGroup: 'O+' }) })
    const refreshed = await request('/api/profile')
    assert.equal(refreshed.body.biologicalSex, biologicalSex)
    assert.equal(refreshed.body.bloodGroup, 'O+')
    assert.equal(refreshed.body.gender, maleProfile.body.gender)
  }
  const other = { biologicalSex: 'other', ageDays: 12000 }
  for (const [name, unit] of [['Hemoglobin', 'g/dL'], ['Creatinine', 'mg/dL']]) {
    assert.equal(interpretParameter({ name, unit, value: 1 }, other).status, 'Unable to Interpret')
  }
})

// ── 4. Mock Data & Urgency Edge Cases ───────────────────────────────────────
test('analysis history, detail access, and deletion are scoped to the JWT owner', async () => {
  const ownerToken = authToken
  const demoAnalysis = await request('/api/analysis/rpt_critical_001')
  assert.equal(demoAnalysis.status, 404)

  const firstOwnerAnalysis = await request('/api/analysis/dermatology', {
    method: 'POST',
    body: JSON.stringify({ method: 'symptoms', symptoms: 'itchy dry skin', aiProcessingConsent: true }),
  })
  assert.equal(firstOwnerAnalysis.status, 201)

  const secondOwner = await request('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: 'Second User',
      email: `second-${Date.now()}@example.com`,
      mobile: `${Math.floor(1000000000 + Math.random() * 9000000000)}`,
      password: 'secretpassword',
    }),
  })
  assert.equal(secondOwner.status, 201)
  const secondOwnerToken = secondOwner.body.token
  const ownerProfile = await request('/api/profile', { headers: { Authorization: `Bearer ${ownerToken}` } })
  const secondProfile = await request('/api/profile', { headers: { Authorization: `Bearer ${secondOwnerToken}` } })
  assert.notEqual(ownerProfile.body.id, secondProfile.body.id)
  const secondOwnerCompletedProfile = await request('/api/profile', {
    method: 'PUT',
    body: JSON.stringify({ dob: '1992-02-02', biologicalSex: 'prefer_not_to_say' }),
    headers: { Authorization: `Bearer ${secondOwnerToken}` },
  })
  assert.equal(secondOwnerCompletedProfile.body.profileComplete, true)
  const attemptedProfileOwnerChange = await request('/api/profile', {
    method: 'PUT',
    body: JSON.stringify({ userId: ownerProfile.body.id, state: 'Other user state' }),
    headers: { Authorization: `Bearer ${secondOwnerToken}` },
  })
  assert.equal(attemptedProfileOwnerChange.body.id, secondProfile.body.id)
  const ownerProfileAfterSpoof = await request('/api/profile', { headers: { Authorization: `Bearer ${ownerToken}` } })
  assert.notEqual(ownerProfileAfterSpoof.body.state, 'Other user state')

  const secondOwnerHistory = await request('/api/history', { headers: { Authorization: `Bearer ${secondOwnerToken}` } })
  assert.deepEqual(secondOwnerHistory.body, [])

  const secondOwnerAnalysis = await request('/api/analysis/dermatology', {
    method: 'POST',
    body: JSON.stringify({ method: 'symptoms', symptoms: 'itchy dry skin', aiProcessingConsent: true }),
    headers: { Authorization: `Bearer ${secondOwnerToken}` },
  })
  assert.equal(secondOwnerAnalysis.status, 201)
  assert.notEqual(firstOwnerAnalysis.body.id, secondOwnerAnalysis.body.id)

  const deniedDetail = await request(`/api/analysis/${secondOwnerAnalysis.body.id}`, {
    headers: { Authorization: `Bearer ${ownerToken}` },
  })
  assert.equal(deniedDetail.status, 404)
  const deniedDelete = await request(`/api/analysis/${secondOwnerAnalysis.body.id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${ownerToken}` },
  })
  assert.equal(deniedDelete.status, 404)

  const ownerHistory = await request('/api/history', { headers: { Authorization: `Bearer ${ownerToken}` } })
  assert.deepEqual(ownerHistory.body.map(({ id }) => id), [firstOwnerAnalysis.body.id])
  assert.ok(ownerHistory.body[0].nextStep)
  const successfulDelete = await request(`/api/analysis/${firstOwnerAnalysis.body.id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${ownerToken}` },
  })
  assert.equal(successfulDelete.status, 200)
  const historyAfterDelete = await request('/api/history', { headers: { Authorization: `Bearer ${ownerToken}` } })
  assert.deepEqual(historyAfterDelete.body, [])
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
test('brain MRI requires authentication and a complete profile, validates uploads and stays offline', async () => {
  const endpoint = '/api/analysis/mri'
  for (const Authorization of ['', 'Bearer invalid']) {
    const response = await request(endpoint, { method: 'POST', headers: { Authorization } })
    assert.equal(response.status, 401)
  }
  const account = await request('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      name: 'MRI Test', email: `mri-${Date.now()}@example.com`, password: 'secretpassword',
      mobile: String(Math.floor(1000000000 + Math.random() * 9000000000)),
    }),
  })
  assert.equal(account.status, 201)
  const headers = { Authorization: `Bearer ${account.body.token}` }
  const post = (body, route = endpoint) => request(route, { method: 'POST', headers, body })
  const blocked = await post('{}')
  assert.equal(blocked.status, 403)
  assert.equal(blocked.body.code, 'PROFILE_INCOMPLETE')
  const profile = await request('/api/profile', {
    method: 'PUT', headers, body: JSON.stringify({ dob: '1990-01-01', biologicalSex: 'prefer_not_to_say' }),
  })
  assert.equal(profile.body.profileComplete, true)

  const before = new Set(await fs.readdir(uploadDirectory))
  const bytes = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEklEQVR4nGOMqpjGwMDAxAAGABDOAWyCKqPIAAAAAElFTkSuQmCC', 'base64')
  function upload(content = bytes, mime = 'image/png', consent = true) {
    const form = new FormData()
    form.append('file', new Blob([content], { type: mime }), 'private-scan.png')
    if (consent) form.append('aiProcessingConsent', 'true')
    return form
  }
  const wrongType = upload()
  wrongType.append('type', 'xray')
  const duplicate = upload()
  duplicate.append('file', new Blob([bytes], { type: 'image/png' }), 'second.png')
  const noConsent = await post(upload(bytes, 'image/png', false))
  assert.equal(noConsent.status, 400)
  assert.match(noConsent.body.message, /processing notice/)
  for (const [body, status, code] of [
    [JSON.stringify({ aiProcessingConsent: true }), 400, 'UPLOAD_REQUIRED'],
    [wrongType, 400, 'INVALID_MODALITY'],
    [duplicate, 400, 'UPLOAD_INVALID'],
    [upload('invalid'), 415, 'UPLOAD_UNSUPPORTED_TYPE'],
    [upload(minimalPdfBuffer(), 'application/pdf'), 415, 'UPLOAD_UNSUPPORTED_TYPE'],
    [upload(Buffer.alloc(1048577)), 413, 'UPLOAD_TOO_LARGE'],
    [upload(), 503, 'MRI_UNAVAILABLE'],
  ]) {
    const response = await post(body)
    assert.equal(response.status, status)
    assert.equal(response.body.code, code)
    assert.deepEqual(new Set(await fs.readdir(uploadDirectory)), before)
  }
  for (const [fields, code] of [
    [{ modality: ' MRI ' }, 'MRI_UNAVAILABLE'],
    [{ type: ['mri', 'xray'] }, 'INVALID_MODALITY'],
    [{ type: 'xray', modality: 'mri' }, 'INVALID_MODALITY'],
    [{ type: 'brain_mri' }, 'INVALID_MODALITY'],
  ]) {
    const response = await post(JSON.stringify({ ...fields, aiProcessingConsent: true }), '/api/analysis/imaging')
    assert.equal(response.body.code, code)
  }
  assert.deepEqual((await request('/api/history', { headers })).body, [])
})

test('brain MRI verification rejects generic, uncertain, non-brain and low-confidence images', () => {
  for (const anatomy of [undefined, 'uncertain', 'spine', 'other']) {
    assert.throws(() => validateImageModality({ imageType: 'mri_scan', anatomy, confidence: 1 }, 'mri'), { statusCode: 422 })
  }
  assert.throws(() => validateImageModality({ imageType: 'mri_scan', anatomy: 'brain', confidence: 0.7 }, 'mri'), { statusCode: 422 })
  assert.throws(() => validateImageModality({ imageType: 'other', anatomy: 'brain', confidence: 1 }, 'mri'), { statusCode: 422 })
})

test('MRI provider payload binds the dedicated task, modality and anatomy to the verified upload', () => {
  const { ML_API_URL, ML_API_KEY } = process.env
  try {
    process.env.ML_API_URL = 'http://localhost/analyze'
    process.env.ML_API_KEY = 'test-only'
    const crypto = require('node:crypto')
    const sha256 = crypto.createHash('sha256').update('fixture').digest('hex')
    const base64 = Buffer.from('fixture').toString('base64')
    const file = { path: 'private', mimetype: 'image/png' }
    assert.equal(brainMRIProviderPayload(file, { base64, sha256 }), null)
    const payload = brainMRIProviderPayload(file, { base64, sha256, anatomy: 'brain' })
    assert.deepEqual(payload, {
      task: 'brain_mri', modality: 'mri',
      file: { mimeType: 'image/png', contentBase64: base64 },
      modalityVerification: {
        modality: 'mri', anatomy: 'brain', sha256,
        signature: crypto.createHmac('sha256', 'test-only').update(`brain_mri\nmri\nbrain\n${sha256}`).digest('hex'),
      },
    })
  } finally {
    process.env.ML_API_URL = ML_API_URL
    if (ML_API_KEY === undefined) delete process.env.ML_API_KEY
    else process.env.ML_API_KEY = ML_API_KEY
  }
})

test('MRI response schema accepts only dedicated classes and never infers confidence, urgency or ownership', () => {
  for (const classification of ['glioma', 'meningioma', 'pituitary_tumour', 'no_tumour']) {
    const result = normalizeMRIResult({ type: 'mri', classification, confidence: 1, urgencyLevel: 'low', userId: 'foreign', id: 'foreign' })
    assert.equal(result.classification, classification)
    if (classification === 'no_tumour') assert.equal(result.summary, 'Inconclusive — tumour cannot be ruled out.')
    assert.equal(result.confidence, null)
    assert.equal(result.urgencyLevel, 'unknown')
    assert.equal(result.userId, undefined)
    assert.equal(result.id, undefined)
    assert.match(result.disclaimer, /cannot rule out/)
  }
  for (const input of [null, {}, { type: 'xray', classification: 'glioma' }, { type: 'mri', classification: 'normal' }]) {
    assert.throws(() => normalizeMRIResult(input), { statusCode: 502, code: 'MRI_INVALID_RESPONSE' })
  }
})

test('analysis submission endpoints handle empty bodies, modalities, and multipart uploads', async () => {
  // Submission without file: uses fallback filename
  const reportFallback = await request('/api/analysis/report', {
    method: 'POST',
    body: JSON.stringify({}),
  })
  assert.equal(reportFallback.status, 422)

  // MRI analysis stays disabled until a dedicated model is available.
  const mriPost = await request('/api/analysis/imaging', {
    method: 'POST',
    body: JSON.stringify({ fileName: 'brain_scan.mri', type: 'mri', aiProcessingConsent: true }),
  })
  assert.equal(mriPost.status, 503)
  assert.equal(mriPost.body.code, 'MRI_UNAVAILABLE')

  const filesBeforeMriUpload = new Set(await fs.readdir(uploadDirectory))
  const mriForm = new FormData()
  mriForm.append('file', new Blob([minimalPdfBuffer()], { type: 'application/pdf' }), 'mri-upload.pdf')
  mriForm.append('type', 'mri')
  mriForm.append('aiProcessingConsent', 'true')
  const mriUpload = await request('/api/analysis/imaging', { method: 'POST', body: mriForm })
  assert.equal(mriUpload.status, 503)
  assert.equal(mriUpload.body.code, 'MRI_UNAVAILABLE')
  assert.deepEqual(new Set(await fs.readdir(uploadDirectory)), filesBeforeMriUpload)

  const xrayPost = await request('/api/analysis/imaging', {
    method: 'POST',
    body: JSON.stringify({ type: 'xray', aiProcessingConsent: true }),
  })
  assert.equal(xrayPost.status, 400)
  assert.equal(xrayPost.body.code, 'UPLOAD_REQUIRED')

  const imageRequired = await request('/api/analysis/dermatology', {
    method: 'POST',
    body: JSON.stringify({ method: 'image', aiProcessingConsent: true }),
  })
  assert.equal(imageRequired.status, 400)
  assert.equal(imageRequired.body.code, 'UPLOAD_REQUIRED')

  // Submission with Dermatology symptoms
  const dermPost = await request('/api/analysis/dermatology', {
    method: 'POST',
    body: JSON.stringify({ symptoms: 'Persistent itchy dry skin on elbows', method: 'symptoms', aiProcessingConsent: true }),
  })
  assert.equal(dermPost.status, 201)
  assert.equal(dermPost.body.type, 'dermatology')

  // Multipart report uploads require the single medical-data processing consent.
  const rejectedForm = new FormData()
  rejectedForm.append('file', new Blob(['sample lab report text'], { type: 'application/pdf' }), 'rejected-report.pdf')
  const rejectedUpload = await request('/api/analysis/report', { method: 'POST', body: rejectedForm })
  assert.equal(rejectedUpload.status, 415)

  const consentPdfForm = new FormData()
  consentPdfForm.append('file', new Blob([minimalPdfBuffer()], { type: 'application/pdf' }), 'consent-report.pdf')
  const consentRejected = await request('/api/analysis/report', { method: 'POST', body: consentPdfForm })
  assert.equal(consentRejected.status, 400)

  const consentRequired = await request('/api/analysis/dermatology', {
    method: 'POST',
    body: JSON.stringify({ symptoms: 'Persistent itchy dry skin on elbows', method: 'symptoms' }),
  })
  assert.equal(consentRequired.status, 400)

  const filesBeforeUpload = new Set(await fs.readdir(uploadDirectory))
  const form = new FormData()
  form.append('file', new Blob(['sample lab report text'], { type: 'application/pdf' }), 'uploaded-lab-report.pdf')
  form.append('aiProcessingConsent', 'true')
  const uploadRes = await request('/api/analysis/report', {
    method: 'POST',
    body: form,
    headers: {},
  })
  assert.equal(uploadRes.status, 415)
  assert.equal(uploadRes.body.code, 'UPLOAD_UNSUPPORTED_TYPE')
  assert.deepEqual(new Set(await fs.readdir(uploadDirectory)), filesBeforeUpload)

  const oversizedForm = new FormData()
  oversizedForm.append('file', new Blob([Buffer.alloc(1048577, 0x61)], { type: 'application/pdf' }), 'large-report.pdf')
  const oversizedUpload = await request('/api/analysis/report', { method: 'POST', body: oversizedForm })
  assert.equal(oversizedUpload.status, 413)
  assert.deepEqual(new Set(await fs.readdir(uploadDirectory)), filesBeforeUpload)

  const tooManyPagesForm = new FormData()
  tooManyPagesForm.append('file', new Blob([minimalPdfBuffer(undefined, 21)], { type: 'application/pdf' }), 'many-pages.pdf')
  const tooManyPages = await request('/api/analysis/report', { method: 'POST', body: tooManyPagesForm })
  assert.equal(tooManyPages.status, 413)
  assert.deepEqual(new Set(await fs.readdir(uploadDirectory)), filesBeforeUpload)

  const imageForm = new FormData()
  imageForm.append('file', new Blob(['image bytes'], { type: 'image/png' }), 'patient-name-scan.png')
  imageForm.append('type', 'mri')
  imageForm.append('aiProcessingConsent', 'true')
  const imageUpload = await request('/api/analysis/imaging', { method: 'POST', body: imageForm })
  assert.equal(imageUpload.status, 415)
  assert.equal(imageUpload.body.code, 'UPLOAD_UNSUPPORTED_TYPE')
  assert.deepEqual(new Set(await fs.readdir(uploadDirectory)), filesBeforeUpload)
})

test('valid PDF upload completes single-step analysis and is securely removed', async () => {
  const originalFetch = global.fetch
  const originalMlUrl = process.env.ML_API_URL
  process.env.ML_API_URL = 'http://local-ml.test/analyze'
  const filesBefore = new Set(await fs.readdir(uploadDirectory))
  global.fetch = async (input, options) => {
    if (String(input) === process.env.ML_API_URL) {
      const payload = JSON.parse(options.body)
      assert.equal(payload.file.mimeType, 'application/pdf')
      assert.ok(Buffer.from(payload.file.contentBase64, 'base64').subarray(0, 5).toString().startsWith('%PDF-'))
      assert.equal(payload.reviewOnly, undefined)
      assert.equal(payload.verifiedParameters, undefined)
      return new Response(JSON.stringify({
        type: 'medical_report',
        parameters: [{ name: 'Haemoglobin', value: 15, unit: 'g/dL', refMin: 13, refMax: 17, referenceSource: 'laboratory_report', isUncertain: false }],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } })
    }
    return originalFetch(input, options)
  }
  try {
    const form = new FormData()
    form.append('file', new Blob([minimalPdfBuffer()], { type: 'application/pdf' }), 'valid-report.pdf')
    form.append('patientInfoConfirmed', 'true')
    form.append('aiProcessingConsent', 'true')
    const response = await request('/api/analysis/report', { method: 'POST', body: form })
    assert.equal(response.status, 201)
    assert.equal(response.body.parameters[0].value, 15)
    assert.equal(response.body.parameters[0].status, 'Normal')
    assert.deepEqual(new Set(await fs.readdir(uploadDirectory)), filesBefore)
  } finally {
    global.fetch = originalFetch
    process.env.ML_API_URL = originalMlUrl
  }
})

// ── 7. Security Regression Tests ─────────────────────────────────────────────
test('security regression: rejects missing, invalid, expired JWTs and fails securely when JWT_SECRET is missing', async () => {
  const activeSecret = process.env.JWT_SECRET

  // 1. Missing JWT on protected endpoints (even with DATABASE_URL unset)
  for (const endpoint of ['/api/profile', '/api/history', '/api/analysis/rpt_001']) {
    const res = await request(endpoint, { headers: { Authorization: '' } })
    assert.equal(res.status, 401)
  }

  // 2. Non-Bearer scheme rejected
  const basicAuth = await request('/api/profile', { headers: { Authorization: 'Basic dXNlcjpwYXNz' } })
  assert.equal(basicAuth.status, 401)

  // 3. Invalid signature rejected
  const badSigToken = jwt.sign({ sub: '1' }, 'wrong-secret', { algorithm: 'HS256', expiresIn: '1h' })
  const badSigRes = await request('/api/profile', { headers: { Authorization: `Bearer ${badSigToken}` } })
  assert.equal(badSigRes.status, 401)

  // 4. Expired JWT rejected
  const expiredToken = jwt.sign({ sub: '1' }, activeSecret, { algorithm: 'HS256', expiresIn: '-10s' })
  const expiredRes = await request('/api/profile', { headers: { Authorization: `Bearer ${expiredToken}` } })
  assert.equal(expiredRes.status, 401)

  // 5. Missing JWT_SECRET fails securely with 503 (never falls back to hardcoded secret)
  const savedSecret = process.env.JWT_SECRET
  try {
    delete process.env.JWT_SECRET
    const noSecretProtected = await request('/api/profile', { headers: { Authorization: `Bearer ${authToken}` } })
    assert.equal(noSecretProtected.status, 503)

    const noSecretLogin = await request('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ identifier: 'anyone@example.com', password: 'password123' }),
    })
    assert.equal(noSecretLogin.status, 503)
  } finally {
    process.env.JWT_SECRET = savedSecret
  }
})

test('logout invalidates prior sessions but a stale logout cannot revoke a new login', async () => {
  const login = () => request('/api/auth/login', {
    method: 'POST', body: JSON.stringify(loginTestCredentials),
  })
  const signOut = token => request('/api/auth/logout', {
    method: 'POST', headers: { Authorization: `Bearer ${token}` },
  })
  const first = await login()
  assert.equal(first.status, 200)
  assert.equal((await signOut(first.body.token)).status, 200)
  assert.equal((await request('/api/profile', {
    headers: { Authorization: `Bearer ${first.body.token}` },
  })).status, 401)
  const fresh = await login()
  assert.equal(fresh.status, 200)
  assert.equal((await signOut(first.body.token)).status, 401)
  assert.equal((await request('/api/profile', {
    headers: { Authorization: `Bearer ${fresh.body.token}` },
  })).status, 200)
})
