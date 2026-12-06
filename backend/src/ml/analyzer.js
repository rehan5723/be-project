const fs = require('node:fs/promises')
const path = require('node:path')
const { getGroqClient } = require('../groq')

const DISCLAIMER = 'AI-assisted information only. This is not a medical diagnosis — always consult a qualified healthcare professional.'
const VISION_MODEL = 'qwen/qwen3.8-27b'
const TEXT_MODEL = 'openai/gpt-oss-120b'

/* ─── Demo fallbacks (used when GROQ_API_KEY is not set) ─── */

function demoReport(file) {
  return {
    type: 'medical_report',
    urgencyLevel: 'moderate',
    summary: { total: 0, normal: 0, attention: 0, highPriority: 0 },
    parameters: [],
    explanation: { simple: 'No AI model is configured. The uploaded file was received but not clinically interpreted.' },
    nextStep: 'Add your GROQ_API_KEY to backend/.env and restart the server.',
    disclaimer: DISCLAIMER,
    provider: 'development-baseline',
    sourceFile: file?.originalname,
  }
}

function demoImaging(type, file) {
  return {
    type,
    urgencyLevel: 'unknown',
    region: type === 'mri' ? 'Brain' : 'Chest',
    findings: [],
    summary: 'No AI model is configured. The uploaded image was received but not clinically interpreted.',
    nextStep: 'Add your GROQ_API_KEY to backend/.env and restart the server.',
    disclaimer: DISCLAIMER,
    provider: 'development-baseline',
    sourceFile: file?.originalname,
  }
}

function demoDermatology(method, file, symptoms) {
  return {
    type: 'dermatology',
    method,
    urgencyLevel: 'unknown',
    possibleConditions: [],
    generalPrecautions: ['Avoid irritating the affected area', 'Do not use prescription treatment without professional guidance'],
    thingsToAvoid: ['Picking or scratching the area'],
    whenToSeek: 'Seek prompt care for rapid spread, fever, facial swelling, breathing difficulty, or severe pain.',
    nextStep: 'Add your GROQ_API_KEY to backend/.env and restart the server.',
    disclaimer: DISCLAIMER,
    provider: 'development-baseline',
    sourceFile: file?.originalname,
    symptoms,
  }
}

/* ─── Helpers ─── */

/** Read file bytes and return base64 + mime */
async function toBase64(file) {
  const bytes = await fs.readFile(file.path)
  return { base64: bytes.toString('base64'), mime: file.mimetype }
}

/** Extract plain text from a PDF using pdf-parse */
async function extractPdfText(file) {
  try {
    const pdfParseMod = require('pdf-parse')
    const bytes = await fs.readFile(file.path)
    if (typeof pdfParseMod === 'function') {
      const data = await pdfParseMod(bytes)
      return data.text?.trim() || ''
    }
    if (pdfParseMod?.PDFParse) {
      const parser = new pdfParseMod.PDFParse({ data: bytes })
      const data = await parser.getText()
      return data?.text?.trim() || ''
    }
    return ''
  } catch (err) {
    console.warn('[extractPdfText] Warning extracting PDF text:', err.message)
    return ''
  }
}

/** Parse JSON safely from model output — handles fences, preambles, and raw text */
function parseJSON(raw) {
  const text = (raw || '').trim()

  // 1. Try direct parse
  try {
    return JSON.parse(text)
  } catch {}

  // 2. Extract content from markdown code fence ```json ... ```
  const codeBlockMatch = text.match(/```(?:json)?\s*([\s\S]*?)\s*```/i)
  if (codeBlockMatch) {
    try {
      return JSON.parse(codeBlockMatch[1].trim())
    } catch {}
  }

  // 3. Find outermost object { ... }
  const firstBrace = text.indexOf('{')
  const lastBrace = text.lastIndexOf('}')
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    try {
      return JSON.parse(text.slice(firstBrace, lastBrace + 1))
    } catch {}
  }

  // 4. Find outermost array [ ... ]
  const firstBracket = text.indexOf('[')
  const lastBracket = text.lastIndexOf(']')
  if (firstBracket !== -1 && lastBracket > firstBracket) {
    try {
      return JSON.parse(text.slice(firstBracket, lastBracket + 1))
    } catch {}
  }

  throw new Error(`Failed to parse model output as JSON: ${text.slice(0, 100)}...`)
}

