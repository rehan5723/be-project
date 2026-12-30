const test = require('node:test')
const assert = require('node:assert/strict')
const { interpretReportResult } = require('../src/ml/referenceRanges')

const printed = {
  name: 'Hemoglobin', unit: 'g/dL', refMin: 12, refMax: 17,
  referenceSource: 'laboratory_report',
}
const missing = {
  name: 'Hemoglobin', unit: 'g/dL', value: 12.2, rawReference: '',
  originalExtraction: { rawReference: '' }, measurementUnverified: false,
  uncertainFields: ['refMin', 'refMax'], status: 'unable_to_interpret',
}
const estimate = {
  mlPrediction: { prediction: 'normal', abnormalProbability: .01 },
  mlPredictionStatus: 'available', urgencyLevel: 'low',
  nextStep: 'Looks normal', explanation: { simple: 'Looks normal' },
}

test('profile comparison ignores legacy prediction fields and stale text', () => {
  const result = interpretReportResult({ ...estimate, parameters: [missing] },
    { ageDays: 11000, biologicalSex: 'male' })
  assert.equal(result.summary.low, 1)
  assert.equal(result.rangeAssessment.usedFallback, true)
  assert.equal('mlPrediction' in result, false)
  assert.equal('mlPredictionStatus' in result, false)
  assert.equal(result.urgencyLevel, 'unknown')
  assert.doesNotMatch(result.nextStep + result.explanation.simple, /Looks normal/)
})

test('partial panels classify even slight excursions without filling missing tests', () => {
  for (const value of [11.999, 12, 17, 17.001]) {
    const result = interpretReportResult({ parameters: [{ ...printed, value }] })
    assert.equal(result.rangeAssessment.status, value < 12 || value > 17 ? 'out_of_range' : 'within_ranges')
    assert.equal(result.rangeAssessment.compared, 1)
    assert.equal(result.urgencyLevel, 'unknown')
  }
})

test('unresolved results cannot produce a clean overall assessment', () => {
  for (const parameters of [[missing], [missing, { ...printed, value: 14 }]]) {
    const result = interpretReportResult({ ...estimate, parameters })
    assert.equal(result.rangeAssessment.status, parameters.length === 1 ? 'unassessed' : 'incomplete')
    assert.equal('mlPrediction' in result, false)
    assert.equal('mlPredictionStatus' in result, false)
  }
})

test('legacy predictions never affect new comparisons and urgent instructions survive', () => {
  const parameters = [{ ...printed, value: 14 }]
  const result = interpretReportResult({ parameters, mlPrediction: { prediction: 'abnormal' } })
  assert.deepEqual(result, interpretReportResult({ parameters }))
  assert.deepEqual(result, interpretReportResult({ ...estimate, parameters }))
  const urgent = interpretReportResult({ ...estimate, parameters, urgencyLevel: 'critical', nextStep: 'Urgent review' })
  assert.equal(urgent.urgencyLevel, 'critical')
  assert.equal(urgent.nextStep, 'Urgent review')
  assert.equal('mlPrediction' in urgent, false)
})
