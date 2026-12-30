const fs = require('node:fs/promises')
const { PDFParse } = require('pdf-parse')

const UPLOAD_MAX_BYTES = positiveInteger(process.env.UPLOAD_MAX_BYTES, 10 * 1024 * 1024)
const UPLOAD_MAX_IMAGE_PIXELS = positiveInteger(process.env.UPLOAD_MAX_IMAGE_PIXELS, 25_000_000)
const UPLOAD_MAX_PDF_PAGES = positiveInteger(process.env.UPLOAD_MAX_PDF_PAGES, 20)
const UPLOAD_VALIDATION_TIMEOUT_MS = positiveInteger(process.env.UPLOAD_VALIDATION_TIMEOUT_MS, 8_000)

class UploadValidationError extends Error {
  constructor(statusCode, code, message) {
    super(message)
    this.name = 'UploadValidationError'
    this.statusCode = statusCode
    this.code = code
  }
}

function positiveInteger(raw, fallback) {
  const value = Number(raw)
  return Number.isSafeInteger(value) && value > 0 ? value : fallback
}

function invalidUpload(message = 'The uploaded file is invalid.') {
  return new UploadValidationError(400, 'UPLOAD_INVALID', message)
}

function unsupportedUpload(message = 'The uploaded file type is not supported or does not match its content.') {
  return new UploadValidationError(415, 'UPLOAD_UNSUPPORTED_TYPE', message)
}

function oversizedUpload(message = 'The uploaded file exceeds a configured size or processing limit.') {
  return new UploadValidationError(413, 'UPLOAD_LIMIT_EXCEEDED', message)
}

function detectMimeType(bytes) {
  if (bytes.subarray(0, 5).equals(Buffer.from('%PDF-'))) return 'application/pdf'
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png'
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp'
  return null
}

function readJpegDimensions(bytes) {
  let offset = 2
  const startOfFrame = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf])
  while (offset + 4 < bytes.length) {
    if (bytes[offset] !== 0xff) { offset += 1; continue }
    while (bytes[offset] === 0xff) offset += 1
    const marker = bytes[offset++]
    if (marker === 0xd9 || marker === 0xda) break
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue
    if (offset + 2 > bytes.length) break
    const segmentLength = bytes.readUInt16BE(offset)
    if (segmentLength < 2 || offset + segmentLength > bytes.length) break
    if (startOfFrame.has(marker) && segmentLength >= 7) {
      return { width: bytes.readUInt16BE(offset + 5), height: bytes.readUInt16BE(offset + 3) }
    }
    offset += segmentLength
  }
  return null
}

function readWebpDimensions(bytes) {
  const kind = bytes.toString('ascii', 12, 16)
  if (kind === 'VP8X' && bytes.length >= 30) {
    return {
      width: 1 + bytes[24] + (bytes[25] << 8) + (bytes[26] << 16),
      height: 1 + bytes[27] + (bytes[28] << 8) + (bytes[29] << 16),
    }
  }
  if (kind === 'VP8L' && bytes.length >= 25 && bytes[20] === 0x2f) {
    return {
      width: 1 + bytes[21] + ((bytes[22] & 0x3f) << 8),
      height: 1 + (bytes[22] >> 6) + (bytes[23] << 2) + ((bytes[24] & 0x0f) << 10),
    }
  }
  if (kind === 'VP8 ' && bytes.length >= 30 && bytes[23] === 0x9d && bytes[24] === 0x01 && bytes[25] === 0x2a) {
    return { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff }
  }
  return null
}

function readImageDimensions(bytes, mime) {
  if (mime === 'image/png' && bytes.length >= 24) return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) }
  if (mime === 'image/jpeg') return readJpegDimensions(bytes)
  if (mime === 'image/webp') return readWebpDimensions(bytes)
  return null
}

function hasValidImageStructure(bytes, mime) {
  if (mime === 'image/png') {
    return bytes.length >= 45 && bytes.readUInt32BE(8) === 13 &&
      bytes.toString('ascii', 12, 16) === 'IHDR' && bytes.toString('ascii', bytes.length - 8, bytes.length - 4) === 'IEND'
  }
  if (mime === 'image/jpeg') return bytes.length >= 4 && bytes.subarray(-2).equals(Buffer.from([0xff, 0xd9]))
  if (mime === 'image/webp') {
    return bytes.length >= 30 && bytes.readUInt32LE(4) + 8 <= bytes.length && Boolean(readWebpDimensions(bytes))
  }
  return false
}

async function validatePdf(bytes) {
  let parser
  let timeout
  try {
    parser = new PDFParse({ data: bytes })
    const result = await Promise.race([
      parser.getInfo(),
      new Promise((_, reject) => {
        timeout = setTimeout(() => reject(new UploadValidationError(
          504,
          'UPLOAD_VALIDATION_TIMEOUT',
          'The PDF exceeded the upload validation time limit.',
        )), UPLOAD_VALIDATION_TIMEOUT_MS)
      }),
    ])
    const pages = Number(result.total)
    if (!Number.isInteger(pages) || pages < 1) throw invalidUpload('The uploaded PDF contains no readable pages.')
    if (pages > UPLOAD_MAX_PDF_PAGES) throw oversizedUpload('The PDF exceeds the configured page limit.')
  } catch (error) {
    if (error instanceof UploadValidationError) throw error
    throw invalidUpload('The uploaded PDF is damaged or unreadable.')
  } finally {
    clearTimeout(timeout)
    if (parser?.destroy) {
      try { await parser.destroy() } catch {}
    }
  }
}

async function validateUploadedFile(file) {
  if (!file) return null
  if (file.size > UPLOAD_MAX_BYTES) throw oversizedUpload()
  const bytes = await fs.readFile(file.path)
  if (bytes.length > UPLOAD_MAX_BYTES) throw oversizedUpload()
  const actualMimeType = detectMimeType(bytes)
  if (!actualMimeType || actualMimeType !== file.mimetype) throw unsupportedUpload()

  if (actualMimeType === 'application/pdf') {
    await validatePdf(bytes)
    return actualMimeType
  }
  const dimensions = readImageDimensions(bytes, actualMimeType)
  if (!dimensions || dimensions.width < 1 || dimensions.height < 1 || !hasValidImageStructure(bytes, actualMimeType)) {
    throw invalidUpload('The uploaded image is damaged or unreadable.')
  }
  if (dimensions.width * dimensions.height > UPLOAD_MAX_IMAGE_PIXELS) throw oversizedUpload('The image exceeds the configured pixel limit.')
  return actualMimeType
}

module.exports = {
  UPLOAD_MAX_BYTES,
  UPLOAD_MAX_IMAGE_PIXELS,
  UPLOAD_MAX_PDF_PAGES,
  UploadValidationError,
  detectMimeType,
  hasValidImageStructure,
  readImageDimensions,
  validateUploadedFile,
}
