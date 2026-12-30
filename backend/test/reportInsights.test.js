const test = require('node:test')
const assert = require('node:assert/strict')
const { interpretReportResult } = require('../src/ml/referenceRanges')
const { rules, sources } = require('../src/ml/insightRules')

const row = (name, value, unit, refMin, refMax, extra) =>
  ({ name, value, unit, refMin, refMax, referenceSource: 'laboratory_report', ...extra })
const analyze = (parameters, info, extra) => interpretReportResult({ parameters, ...extra }, info).insights
const glucose = row('Fasting glucose', 130, 'mg/dL', 70, 100)
const hb = row('Hemoglobin (Hb)', 12.5, 'gms/dl', 13, 14)
const ldl = row('LDL', 165, 'mg/dL', 0, 129)

test('in-range results ignore provider labels and an abnormal model estimate', () => {
  const data = analyze([{ ...glucose, value: 100, status: 'High' }], {}, {
    mlPrediction: { prediction: 'abnormal' }, insights: { sections: ['external'] },
  })
  assert.equal(data.within, 1)
  assert.deepEqual(data.sections, [])
  assert.deepEqual(data.warnings, [])
})

test('one high glucose yields one linked suggestion and survives JSON history storage', () => {
  const result = JSON.parse(JSON.stringify(interpretReportResult({ parameters: [glucose] })))
  const { ruleVersion, sections, sources } = result.insights
  assert.equal(ruleVersion, '1.0.0')
  assert.equal(sections.length, 1)
  assert.equal(sections[0].id, 'sugar')
  assert.equal(sections[0].lifestyle.length, 1)
  assert.equal(result.parameters[sections[0].indexes[0]].value, 130)
  assert.match(sources.meals, /^https:\/\/www\.cdc\.gov\//)
  assert.equal(analyze([{ ...glucose, value: 55 }]).sections[0].lifestyle.length, 0)
})

test('related abnormalities share one card and one tip per pattern', () => {
  const data = analyze([hb, row('RBC', 4.43, 'mil./cmm', 4.7, 6),
    row('Packed Cell Volume (HCT)', 38.6, '%', 42, 52), ldl, row('Triglycerides', 2.2, 'mmol/L', 0, 1.7)])
  assert.deepEqual(data.sections.map(group => group.indexes), [[0, 1, 2], [3, 4]])
  assert.deepEqual(data.sections.map(group => group.lifestyle.length), [1, 1])
  assert.match(data.sections[0].meaning.en, /oxygen/)
  assert.equal(analyze([row('HDL', 99, 'mg/dL', 40, 80)]).sections[0].lifestyle.length, 0)
})

test('contradictory duplicates and uncertain extractions cannot trigger suggestions', () => {
  const data = analyze([hb, row('HGB', 18, 'g/dL', 13, 14),
    { ...glucose, originalExtraction: { associationConflict: true } }, { ...ldl, isUncertain: true }])
  assert.equal(data.sections.length, 0)
  assert.deepEqual(data.warnings.find(w => w.code === 'conflict').indexes.sort(), [0, 1, 2])
})

test('opposing glycemic markers suppress meal guidance and request clarification', () => {
  const data = analyze([glucose, row('HbA1c', 3.9, '%', 4, 5.7)])
  assert.equal(data.sections[0].lifestyle.length, 0)
  assert.equal(data.warnings[0].code, 'mixedSugar')
})

test('ambiguous scales, missing values, incompatible units and missing ranges remain unconfirmed', () => {
  const data = analyze([row('Platelet count', 305000, '10^3/ul', 150000, 450000),
    { ...hb, value: null }, { ...glucose, unit: '' }, { ...ldl, unit: 'fL' },
    { name: 'TSH', unit: 'mIU/L', value: 100 }, { ...glucose, measurementUnverified: true }])
  assert.equal(data.within, 0)
  assert.equal(data.sections.length, 0)
  assert.deepEqual(data.warnings.map(w => w.code), ['scale', 'measurement', 'unit', 'uncertain', 'range'])
})

test('explicit fallback is disclosed and a sex-specific range is never assumed for other', () => {
  const missing = { name: 'Hb', value: 10, unit: 'g/dL' }
  const profile = { ageDays: 12000, biologicalSex: 'male' }
  assert.equal(analyze([missing], profile).warnings[0].code, 'fallback')
  assert.equal(analyze([missing], { ...profile, biologicalSex: 'other' }).sections.length, 0)
})

test('high priority, pregnancy and pediatric context suppress food tips', () => {
  for (const [info, extra] of [[{}, { urgencyLevel: 'high' }], [{ pregnancyStatus: 'pregnant' }], [{ ageDays: 400 }]]) {
    assert.equal(analyze([glucose], info, extra).sections[0].lifestyle.length, 0)
  }
})

test('liver, kidney, thyroid and vitamin findings provide bilingual guidance and sources', () => {
  const data = analyze([row('ALT', 70, 'U/L', 0, 45), row('Creatinine', 1.8, 'mg/dL', 0.5, 1.1),
    row('TSH', 6, 'mIU/L', 0.4, 4), row('Vitamin B12', 160, 'pg/mL', 200, 900),
    row('Vitamin D', 10, 'ng/mL', 20, 50)])
  assert.deepEqual(data.sections.map(s => s.id), ['liver', 'kidney', 'thyroid', 'vitamins'])
  assert.equal(data.sections.flatMap(s => s.lifestyle).filter(tip => tip.en.includes('exercise')).length, 1)
  for (const group of data.sections) {
    assert.ok(group.references.length && group.references.every(id => data.sources[id]))
    for (const copy of [group.title, group.meaning, group.discuss, ...group.lifestyle]) {
      assert.ok(copy.en && copy.hi)
    }
  }
  for (const lang of ['en', 'hi']) {
    const labels = require('../../frontend/src/locales/' + lang + '.json').insights.sources
    for (const key of Object.keys(sources)) assert.ok(labels[key], key)
  }
})

test('local rules produce repeatable suggestions independent of legacy model fields', () => {
  const profile = { ageDays: 12000, biologicalSex: 'male' }
  const expected = analyze([glucose, hb], profile)
  assert.equal(expected.sections.length, 2)
  assert.deepEqual(analyze([glucose, hb], profile, {
    mlPrediction: { prediction: 'normal' }, mlPredictionStatus: 'available',
  }), expected)
  assert.deepEqual(analyze([glucose, hb], profile), expected)
})
