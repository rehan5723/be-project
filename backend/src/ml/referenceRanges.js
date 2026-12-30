const { buildReportInsights } = require('./reportInsights')
const DAYS_PER_YEAR = 365.2425
const DAYS_PER_MONTH = DAYS_PER_YEAR / 12

const SOURCES = {
  cbc: {
    name: 'OHSU Laboratory Services CBC reference intervals',
    url: 'https://www.ohsu.edu/lab-services/cbc-only',
  },
  creatinine: {
    name: 'Labcorp Creatinine reference intervals',
    url: 'https://www.labcorp.com/tests/001370/creatinine',
  },
}

const DIETARY_GUIDANCE = {
  glucose: {
    id: 'glucose',
    text: 'For general education, the ADA Diabetes Plate Method suggests making half the plate non-starchy vegetables, one quarter protein, and one quarter carbohydrate-containing foods such as whole grains or beans. Individual needs differ; discuss results and diet changes with a clinician or registered dietitian.',
    source: 'American Diabetes Association: Diabetes Plate Method',
    sourceUrl: 'https://diabetes.org/sites/default/files/2025-07/Nutrition_DFH_Diabetes-Plate-Flyer.pdf',
  },
  lipids: {
    id: 'lipids',
    text: 'The American Heart Association recommends an overall pattern rich in vegetables, fruits, whole grains, and minimally processed foods, and choosing unsaturated fats in place of saturated fats. This is general information, not a personalized diet plan; discuss abnormal results with a clinician or registered dietitian.',
    source: 'American Heart Association: Dietary Guidance',
    sourceUrl: 'https://professional.heart.org/en/science-news/2026-dietary-guidance-to-improve-cardiovascular-health/top-things-to-know',
  },
}

const GLUCOSE_MARKERS = new Set([
  'blood_glucose',
  'blood_sugar',
  'blood_glucose_fasting',
  'blood_sugar_fasting',
  'fasting_blood_glucose',
  'fasting_blood_sugar',
  'fasting_glucose',
  'glucose_fasting',
  'glucose',
  'glucose_pp',
  'glucose_random',
  'fbs',
  'glycated_hemoglobin',
  'glycohemoglobin',
  'hba1c',
  'post_prandial_blood_sugar',
  'ppbs',
  'random_blood_sugar',
  'random_glucose',
  'rbs',
  'serum_glucose',
  'serum_glucose_fasting',
  'plasma_glucose',
  'plasma_glucose_fasting',
  'postprandial_blood_sugar',
])

const LIPID_MARKERS = new Set([
  'cholesterol',
  'cholesterol_total',
  'ldl',
  'ldl_cholesterol',
  'low_density_lipoprotein',
  'serum_cholesterol',
  'serum_triglycerides',
  'tg',
  'total_cholesterol',
  'triglyceride',
  'triglycerides',
])

const CBC_AGE_RANGES = [
  { maxDays: 30, label: '0–30 days' },
  { maxDays: DAYS_PER_MONTH * 6, label: '30 days–6 months' },
  { maxDays: DAYS_PER_YEAR * 2, label: '6 months–2 years' },
  { maxDays: DAYS_PER_YEAR * 6, label: '2–6 years' },
  { maxDays: DAYS_PER_YEAR * 12, label: '6–12 years' },
  { maxDays: DAYS_PER_YEAR * 18, label: '12–18 years' },
  { maxDays: Infinity, label: '18–150 years' },
]

