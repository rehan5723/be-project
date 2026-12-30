const test = require('node:test')
const assert = require('node:assert/strict')
const { interpretParameter } = require('../src/ml/referenceRanges')

test('CBC printed intervals retain original units and flag inconsistent platelet scales', () => {
  for (const [name, value, unit, refMin, refMax, expected, referenceUnit = unit] of [
    ['Hb', 12.5, 'gms/dl', '13.', '14.0', 'Low'],
    ['R.B.C.', 4.43, 'mil./cmm', 4.7, 6, 'Low'],
    ['M.C.H.', 28.22, 'pg', 27, 34, 'Normal'],
    ['Mean corpuscular haemoglobin concentration', 32.38, 'gm/dl', 32, 36, 'Normal'],
    ['W.B.C.', 6600, '/uL', 4000, 10000, 'Normal'],
    ['Total leukocyte count', 6600, 'cells/mm³', 4, 10, 'Normal', 'K/uL'],
    ['Mean platelet volume', 9.1, 'fL', 6.5, 12, 'Normal'],
    ['Platelet distribution width', 11.5, 'fL', 9, 17, 'Normal'],
    ['PDW', 18, 'fL', 9, 17, 'High'],
    ['RDW-SD', 44, 'fL', 39, 46, 'Normal'],
    ['Platelets', 250000, 'K/uL', 150, 450, 'Unable to Interpret'],
    ['PLT', 2.5, '/uL', 150000, 450000, 'Unable to Interpret'],
    ['PLT', 250000, '/uL', 150, 450, 'Normal', 'K/uL'],
    ['PLT', 2.5, 'lakhs/cmm', 150000, 450000, 'Normal', '/uL'],
    ['PLT', 250, 'lakhs/cmm', 1.5, 4.5, 'Unable to Interpret'],
  ]) {
    const row = interpretParameter({ name, value, unit, refMin, refMax, referenceUnit, referenceSource: 'laboratory_report' })
    assert.equal(row.status, expected, name)
    assert.equal(row.unit, unit)
    assert.equal(row.value, value)
    if (expected === 'Unable to Interpret') assert.ok(row.unitScaleConflict && row.measurementUnverified)
  }
})
