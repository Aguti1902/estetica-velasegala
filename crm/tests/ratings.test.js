import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeFakeRest } from './helpers/fakeRest.js'
import { handleRating, parseRating } from '../api/_lib/ratings.js'

test('entiende la nota como la escriben', () => {
  for (const [t, n] of [['5', 5], ['4/5', 4], ['un 4', 4], ['⭐⭐⭐⭐⭐', 5], ['cinco estrellas', 5], ['3 de 5', 3], ['2!', 2]]) assert.equal(parseRating(t), n, t)
  for (const t of ['6', 'hola', 'el 5 de enero', 'quiero cita a las 5', '']) assert.equal(parseRating(t), null, t)
})

function setup(rating) {
  const NOW = new Date('2026-12-15T12:00:00Z')
  const tables = {
    messages: [{ id: 'm1', center_id: 'c', client_id: 'k', kind: 'followup', direction: 'out', appointment_id: 'a1', created_at: '2026-12-14T10:00:00Z' }],
    visit_ratings: [], wa_conversations: [{ id: 'w', center_id: 'c', phone: '+34600', needs_human: false }],
  }
  const db = makeFakeRest(tables)
  const sent = []
  const send = async (m) => { sent.push(m); return 'wamid' }
  const center = { id: 'c', name: 'Viladecans', brand: { name: 'Clíniques Segalà' }, review_url: 'https://g.page/r/xyz/review', wa_phone_id: '1' }
  const p = handleRating({ center, phone: '+34600', client: { id: 'k', full_name: 'Laura Pérez' }, text: rating, now: NOW, db, send })
  return { p, tables, sent }
}

test('a quien pone 5 se le pide reseña en Google', async () => {
  const { p, tables, sent } = setup('5')
  assert.equal(await p, true)
  assert.equal(tables.visit_ratings[0].rating, 5)
  assert.match(sent[0].text, /g\.page/)
  assert.equal(tables.wa_conversations[0].needs_human, false)
})

test('a quien pone 2 no se le pide reseña y pasa a recepción', async () => {
  const { p, tables, sent } = setup('2')
  assert.equal(await p, true)
  assert.doesNotMatch(sent[0].text, /g\.page/)
  assert.equal(tables.wa_conversations[0].needs_human, true)
  assert.match(tables.wa_conversations[0].handoff_reason, /2 de 5/)
})

test('un número suelto sin seguimiento previo no es una valoración', async () => {
  const { tables, p } = setup('5')
  await p
  const again = await handleRating({ center: { id: 'c' }, phone: '+34600', client: { id: 'k', full_name: 'L' }, text: '4', now: new Date('2026-12-15T13:00:00Z'), db: makeFakeRest(tables), send: async () => 'x' })
  assert.equal(again, false) // ya valoró después de ese seguimiento
})