/** Call Groq chat completions and parse the JSON response */
async function groqJSON(groq, model, messages) {
  const completion = await groq.chat.completions.create({ model, messages, temperature: 0.2, max_tokens: 2048 })
  const raw = completion.choices?.[0]?.message?.content || '{}'
  return parseJSON(raw)
}

/* ─── External ML provider passthrough (legacy hook) ─── */

async function callProvider(payload) {
  if (!process.env.ML_API_URL) return null
  try {
    const headers = { 'Content-Type': 'application/json' }
    if (process.env.ML_API_KEY) headers.Authorization = `Bearer ${process.env.ML_API_KEY}`
    const response = await fetch(process.env.ML_API_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    })

    if (!response.ok) {
      // 503 model_not_ready or other error -> fall back to Groq
      const body = await response.json().catch(() => ({}))
      console.warn(`[callProvider] ML service status ${response.status} (${body.error || 'error'}). Falling back to Groq.`)
      return null
    }

    const result = await response.json()
    return result
  } catch (err) {
    console.warn('[callProvider] ML microservice unreachable, falling back to Groq:', err.message)
    return null
  }
}

async function filePayload(file) {
  if (!file) return undefined
  const content = await fs.readFile(file.path)
  return { name: file.originalname, mimeType: file.mimetype, contentBase64: content.toString('base64') }
}

/* ─── Medical Report Analysis ─── */

const REPORT_PROMPT = `You are a medical lab report analyzer. Analyze the report content provided and return ONLY valid JSON — no explanation, no markdown, no extra text.

Return this exact schema:
{
  "urgencyLevel": "low" | "moderate" | "high",
  "summary": { "total": <number>, "normal": <number>, "attention": <number>, "highPriority": <number> },
  "parameters": [
    { "name": "<string>", "value": <number>, "unit": "<string>", "refMin": <number>, "refMax": <number>, "status": "normal" | "attention" | "high" }
  ],
  "explanation": { "simple": "<plain English summary for patient, 2-3 sentences>" },
  "nextStep": "<recommended next action for patient>",
  "disclaimer": "AI-assisted information only. This is not a medical diagnosis — always consult a qualified healthcare professional."
}

Rules:
- status "high" means out-of-range in a concerning direction (high priority)
- status "attention" means borderline or mildly abnormal
- status "normal" means within reference range
- If you cannot read any parameters, return an empty parameters array and urgencyLevel "unknown"`

async function analyzeReport(file) {
  // Legacy passthrough
  const providerResult = await callProvider({ task: 'medical_report', file: await filePayload(file) })
  if (providerResult) return providerResult

  const groq = getGroqClient()
  if (!groq) return demoReport(file)

  try {
    let messages

    if (file && file.mimetype === 'application/pdf') {
      // PDF → extract text → send as text message
      const text = await extractPdfText(file)
      if (!text) {
        // PDF text extraction failed, try vision on first page hint
        return demoReport(file)
      }
      messages = [
        {
          role: 'user',
          content: `${REPORT_PROMPT}\n\n--- REPORT TEXT ---\n${text.slice(0, 12000)}`,
        },
      ]
    } else if (file) {
      // Image-based report (JPEG/PNG scan) → send as vision
      const { base64, mime } = await toBase64(file)
      messages = [
        {
          role: 'user',
          content: [
            { type: 'text', text: REPORT_PROMPT },
            { type: 'image_url', image_url: { url: `data:${mime};base64,${base64}` } },
          ],
        },
      ]
    } else {
      return demoReport(file)
    }

    const model = (file && file.mimetype === 'application/pdf') ? TEXT_MODEL : VISION_MODEL
    const result = await groqJSON(groq, model, messages)
    return { type: 'medical_report', provider: 'groq', ...result }
  } catch (err) {
    console.error('[analyzeReport] Groq error:', err.message)
    return demoReport(file)
  }
}

/* ─── Imaging Analysis (X-ray / MRI) ─── */

function imagingPrompt(type) {
  return `You are a radiology AI assistant. Analyze this ${type === 'mri' ? 'MRI scan' : 'chest X-ray'} and return ONLY valid JSON — no explanation, no markdown, no extra text.

Return this exact schema:
{
  "urgencyLevel": "low" | "moderate" | "high" | "unknown",
  "region": "<body region visible in image>",
  "findings": [
    { "label": "<anatomical label>", "finding": "<observation>", "confidence": <0.0-1.0> }
  ],
  "summary": "<2-3 sentence plain English summary>",
  "nextStep": "<recommended next action>",
  "disclaimer": "AI-assisted information only. This is not a medical diagnosis — always consult a qualified healthcare professional."
}

Rules:
- Be conservative — only report findings you can clearly observe
- confidence should reflect how clearly the finding is visible
- If image quality is poor or region is unclear, set urgencyLevel to "unknown"
- Do not diagnose — describe observations only`
}