const CBC_RANGES = {
  hemoglobin: [
    { male: [10, 18], female: [10, 18] },
    { male: [9.5, 14], female: [9.5, 14] },
    { male: [10.5, 13.5], female: [10.5, 13.5] },
    { male: [11.5, 13.5], female: [11.5, 13.5] },
    { male: [11.5, 15.5], female: [11.5, 15.5] },
    { male: [13, 16], female: [12, 16] },
    { male: [13.5, 17.5], female: [12, 16] },
  ],
  rbc: [
    { male: [3.1, 5.3], female: [3.1, 5.3] },
    { male: [2.7, 5.4], female: [2.7, 5.4] },
    { male: [3.7, 5.3], female: [3.7, 5.3] },
    { male: [3.9, 5.3], female: [3.9, 5.3] },
    { male: [4, 5.2], female: [4, 5.2] },
    { male: [4.5, 5.3], female: [4.1, 5.1] },
    { male: [4.5, 6], female: [4, 5.2] },
  ],
  wbc: [
    [5.5, 19.9], [7.4, 16.3], [6.3, 14.8], [5, 13.2],
    [4.8, 11.8], [4.9, 15.5], [3.5, 10.8],
  ],
  hematocrit: [
    { male: [31, 55], female: [31, 55] },
    { male: [28, 42], female: [28, 42] },
    { male: [33, 39], female: [33, 39] },
    { male: [34, 40], female: [34, 40] },
    { male: [35, 45], female: [35, 45] },
    { male: [37, 49], female: [36, 46] },
    { male: [41, 53], female: [36, 46] },
  ],
  platelets: [
    [250, 450], [250, 600], [250, 600], [200, 450],
    [200, 450], [150, 400], [150, 400],
  ],
}

const AGE_INDEPENDENT_CBC_RANGES = {
  mcv: {
    ages: [
      { maxDays: 3, label: '0–3 days', range: [95, 121] },
      { maxDays: 30, label: '3–30 days', range: [85, 126] },
      { maxDays: DAYS_PER_MONTH * 2, label: '30 days–2 months', range: [77, 115] },
      { maxDays: DAYS_PER_MONTH * 6, label: '2–6 months', range: [74, 108] },
      { maxDays: DAYS_PER_YEAR * 2, label: '6 months–2 years', range: [70, 86] },
      { maxDays: DAYS_PER_YEAR * 6, label: '2–6 years', range: [75, 87] },
      { maxDays: DAYS_PER_YEAR * 12, label: '6–12 years', range: [77, 95] },
      { maxDays: DAYS_PER_YEAR * 18, label: '12–18 years', range: [78, 100] },
      { maxDays: Infinity, label: '18 years and older', range: [80, 100] },
    ],
    unit: 'fL',
  },
  mch: {
    ages: [
      { maxDays: DAYS_PER_MONTH / 2, label: '0–2 weeks', range: [29, 39] },
      { maxDays: DAYS_PER_MONTH * 6, label: '2 weeks–6 months', range: [26, 35] },
      { maxDays: DAYS_PER_YEAR * 14, label: '6 months–14 years', range: [25, 30] },
      { maxDays: Infinity, label: '14 years and older', range: [27, 34] },
    ],
    unit: 'pg',
  },
  mchc: {
    ages: [
      { maxDays: DAYS_PER_MONTH / 2, label: '0–2 weeks', range: [28, 36] },
      { maxDays: DAYS_PER_MONTH * 6, label: '2 weeks–6 months', range: [29, 36] },
      { maxDays: DAYS_PER_YEAR * 6, label: '6 months–6 years', range: [30, 36] },
      { maxDays: Infinity, label: '6 years and older', range: [32, 36] },
    ],
    unit: 'g/dL',
  },
  rdw: {
    ages: [{ maxDays: Infinity, label: 'All ages', range: [11.6, 14.4] }],
    unit: '%',
  },
  neutrophils: {
    ages: [{ maxDays: Infinity, label: 'All ages', range: [40, 75] }],
    unit: '%',
  },
  lymphocytes: {
    ages: [{ maxDays: Infinity, label: 'All ages', range: [20, 40] }],
    unit: '%',
  },
  monocytes: {
    ages: [{ maxDays: Infinity, label: 'All ages', range: [2, 10] }],
    unit: '%',
  },
  eosinophils: {
    ages: [{ maxDays: Infinity, label: 'All ages', range: [1, 6] }],
    unit: '%',
  },
  basophils: {
    ages: [{ maxDays: Infinity, label: 'All ages', range: [0, 2] }],
    unit: '%',
  },
}

