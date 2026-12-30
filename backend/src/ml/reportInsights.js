const { rules, habits, sources } = require('./insightRules')

const RULE_VERSION = '1.0.0'
const byMarker = new Map(Object.entries(rules).flatMap(([id, rule]) =>
  rule.markers.map(marker => [marker, id])))

function qualityIssue(row) {
  const original = row.originalExtraction || {}
  if (row.unitScaleConflict) return 'scale'
  if (row.associationConflict || row.measurementConflict || original.associationConflict ||
      original.measurementConflict || original.conflictingFields?.length) return 'conflict'
  if (typeof row.unit !== 'string' || !row.unit.trim() || row.uncertainFields?.includes('unit')) return 'unit'
  if (!Number.isFinite(row.value) || row.measurementUnverified || row.ambiguousDecimal ||
      (row.valueOperator && row.valueOperator !== '=')) return 'measurement'
  if (!row.referenceSource || (!Number.isFinite(row.refMin) && !Number.isFinite(row.refMax))) return 'range'
  if (row.isUncertain || row.uncertainFields?.length || !['High', 'Low', 'Normal'].includes(row.status)) return 'uncertain'
  return null
}

// Only consume the final deterministic comparisons. Indexes refer to the saved
// parameters array, which holds the original values, units and reference bounds.
function buildReportInsights(parameters, canonicalParameter, patientInfo = {}, urgencyLevel) {
  const warnings = new Map()
  const groups = new Map()
  const seen = new Map()
  const refs = new Set(['limits'])
  const warn = (code, index) => {
    if (!warnings.has(code)) warnings.set(code, [])
    warnings.get(code).push(index)
  }
  const candidates = []
  parameters.forEach((row, index) => {
    const issue = qualityIssue(row)
    if (issue) return warn(issue, index)
    const marker = canonicalParameter(row.name)
    if (row.referenceSourceUrl) warn('fallback', index)
    if (!seen.has(marker)) seen.set(marker, new Set())
    seen.get(marker).add(row.status)
    candidates.push({ index, marker, status: row.status })
  })

  let within = 0
  for (const item of candidates) {
    const { index, marker, status } = item
    if (seen.get(marker).size > 1) {
      warn('conflict', index)
      continue
    }
    if (status === 'Normal') {
      within++
      continue
    }
    const id = byMarker.get(marker)
    if (!id) {
      warn('unsupported', index)
      continue
    }
    if (!groups.has(id)) groups.set(id, [])
    groups.get(id).push(item)
  }

  const highPriority = ['high', 'critical'].includes(String(urgencyLevel).toLowerCase())
  const restrictDiet = highPriority || patientInfo?.pregnancyStatus === 'pregnant' ||
    (Number.isFinite(patientInfo?.ageDays) && patientInfo.ageDays < 18 * 365.2425)
  const sections = []
  let activityCovered = false
  for (const [id, items] of groups) {
    const { title, meaning, discuss, refs: ruleRefs } = rules[id]
    const has = (marker, status) => items.some(item => item.marker === marker && (!status || item.status === status))
    const tips = []
    const mixed = items.some(item => item.status === 'High') && items.some(item => item.status === 'Low')
    if (id === 'sugar' && mixed) items.forEach(item => warn('mixedSugar', item.index))
    if (!restrictDiet) {
      if (id === 'red' && has('hemoglobin', 'Low') && !mixed) tips.push('iron')
      if (id === 'sugar' && !mixed && items[0].status === 'High') tips.push('meals')
      if (id === 'lipids' && ['ldl', 'cholesterol', 'triglycerides'].some(key => has(key, 'High'))) tips.push('fats')
      if (has('vitamin_b12', 'Low')) tips.push('b12Food')
      if (has('vitamin_d', 'Low')) tips.push('dFood')
    }
    const references = [...ruleRefs, ...tips]
    if (!highPriority && !activityCovered && (has('alt', 'High') || has('creatinine', 'High'))) {
      tips.push('activity')
      if (has('alt')) references.push('alt')
      activityCovered = true
    }
    if (has('vitamin_b12')) references.push('b12')
    if (has('vitamin_d')) references.push('d')
    references.forEach(key => refs.add(key))
    const variant = has('hemoglobin', 'Low') ? 'lowHemoglobin' : 'standard'
    sections.push({ id, title, indexes: items.map(item => item.index), variant,
      meaning: variant === 'standard' ? meaning : rules[id][variant], discuss,
      lifestyle: tips.map(key => habits[key]), references })
  }
  return {
    ruleVersion: RULE_VERSION, within, sections, highPriority,
    warnings: Array.from(warnings, ([code, indexes]) => ({ code, indexes })),
    sources: Object.fromEntries([...refs].map(key => [key, sources[key]])),
  }
}

module.exports = { buildReportInsights }
