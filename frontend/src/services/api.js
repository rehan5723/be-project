import i18n from '../i18n'
import en from '../locales/en.json'

/**
 * api.js — Swasthya Setu API service layer.
 *
 * All UI components call these functions, never raw fetch calls.
 * Keeps HTTP details out of page components.
 */

// Only localize known validation errors. Preserve unrecognized server messages.
const errorKeys = new Map(Object.entries(en.errors).map(([key, message]) => [message, key]))

async function request(path, options = {}) {
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData
  const { headers: requestHeaders = {}, ...fetchOptions } = options
  let token
  try {
    const session = JSON.parse(localStorage.getItem('swasthya_setu_session') || 'null')
    token = session?.token
  } catch {
    token = undefined
  }
  const authHeaders = token ? { Authorization: `Bearer ${token}` } : {}
  const response = await fetch(`/api${path}`, {
    ...fetchOptions,
    headers: isFormData
      ? { ...requestHeaders, ...authHeaders }
      : { 'Content-Type': 'application/json', ...requestHeaders, ...authHeaders },
  }).catch((error) => {
    if (error instanceof TypeError) throw new Error(i18n.t('errors.network'))
    throw error
  })
  const payload = await response.json().catch(() => ({}))
  if (!response.ok) {
    const key = errorKeys.get(payload.message)
    const error = new Error(key ? i18n.t(`errors.${key}`) : payload.message || i18n.t('errors.request'))
    error.status = response.status
    error.code = payload.code
    throw error
  }
  return payload
}

/* ── Auth ────────────────────────────────────────────── */

export async function loginUser({ identifier, country, password }) {
  return request('/auth/login', { method: 'POST', body: JSON.stringify({ identifier, country, password }) })
}

export function logoutUser() {
  return request('/auth/logout', { method: 'POST', keepalive: true, signal: AbortSignal.timeout(10000) })
}

export async function registerUser({ name, email, mobile, country, password }) {
  return request('/auth/register', { method: 'POST', body: JSON.stringify({ name, email, mobile, country, password }) })
}

export async function requestPasswordReset(email) {
  return request('/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email }) })
}

export async function resetPassword({ token, password }) {
  return request('/auth/reset-password', { method: 'POST', body: JSON.stringify({ token, password }) })
}

/* ── User Profile ────────────────────────────────────── */

export async function getUserProfile() {
  return request('/profile')
}

export async function updateUserProfile(updates) {
  return request('/profile', { method: 'PUT', body: JSON.stringify(updates) })
}

/* ── Medical Report Analysis ────────────────────────── */

/**
 * @param {File} file - The uploaded report file
 * @returns {Promise<object>} Analysis result
 */
export async function analyzeMedicalReport(file, patientInfo) {
  const body = new FormData()
  body.append('file', file)
  body.append('aiProcessingConsent', String(Boolean(patientInfo.aiProcessingConsent)))
  return request('/analysis/report', { method: 'POST', body })
}

/* ── Imaging Analysis ────────────────────────────────── */

/**
 * @param {File} file - Uploaded chest X-ray image
 */
export async function analyzeBrainMRI(file, consent) {
  const body = new FormData()
  body.append('file', file)
  body.append('aiProcessingConsent', String(Boolean(consent)))
  return request('/analysis/mri', { method: 'POST', body })
}

export async function analyzeXRay(file, aiProcessingConsent) {
  const body = new FormData()
  body.append('file', file)
  body.append('type', 'xray')
  body.append('aiProcessingConsent', String(Boolean(aiProcessingConsent)))
  return request('/analysis/imaging', { method: 'POST', body })
}

/* ── Dermatology Analysis ───────────────────────────── */

/**
 * @param {File} image - Uploaded skin image
 */
export async function analyzeDermatologyImage(image, aiProcessingConsent) {
  const body = new FormData()
  body.append('file', image)
  body.append('method', 'image')
  body.append('aiProcessingConsent', String(Boolean(aiProcessingConsent)))
  return request('/analysis/dermatology', { method: 'POST', body })
}

/**
 * @param {string} symptoms - Text description of symptoms
 */
export async function analyzeDermatologySymptoms(symptoms, aiProcessingConsent) {
  return request('/analysis/dermatology', { method: 'POST', body: JSON.stringify({ symptoms, method: 'symptoms', aiProcessingConsent: Boolean(aiProcessingConsent) }) })
}

/* ── Government Schemes ──────────────────────────────── */

/**
 * @param {{ age, state, district, income, condition, other }} eligibilityInfo
 */
export async function getGovernmentSchemes(eligibilityInfo) {
  const state = encodeURIComponent(eligibilityInfo?.state || '')
  return request(`/schemes${state ? `?state=${state}` : ''}`)
}

/* ── Analysis History ────────────────────────────────── */

export async function getAnalysisHistory() {
  return request('/history')
}

export async function getAnalysisById(id) {
  return request(`/analysis/${encodeURIComponent(id)}`)
}

export async function deleteAnalysisById(id) {
  return request(`/analysis/${encodeURIComponent(id)}`, { method: 'DELETE' })
}