const CREATININE_RANGES = [
  { maxDays: DAYS_PER_MONTH * 2, label: 'Under 2 months', range: [0.44, 1.19] },
  { maxDays: DAYS_PER_MONTH * 12, label: '2–11 months', range: [0.17, 1.18] },
  { maxDays: DAYS_PER_YEAR * 3, label: '1–<3 years', range: [0.19, 0.42] },
  { maxDays: DAYS_PER_YEAR * 5, label: '3–<5 years', range: [0.26, 0.51] },
  { maxDays: DAYS_PER_YEAR * 7, label: '5–<7 years', range: [0.3, 0.59] },
  { maxDays: DAYS_PER_YEAR * 9, label: '7–<9 years', range: [0.37, 0.62] },
  { maxDays: DAYS_PER_YEAR * 11, label: '9–<11 years', range: [0.39, 0.7] },
  { maxDays: DAYS_PER_YEAR * 13, label: '11–<13 years', range: [0.42, 0.75] },
  { maxDays: DAYS_PER_YEAR * 15, label: '13–<15 years', range: [0.49, 0.9] },
  { maxDays: Infinity, label: '15 years and older', sexSpecific: { male: [0.76, 1.27], female: [0.57, 1] } },
]

// Positive multipliers to a common scale for each analyte. Never change a displayed value.
const counts = { 'k/ul': 1000, 'thousand/ul': 1000, '10^3/ul': 1000, '10^9/l': 1000,
  '/ul': 1, '/mm3': 1, 'cells/ul': 1, 'cells/mm3': 1 }
const protein = { 'g/dl': 10, 'g/l': 1 }
const UNIT_FACTORS = {
  hemoglobin: protein, mchc: protein, total_protein: protein, albumin: protein, globulin: protein,
  rbc: { 'm/ul': 1, 'million/ul': 1, '10^6/ul': 1, '10^12/l': 1 },
  wbc: counts, platelets: { ...counts, 'lakh/ul': 100000 },
  hematocrit: { '%': 1, 'l/l': 100 },
  creatinine: { 'mg/dl': 88.4, 'umol/l': 1 },
  glucose: { 'mg/dl': 1, 'mmol/l': 18 }, // ADA laboratory guidelines, doi:10.2337/dci23-0036
  tsh: { 'miu/l': 1000, 'uiu/ml': 1000, 'uiu/l': 1, 'miu/ml': 1000000, 'iu/l': 1000000 },
}

// Like-for-like comparisons only. Never reuse a molar conversion for another analyte.
const SAME_UNIT = {
  mcv: ['fl'], mpv: ['fl'], pdw: ['fl', '%'], mch: ['pg'], rdw: ['%'], rdw_sd: ['fl'], hba1c: ['%', 'mmol/mol'],
  neutrophils: ['%'], lymphocytes: ['%'], monocytes: ['%'], eosinophils: ['%'], basophils: ['%'],
  sodium: ['mmol/l', 'meq/l'], potassium: ['mmol/l', 'meq/l'], chloride: ['mmol/l', 'meq/l'],
  cholesterol: ['mg/dl', 'mmol/l'], triglycerides: ['mg/dl', 'mmol/l'],
  hdl: ['mg/dl', 'mmol/l'], ldl: ['mg/dl', 'mmol/l'], vldl: ['mg/dl', 'mmol/l'],
  urea: ['mg/dl', 'mmol/l'], calcium: ['mg/dl', 'mmol/l'],
  uric_acid: ['mg/dl', 'umol/l'], bilirubin: ['mg/dl', 'umol/l'],
  alt: ['u/l', 'iu/l'], ast: ['u/l', 'iu/l'], alkaline_phosphatase: ['u/l', 'iu/l'],
  esr: ['mm/h', 'mm/hr'], t3: ['ng/ml', 'ng/dl', 'nmol/l'], t4: ['ug/dl', 'nmol/l'],
  free_t3: ['pg/ml', 'pmol/l'], free_t4: ['ng/dl', 'pmol/l'],
  vitamin_d: ['ng/ml', 'nmol/l'], vitamin_b12: ['pg/ml', 'pmol/l'], crp: ['mg/l', 'mg/dl'],
}

