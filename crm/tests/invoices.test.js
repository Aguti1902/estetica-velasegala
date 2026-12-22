// Facturación: NIF y qué factura vale de un ticket
import { test } from 'node:test'
import assert from 'node:assert/strict'

const { validTaxId, cleanTaxId, liveInvoice, aeatQrUrl } = await import('../src/lib/invoiceRules.js')

test('valida NIF, NIE y CIF con su letra de control', () => {
  for (const ok of ['12345678Z', '12345678-z', 'X1234567L', 'B65543217', 'b66123456']) assert.equal(validTaxId(ok), true, ok)
  for (const bad of ['12345678A', 'B00000001', '123', '', null]) assert.equal(validTaxId(bad), false, String(bad))
  assert.equal(cleanTaxId(' 12.345.678-z '), '12345678Z')
})

test('la factura que vale es la última sin sustituir ni rectificar', () => {
  const T = { id: 't', kind: 'simplificada' }
  const F = { id: 'f', kind: 'completa', substitutes_id: 't' }
  const R = { id: 'r', kind: 'rectificativa', rectifies_id: 'f' }
  assert.equal(liveInvoice([T])?.id, 't')
  assert.equal(liveInvoice([T, F])?.id, 'f')
  assert.equal(liveInvoice([T, F, R]), null)
  assert.equal(liveInvoice([]), null)
})

test('el QR de Hacienda lleva NIF, número, fecha e importe', () => {
  const url = aeatQrUrl({ issuer: { nif: 'B65543217' }, code: 'T2027-000001', issued_at: '2027-01-15T10:00:00Z', total: 121 })
  assert.match(url, /nif=B65543217&numserie=T2027-000001&fecha=15-01-2027&importe=121\.00$/)
})
