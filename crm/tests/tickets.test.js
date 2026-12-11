import { test } from 'node:test'
import assert from 'node:assert/strict'
import { giftCardState, lineTotal, normalizeGiftCode, ticketNumber, ticketSummary } from '../src/lib/tickets.js'

test('total de línea con unidades y descuento, como la base de datos', () => {
  assert.equal(lineTotal({ qty: 1, unit_price: 300 }), 300)
  assert.equal(lineTotal({ qty: 1, unit_price: 55, discount_pct: 10 }), 49.5)
  assert.equal(lineTotal({ qty: 2, unit_price: '35,00' }), 70)
  assert.equal(lineTotal({ qty: 3, unit_price: 9.99, discount_pct: 15 }), 25.47)
  assert.equal(lineTotal({ qty: 1, unit_price: 50, discount_pct: 150 }), 0)
})

test('resumen del ticket: labios + higiene + 2 cremas', () => {
  const lines = [
    { kind: 'medicina', qty: 1, unit_price: 300 },
    { kind: 'estetica', qty: 1, unit_price: 55, discount_pct: 10 },
    { kind: 'producto', qty: 2, unit_price: 35 },
  ]
  const r = ticketSummary(lines, [{ amount: 400 }])
  assert.equal(r.total, 419.5)
  assert.equal(r.discount, 5.5)
  assert.equal(r.paying, 400)
  assert.equal(r.pending, 19.5)
  assert.deepEqual(r.byArea, { medicina: 300, estetica: 49.5, producto: 70 })
})

test('código de tarjeta regalo escrito de cualquier manera', () => {
  assert.equal(normalizeGiftCode(' sg ab3d-9k2p '), 'SG-AB3D-9K2P')
  assert.equal(normalizeGiftCode('ab3d9k2p'), 'SG-AB3D-9K2P')
  assert.equal(normalizeGiftCode('SG-AB3D-9K2P'), 'SG-AB3D-9K2P')
  assert.equal(normalizeGiftCode(''), '')
  assert.equal(normalizeGiftCode('ev 7k3q 9p2d'), 'EV-7K3Q-9P2D')
  assert.equal(normalizeGiftCode('7k3q9p2d', 'EV'), 'EV-7K3Q-9P2D')
})

test('estado de la tarjeta regalo según el día', () => {
  assert.equal(giftCardState({ status: 'activa', expires_at: '2027-12-07' }, '2026-12-07'), 'activa')
  assert.equal(giftCardState({ status: 'activa', expires_at: '2026-12-06' }, '2026-12-07'), 'caducada')
  assert.equal(giftCardState({ status: 'activa', expires_at: '2026-12-07' }, '2026-12-07'), 'activa')
  assert.equal(giftCardState({ status: 'gastada', expires_at: null }, '2026-12-07'), 'gastada')
})

test('número de ticket', () => {
  assert.equal(ticketNumber(42), 'Nº 00042')
})