function canonicalParameter(name) {
  const normalized = String(name || '').toLowerCase()
    .replace(/\b(?:[a-z]\.\s*)+[a-z]\.?(?![a-z])/g, match => match.replace(/[.\s]/g, ''))
    .replace(/[^a-z0-9]+/g, ' ').trim()
  const key = normalized.replace(/ /g, '_')
  if (/\b(?:ratio|urine|urinary|clearance)\b/.test(normalized)) return key
  if (/\b(?:hba1c|hb a1c|glycated ha?emoglobin|glycohemoglobin)\b/.test(normalized)) return 'hba1c'
  if (GLUCOSE_MARKERS.has(key) || /^(?:fasting |random |postprandial )?(?:blood |plasma |serum )?glucose$/.test(normalized)) return 'glucose'
  if (/\b(?:tsh|thyroid stimulating hormone|thyrotropin)\b/.test(normalized)) return 'tsh'
  if (/\b(?:mchc|mean (?:corpuscular|cell) ha?emoglobin concentration)\b/.test(normalized)) return 'mchc'
  if (/\b(?:mch|mean (?:corpuscular|cell) ha?emoglobin)\b/.test(normalized)) return 'mch'
  if (/\b(?:mpv|mean platelet vol(?:ume)?)\b/.test(normalized)) return 'mpv'
  if (/\b(?:pdw|platelet distribution width)\b/.test(normalized)) return 'pdw'
  if (/\brdw sd\b/.test(normalized)) return 'rdw_sd'
  const aliases = {
    total_cholesterol: 'cholesterol', serum_cholesterol: 'cholesterol', cholesterol_total: 'cholesterol',
    ldl_cholesterol: 'ldl', low_density_lipoprotein: 'ldl', hdl_cholesterol: 'hdl',
    high_density_lipoprotein: 'hdl', vldl_cholesterol: 'vldl', tg: 'triglycerides',
    serum_triglycerides: 'triglycerides', triglyceride: 'triglycerides', bun: 'urea',
    blood_urea: 'urea', blood_urea_nitrogen: 'urea', sgpt: 'alt', sgot: 'ast', alp: 'alkaline_phosphatase',
    na: 'sodium', k: 'potassium', cl: 'chloride', ft3: 'free_t3', ft4: 'free_t4',
    total_t3: 't3', total_t4: 't4', c_reactive_protein: 'crp', vit_d: 'vitamin_d', vit_b12: 'vitamin_b12',
    total_bilirubin: 'bilirubin', direct_bilirubin: 'bilirubin', indirect_bilirubin: 'bilirubin',
    total_leucocyte_count: 'wbc', total_leukocyte_count: 'wbc', leukocytes: 'wbc',
    leucocytes: 'wbc', leucocyte_count: 'wbc', leukocyte_count: 'wbc', white_cell_count: 'wbc',
    erythrocyte_count: 'rbc', red_cell_count: 'rbc', thrombocytes: 'platelets', polymorphs: 'neutrophils',
    neutrophil: 'neutrophils', lymphocyte: 'lymphocytes', monocyte: 'monocytes',
    eosinophil: 'eosinophils', basophil: 'basophils',
  }
  if (Object.hasOwn(aliases, key)) return aliases[key]
  if (/\b(?:hb|hgb|haemoglobin|hemoglobin)\b/.test(normalized)) return 'hemoglobin'
  if (/\b(?:rbc|red blood cell(?:s)?(?: count)?)\b/.test(normalized)) return 'rbc'
  if (/\b(?:wbc|tlc|white blood cell(?:s)?(?: count)?)\b/.test(normalized)) return 'wbc'
  if (/\b(?:platelet(?:s)?|plt)\b/.test(normalized)) return 'platelets'
  if (/\b(?:hematocrit|haematocrit|hct|pcv|packed cell volume)\b/.test(normalized)) return 'hematocrit'
  if (/\b(?:mcv|mean (?:corpuscular|cell) volume)\b/.test(normalized)) return 'mcv'
  if (/\b(?:rdw|red cell distribution width)\b/.test(normalized)) return 'rdw'
  if (/\bcreatinine\b/.test(normalized)) return 'creatinine'
  return key.replace(/^(serum|s)_/, '')
}