async function analyzeImaging(type, file) {
  const providerResult = await callProvider({ task: 'medical_imaging', modality: type, file: await filePayload(file) })
  if (providerResult) return providerResult

  const groq = getGroqClient()
  if (!groq || !file) return demoImaging(type, file)

  try {
    const { base64, mime } = await toBase64(file)
    const messages = [
      {
        role: 'user',
        content: [
          { type: 'text', text: imagingPrompt(type) },
          { type: 'image_url', image_url: { url: `data:${mime};base64,${base64}` } },
        ],
      },
    ]

    const result = await groqJSON(groq, VISION_MODEL, messages)
    return { type, provider: 'groq', ...result }
  } catch (err) {
    console.error('[analyzeImaging] Groq error:', err.message)
    return demoImaging(type, file)
  }
}

/* ─── Dermatology Analysis ─── */

const DERM_IMAGE_PROMPT = `You are a dermatology AI assistant. Analyze this skin image and return ONLY valid JSON — no explanation, no markdown, no extra text.

Return this exact schema:
{
  "urgencyLevel": "low" | "moderate" | "high" | "unknown",
  "possibleConditions": [
    { "name": "<condition name>", "confidence": <0.0-1.0>, "matchingSymptoms": ["<symptom>"], "description": "<1-2 sentence plain description>" }
  ],
  "generalPrecautions": ["<actionable precaution>"],
  "thingsToAvoid": ["<thing to avoid>"],
  "whenToSeek": "<when to seek emergency/urgent care>",
  "nextStep": "<recommended next action>",
  "disclaimer": "AI-assisted information only. This is not a medical diagnosis — always consult a qualified healthcare professional."
}

Rules:
- List up to 3 most likely conditions, ordered by confidence (highest first)
- Be conservative with high urgencyLevel — only use for clearly alarming signs
- If image is unclear or not a skin image, return empty possibleConditions and urgencyLevel "unknown"`

function dermSymptomsPrompt(symptoms) {
  return `You are a dermatology AI assistant. A patient describes the following skin symptoms: "${symptoms}"

Analyze these symptoms and return ONLY valid JSON — no explanation, no markdown, no extra text.

Return this exact schema:
{
  "urgencyLevel": "low" | "moderate" | "high" | "unknown",
  "possibleConditions": [
    { "name": "<condition name>", "confidence": <0.0-1.0>, "matchingSymptoms": ["<symptom>"], "description": "<1-2 sentence plain description>" }
  ],
  "generalPrecautions": ["<actionable precaution>"],
  "thingsToAvoid": ["<thing to avoid>"],
  "whenToSeek": "<when to seek emergency/urgent care>",
  "nextStep": "<recommended next action>",
  "disclaimer": "AI-assisted information only. This is not a medical diagnosis — always consult a qualified healthcare professional."
}

Rules:
- List up to 3 most likely conditions, ordered by confidence (highest first)
- Base confidence on symptom match strength, not certainty of diagnosis
- Always recommend professional evaluation`
}

async function analyzeDermatology({ method, file, symptoms }) {
  const providerResult = await callProvider({ task: 'dermatology', method, symptoms, file: await filePayload(file) })
  if (providerResult) return providerResult

  const groq = getGroqClient()
  if (!groq) return demoDermatology(method, file, symptoms)

  try {
    let result

    if (method === 'image' && file) {
      // Vision path
      const { base64, mime } = await toBase64(file)
      const messages = [
        {
          role: 'user',
          content: [
            { type: 'text', text: DERM_IMAGE_PROMPT },
            { type: 'image_url', image_url: { url: `data:${mime};base64,${base64}` } },
          ],
        },
      ]
      result = await groqJSON(groq, VISION_MODEL, messages)
    } else {
      // Text / symptoms path
      const messages = [{ role: 'user', content: dermSymptomsPrompt(symptoms || '') }]
      result = await groqJSON(groq, TEXT_MODEL, messages)
    }

    return { type: 'dermatology', method, provider: 'groq', symptoms, ...result }
  } catch (err) {
    console.error('[analyzeDermatology] Groq error:', err.message)
    return demoDermatology(method, file, symptoms)
  }
}

module.exports = { analyzeReport, analyzeImaging, analyzeDermatology }

