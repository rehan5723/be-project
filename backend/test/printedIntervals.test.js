const test = require('node:test')
const assert = require('node:assert/strict')
const { interpretParameter, interpretReportResult } = require('../src/ml/referenceRanges')

const base = { name: 'Novel marker', value: 3, unit: 'ng/mL', refMin: 1, refMax: 3,
  referenceSource: 'laboratory_report' }
const printed = { ...base, comparisonMethod: 'printed_interval_v1', status: 'normal' }

test('printed statuses reach the summary and personalized insights', () => {
  const result = interpretReportResult({ parameters: [printed,
    { ...printed, name: 'MCV', value: 80, unit: 'fL', refMin: 81, refMax: 101, status: 'low' },
    { ...printed, name: 'Absolute Neutrophils', value: 2500, unit: '/cumm', refMin: 2000, refMax: 7000 },
  ] })
  assert.deepEqual(result.parameters.map(p => p.status), ['Normal', 'Low', 'Normal'])
  assert.equal(result.insights.within, 2)
  assert.deepEqual(result.insights.sections[0].indexes, [1])
})

test('legacy rows use printed units and ignore untrusted status labels', () => {
  assert.equal(interpretParameter({ ...base, status: 'High' }).status, 'Normal')
  assert.equal(interpretParameter({ ...base, unit: '/cumm', referenceUnit: '/µL' }).status, 'Normal')
})

test('uncertainty survives the API with a reason', () => {
  for (const row of [{ ...base, referenceUnit: 'fL' }, { ...printed, isUncertain: true },
    { ...printed, originalExtraction: { associationConflict: true } }]) {
    const result = interpretParameter(row)
    assert.equal(result.status, 'Unable to Interpret')
    assert.ok(result.reasonCode)
  }
})