function normalizeUnit(unit) {
  if (typeof unit !== 'string' || /^(MIU|Mmol|Mg\/)/.test(unit.trim())) return ''
  return unit
    .toLowerCase()
    .replace(/[μµ]/g, 'u')
    .replace(/\s+/g, '')
    .replace(/\*\*/g, '^')
    .replace(/³/g, '3')
    .replace(/^[x×](?=10\^)/, '')
    .replace(/^gms?\.?\//, 'g/')
    .replace(/^mil(?:lion)?s?\.?\//, 'million/')
    .replace(/^la(?:c|kh)s?\.?\//, 'lakh/')
    .replace(/\/(?:cu\.?mm|cmm|mm\^?3)$/, '/ul')
}

function readLimit(value, operator, defaultOp) {
  if (value == null || value === '') return null
  if (!['number', 'string'].includes(typeof value)) return { invalid: true }
  const text = String(value).trim()
  const bound = defaultOp === '=' ? text : text.replace(/(\d)\.$/, '$1')
  const match = bound.match(/^(<=|>=|[=<>≤≥])?\s*(\+?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)$/i)
  if (!match || !Number.isFinite(Number(match[2]))) return { invalid: true }
  const op = operator || match[1] || defaultOp
  if (match[1] && operator && match[1] !== operator) return { invalid: true }
  return { op, value: Number(match[2]) }
}

function rangeResult(range, unit, source, population) {
  return {
    refMin: range[0],
    refMax: range[1],
    referenceUnit: unit,
    referenceSource: source.name,
    referenceSourceUrl: source.url,
    referencePopulation: population,
  }
}

function getFallbackRange(canonical, patientInfo) {
  if (patientInfo?.ageDays === null || patientInfo?.ageDays === undefined || patientInfo?.ageDays === '') return null
  const ageDays = Number(patientInfo?.ageDays)
  if (!Number.isFinite(ageDays) || ageDays < 0 || patientInfo?.pregnancyStatus === 'pregnant') return null

  const pregnancyStatus = patientInfo?.pregnancyStatus || 'unknown'
  const biologicalSex = patientInfo?.biologicalSex
  if (biologicalSex === 'female' && !['not_pregnant', 'not_applicable'].includes(pregnancyStatus)) return null

  const ageGroup = CBC_AGE_RANGES.find(({ maxDays }) => ageDays < maxDays)
  if (!ageGroup) return null

  let range
  let unit
  if (CBC_RANGES[canonical]) {
    const index = CBC_AGE_RANGES.indexOf(ageGroup)
    const entry = CBC_RANGES[canonical][index]
    if (Array.isArray(entry)) {
      range = entry
    } else {
      if (!['male', 'female'].includes(biologicalSex) && index >= 5) return null
      range = entry[biologicalSex] || entry.male
    }
    unit = canonical === 'hemoglobin' ? 'g/dL' : canonical === 'rbc' ? 'M/µL' : canonical === 'wbc' ? 'K/µL' : canonical === 'hematocrit' ? '%' : 'K/µL'
    const sexLabel = index >= 5 ? `, ${biologicalSex}` : ''
    return rangeResult(range, unit, SOURCES.cbc, `${ageGroup.label}${sexLabel}`)
  }

  const ageIndependent = AGE_INDEPENDENT_CBC_RANGES[canonical]
  if (ageIndependent) {
    const ageRange = ageIndependent.ages.find(({ maxDays }) => ageDays < maxDays)
    if (!ageRange) return null
    return rangeResult(ageRange.range, ageIndependent.unit, SOURCES.cbc, ageRange.label)
  }

  if (canonical === 'creatinine') {
    const ageRange = CREATININE_RANGES.find(({ maxDays }) => ageDays < maxDays)
    if (!ageRange) return null
    range = ageRange.range || ageRange.sexSpecific?.[biologicalSex]
    if (!range) return null
    return rangeResult(range, 'mg/dL', SOURCES.creatinine, ageRange.label)
  }

  return null
}

const INDETERMINATE = 'Unable to Interpret'

// Legacy rows and demographic fallback still require local comparison.
// Never convert different dimensions by inferring the analyte from the value.
const labUnits = new Set([...Object.values(SAME_UNIT).flat(), ...Object.values(UNIT_FACTORS).flatMap(Object.keys)])
function comparisonFactors(canonical, unit, range) {
  const measured = normalizeUnit(unit)
  const reference = normalizeUnit(range.referenceUnit)
  if (!measured || !reference) return null
  let factors = UNIT_FACTORS[canonical]
  const known = Object.hasOwn(UNIT_FACTORS, canonical) || Object.hasOwn(SAME_UNIT, canonical)
  if (!known && counts[measured] && counts[reference]) factors = counts
  const validSame = known ? SAME_UNIT[canonical]?.includes?.(measured)
    : labUnits.has(measured) || /^(?:[fpnumdk]?(?:g|l|mol|iu|u|eq)(?:\/[fpnumd]?l)?|mmhg|mm|cm|s|sec|min|h|ratio)$/.test(measured)
  if (measured === reference && validSame) return [1, 1]
  const from = factors?.[measured], to = factors?.[reference]
  return Number.isFinite(from) && Number.isFinite(to) ? [from, to] : null
}

function compare(measurement, range, [from, to]) {

  const { op, value } = measurement
  const below = ['<', '<=', '≤'].includes(op)
  const above = ['>', '>=', '≥'].includes(op)
  if (op !== '=' && !below && !above) return INDETERMINATE
  const { refMin, refMax, refMinOperator, refMaxOperator } = range
  const openMin = refMinOperator === '>'
  const openMax = refMaxOperator === '<'
  // Compare in the same units, allowing only floating-point noise at converted boundaries.
  function difference(bound) {
    if (from === to) return value - bound
    const left = value * from
    const right = bound * to
    const delta = left - right
    return Math.abs(delta) <= Number.EPSILON * Math.max(left, right) ? 0 : delta
  }
  const low = refMin == null ? null : difference(refMin)
  const high = refMax == null ? null : difference(refMax)
  if ([low, high].some(n => n !== null && !Number.isFinite(n))) return INDETERMINATE
  if (!above && low !== null && (low < 0 || (low === 0 && (openMin || op === '<')))) return 'Low'
  if (!below && high !== null && (high > 0 || (high === 0 && (openMax || op === '>')))) return 'High'
  if (below && (low !== null || high > 0 || (high === 0 && openMax && op !== '<'))) return INDETERMINATE
  if (above && (high !== null || low < 0 || (low === 0 && openMin && op !== '>'))) return INDETERMINATE
  return 'Normal'
}

function plateletScaleConflict(measurement, unit, range) {
  if (!measurement || !range || !(range.refMin > 0 && range.refMax > range.refMin)) return false
  const factors = UNIT_FACTORS.platelets
  if (factors[normalizeUnit(range.referenceUnit)] >= 1000 && range.refMin >= 1000) return true
  const value = measurement.value * factors[normalizeUnit(unit)] / factors[normalizeUnit(range.referenceUnit)]
  const within = n => n >= range.refMin && n <= range.refMax
  return !within(value) && [100, 1000, 100000].some(factor => within(value * factor) || within(value / factor))
}

function interpretParameter(parameter, patientInfo = {}, { requireReportedRange = false } = {}) {
  const canonical = canonicalParameter(parameter.name)
  const measurement = readLimit(parameter.value, parameter.valueOperator, '=')
  const lower = readLimit(parameter.refMin, parameter.refMinOperator, '≥')
  const upper = readLimit(parameter.refMax, parameter.refMaxOperator, '≤')
  // Flask flags missing limits independently of measurement quality. Only an
  // explicitly empty reference cell can use the existing demographic fallback.
  const original = parameter.originalExtraction
  const fields = Array.isArray(parameter.uncertainFields) ? parameter.uncertainFields : []
  const missingOnly = !lower && !upper && !parameter.referenceSource &&
    parameter.rawReference === '' && original?.rawReference === '' &&
    original.refMin == null && original.refMax == null && !original.associationConflict &&
    !original.measurementConflict && !original.conflictingFields?.length &&
    parameter.measurementUnverified === false && measurement?.op === '=' &&
    fields.length === 2 && fields.includes('refMin') && fields.includes('refMax')
  const uncertain = original?.associationConflict || original?.measurementConflict || original?.conflictingFields?.length ||
    parameter.measurementConflict || parameter.ambiguousDecimal ||
    parameter.associationConflict || parameter.malformedRange ||
    (!missingOnly && (parameter.isUncertain === true || parameter.status === 'unable_to_interpret' || fields.length > 0))
  let range = null
  if (parameter.referenceSource === 'laboratory_report') {
    const validMin = !lower || ['>', '>=', '≥'].includes(lower.op)
    const validMax = !upper || ['<', '<=', '≤'].includes(upper.op)
    const ordered = !lower || !upper || lower.value < upper.value ||
      (lower.value === upper.value && lower.op !== '>' && upper.op !== '<')
    if ((lower || upper) && validMin && validMax && ordered) {
      range = {
        refMin: lower?.value ?? null, refMax: upper?.value ?? null,
        refMinOperator: lower?.op ?? null, refMaxOperator: upper?.op ?? null,
        referenceUnit: parameter.referenceUnit ?? parameter.unit,
        referenceSource: 'Uploaded laboratory report',
        referenceSourceUrl: null,
      }
    }
  } else if (!requireReportedRange && !uncertain && !lower && !upper && !parameter.referenceSource) {
    range = getFallbackRange(canonical, patientInfo)
    if (!Number.isFinite(UNIT_FACTORS[canonical]?.[normalizeUnit(parameter.unit)]) &&
        !SAME_UNIT[canonical]?.includes?.(normalizeUnit(parameter.unit))) range = null
  }
  const unitScaleConflict = parameter.unitScaleConflict === true ||
    (canonical === 'platelets' && plateletScaleConflict(measurement, parameter.unit, range))
  // Only the dedicated Flask comparison contract supplies a final printed
  // status. Untagged labels, model predictions and advice never set it.
  const printed = parameter.comparisonMethod === 'printed_interval_v1' &&
    parameter.referenceSource === 'laboratory_report'
  const factors = range && !printed && comparisonFactors(canonical, parameter.unit, range)
  let status = INDETERMINATE
  if (!uncertain && !unitScaleConflict && range && measurement && !measurement.invalid &&
      normalizeUnit(parameter.unit) && normalizeUnit(range.referenceUnit)) {
    status = printed
      ? ({ low: 'Low', normal: 'Normal', high: 'High' }[parameter.status] || INDETERMINATE)
      : factors ? compare(measurement, range, factors) : INDETERMINATE
  }
  let reasonCode = null
  if (status === INDETERMINATE) {
    if (unitScaleConflict) reasonCode = 'PLATELET_SCALE_CONFLICT'
    else if (parameter.reasonCode) reasonCode = parameter.reasonCode
    else if (!measurement || measurement.invalid) reasonCode = 'INVALID_MEASUREMENT'
    else if (uncertain) reasonCode = 'UNCERTAIN_EXTRACTION'
    else if (!range) reasonCode = lower || upper ? 'INVALID_REFERENCE_RANGE' : 'MISSING_REFERENCE_RANGE'
    else if (!parameter.unit || !range.referenceUnit) reasonCode = 'MISSING_UNIT'
    else if (!factors) reasonCode = 'INCOMPATIBLE_OR_UNSUPPORTED_UNIT'
    else reasonCode = 'INDETERMINATE_COMPARATOR'
  }
  const explanation = {
    Low: 'The result is below the applicable reference interval; this comparison alone does not establish a cause.',
    Normal: 'The result is within the applicable reference interval; this does not rule out a health concern.',
    High: 'The result is above the applicable reference interval; this comparison alone does not establish a cause.',
    'Unable to Interpret': 'The measurement, units or reference limits do not support a definite comparison.',
  }[status]

  return {
    ...parameter,
    ...(unitScaleConflict ? {
      unitScaleConflict, isUncertain: true, measurementUnverified: true,
      uncertainFields: [...new Set([...fields, 'unit'])],
    } : {}),
    ...(missingOnly && status !== INDETERMINATE ? { isUncertain: false, uncertainFields: [] } : {}),
    status, reasonCode,
    valueOperator: measurement?.op ?? parameter.valueOperator,
    refMinOperator: range?.refMinOperator ?? parameter.refMinOperator,
    refMaxOperator: range?.refMaxOperator ?? parameter.refMaxOperator,
    refMin: range?.refMin ?? null,
    refMax: range?.refMax ?? null,
    referenceUnit: range?.referenceUnit ?? parameter.referenceUnit ?? parameter.unit ?? '',
    referenceSource: range?.referenceSource ?? null,
    referenceSourceUrl: range?.referenceSourceUrl ?? null,
    referencePopulation: range?.referencePopulation ?? null,
    explanation,
  }
}

function dietaryGuidanceFor(parameter, result) {
  const urgency = String(result.urgencyLevel || '').toLowerCase()
  if (urgency === 'high' || urgency === 'critical') return []
  if (parameter.status !== 'High' || !parameter.referenceSource) return []

  const canonical = canonicalParameter(parameter.name)
  const normalized = String(parameter.name || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
  if (GLUCOSE_MARKERS.has(canonical) || /\b(hba1c|glycated hemoglobin|glycohemoglobin)\b/.test(normalized)) {
    return [DIETARY_GUIDANCE.glucose]
  }
  if (
    LIPID_MARKERS.has(canonical) ||
    (
      !/\b(hdl|ratio)\b/.test(normalized) &&
      /\b(ldl|low density lipoprotein|triglycerides?|total cholesterol|serum cholesterol)\b/.test(normalized)
    )
  ) {
    return [DIETARY_GUIDANCE.lipids]
  }
  return []
}

function interpretReportResult(result, patientInfo = {}, options = {}) {
  const parameters = (Array.isArray(result.parameters) ? result.parameters : [])
    .map((parameter) => {
      const interpreted = interpretParameter(parameter, patientInfo, options)
      return {
        ...interpreted,
        dietaryGuidance: dietaryGuidanceFor(interpreted, result),
      }
    })
  const counts = parameters.reduce((summary, parameter) => {
    if (parameter.status === 'Low') summary.low += 1
    else if (parameter.status === 'Normal') summary.normal += 1
    else if (parameter.status === 'High') summary.high += 1
    else summary.unableToInterpret += 1
    return summary
  }, { total: parameters.length, low: 0, normal: 0, high: 0, unableToInterpret: 0 })

  // Classify only extracted rows. A missing test never counts as in range.
  const compared = counts.total - counts.unableToInterpret
  const flagged = counts.low + counts.high > 0
  const status = flagged ? 'out_of_range' : !compared ? 'unassessed'
    : counts.unableToInterpret ? 'incomplete' : 'within_ranges'
  const urgent = ['high', 'critical'].includes(result.urgencyLevel)
  const urgencyLevel = urgent ? result.urgencyLevel : 'unknown'
  const usedFallback = parameters.some(p => p.referenceSourceUrl && p.status !== INDETERMINATE)
  const simple = [
    counts.high && (counts.high + ' above range'),
    counts.low && (counts.low + ' below range'),
    counts.normal && (counts.normal + ' within range'),
    counts.unableToInterpret && (counts.unableToInterpret + ' unable to interpret'),
  ].filter(Boolean).join(', ') || 'No comparable results'
  // Ignore legacy prediction fields on fresh uploads from older extraction services.
  // Stored records are read unchanged by the history endpoints.
  const { mlPrediction, mlPredictionStatus, mlPredictionReason, ...extracted } = result
  return {
    ...extracted,
    rangeAssessment: { status, compared, total: counts.total, usedFallback },
    explanation: { simple: simple + '.' + (usedFallback ? ' Comparisons include profile-based reference ranges.' : '') },
    urgencyLevel,
    nextStep: urgent ? result.nextStep || 'Follow the urgent instructions from your laboratory.'
      : 'Urgency was not assessed. Follow any urgent instructions on the original report and review the results with a qualified healthcare professional.',
    parameters,
    insights: buildReportInsights(parameters, canonicalParameter, patientInfo, urgencyLevel),
    summary: counts,
  }
}

module.exports = { interpretParameter, interpretReportResult }
