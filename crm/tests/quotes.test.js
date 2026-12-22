import { test } from 'node:test'
import assert from 'node:assert/strict'
const { splitInstallments } = await import('../src/lib/quoteRules.js')

test('reparte en plazos mensuales y cuadra los céntimos', () => {
  const p = splitInstallments(1000, 3, '2027-01-31')
  assert.deepEqual(p.map((x) => x.amount), [333.33, 333.33, 333.34])
  assert.deepEqual(p.map((x) => x.due), ['2027-01-31', '2027-02-28', '2027-03-31'])
  assert.equal(splitInstallments(99.99, 1, '2027-05-10')[0].amount, 99.99)
})
