// Keep comparison signs and significant digits, including in stored reports.
export function measurementText(parameter) {
  const { value, valueOperator, rawValue } = parameter
  if (value == null || value === '') return '—'
  const raw = String(rawValue ?? '').trim().match(/^(<=|>=|[<>≤≥])?\s*([+-]?[\d,.]+(?:e[+-]?\d+)?)$/i)
  const sign = valueOperator && valueOperator !== '=' ? valueOperator : raw?.[1] || ''
  const digits = raw && Number(raw[2].replaceAll(',', '')) === value ? raw[2] : String(value)
  return sign + digits
}

export function referenceText(parameter) {
  const { refMin, refMax, refMinOperator, refMaxOperator } = parameter
  const lower = Number.isFinite(refMin)
  const upper = Number.isFinite(refMax)
  const printed = parameter.rawReference?.trim()
  if (printed && !parameter.referenceSourceUrl && (lower || upper || !/^[-‐‑‒–—−]/.test(printed))) {
    const unit = parameter.referenceUnit || parameter.unit || ''
    return unit && !printed.endsWith(unit) ? printed + ' ' + unit : printed
  }
  if (!lower && !upper) return '—'
  const bounds = []
  if (lower) bounds.push((refMinOperator || '≥') + ' ' + refMin)
  if (upper) bounds.push((refMaxOperator || '≤') + ' ' + refMax)
  const closed = lower && upper && refMinOperator !== '>' && refMaxOperator !== '<'
  const limits = closed ? refMin + ' - ' + refMax : bounds.join(', ')
  return (limits + ' ' + (parameter.referenceUnit || parameter.unit || '')).trim()
}
