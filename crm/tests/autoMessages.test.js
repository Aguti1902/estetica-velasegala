// Mensajes automáticos de WhatsApp con base de datos y WhatsApp simulados
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeFakeRest } from './helpers/fakeRest.js'
import { dueKinds, localClock, runAutoMessages } from '../api/_lib/autoMessages.js'

const CV = 'cv'
const center = { id: CV, name: 'Viladecans', brand: { name: 'Clíniques Segalà' }, timezone: 'Europe/Madrid', wa_phone_id: '123', wa_auto: { reactivation: true } }
// Martes 15 de diciembre de 2026, 10:30 en Madrid
const NOW = new Date('2026-12-15T09:30:00Z')

function setup() {
  const tables = {
    appointments: [
      { id: 'a1', center_id: CV, client_id: 'k1', service_id: 's1', status: 'confirmed', starts_at: '2026-12-16T10:00:00Z', ends_at: '2026-12-16T11:00:00Z' },
      { id: 'a2', center_id: CV, client_id: 'k2', service_id: 's1', status: 'confirmed', starts_at: '2026-12-16T12:00:00Z', ends_at: '2026-12-16T13:00:00Z' },
      { id: 'a3', center_id: CV, client_id: 'k1', service_id: 's1', status: 'completed', starts_at: '2026-12-15T07:00:00Z', ends_at: '2026-12-15T08:00:00Z' },
    ],
    clients: [
      { id: 'k1', center_id: CV, full_name: 'Laura Pérez', phone: '+34600111222', whatsapp_opt_in: true, marketing_opt_in: true, archived: false, birth_date: '1990-12-15', last_visit_at: '2026-12-15T08:00:00Z' },
      { id: 'k2', center_id: CV, full_name: 'Marta Soler', phone: '+34600333444', whatsapp_opt_in: false, marketing_opt_in: false, archived: false, birth_date: '1985-12-15' },
      { id: 'k3', center_id: CV, full_name: 'Núria Vidal', phone: '+34600555666', whatsapp_opt_in: true, marketing_opt_in: true, archived: false, birth_date: '1980-01-01', last_visit_at: '2026-06-01T10:00:00Z' },
    ],
    services: [{ id: 's1', name: 'Depilación láser', pre_instructions: 'Rasura la zona 24 h antes.', post_instructions: 'Nada de sol 48 h.' }],
    messages: [],
  }
  const db = makeFakeRest(tables, { embeds: {
    appointments: { client: (r, d) => d.clients.find((c) => c.id === r.client_id), service: (r, d) => d.services.find((s) => s.id === r.service_id) },
  } })
  const sent = []
  const send = async (m) => { sent.push(m); return `wamid.${sent.length}` }
  return { tables, db, sent, send }
}

test('cada tipo sale a su hora', () => {
  const clock = localClock(NOW, 'Europe/Madrid')
  assert.deepEqual(clock, { hour: 10, weekday: 2, dateKey: '2026-12-15' })
  assert.deepEqual(dueKinds(clock, { pre: true, post: true, followup: true, birthday: true, reactivation: false }).sort(), ['birthday', 'post', 'pre'])
  assert.deepEqual(dueKinds({ hour: 11, weekday: 2 }, { followup: true, reactivation: true }).sort(), ['followup', 'reactivation'])
  assert.deepEqual(dueKinds({ hour: 11, weekday: 3 }, { followup: true, reactivation: true }), ['followup'])
})

test('a las 10: indicaciones de mañana, cuidados de hoy y cumpleaños, solo a quien lo ha aceptado', async () => {
  const { tables, db, sent, send } = setup()
  const r = await runAutoMessages(center, { now: NOW, db, send })
  assert.deepEqual(r.pre, { sent: 1, failed: 0 })        // Marta no acepta WhatsApp
  assert.deepEqual(r.post, { sent: 1, failed: 0 })       // terminó a las 9:00
  assert.deepEqual(r.birthday, { sent: 1, failed: 0 })   // Marta tampoco
  assert.equal(sent.length, 3)
  assert.ok(sent.every((m) => m.phone === '+34600111222' && m.phoneId === '123'))
  assert.equal(tables.messages.length, 3)
  assert.deepEqual(tables.messages.map((m) => m.kind).sort(), ['birthday', 'post', 'pre'])
})

test('no repite: la segunda pasada no envía nada', async () => {
  const { db, sent, send } = setup()
  await runAutoMessages(center, { now: NOW, db, send })
  await runAutoMessages(center, { now: new Date(NOW.getTime() + 5 * 60000), db, send })
  assert.equal(sent.length, 3)
})

test('reactivación los martes a las 11, a quien no tiene cita y acepta promociones', async () => {
  const { db, sent, send } = setup()
  const r = await runAutoMessages(center, { now: new Date('2026-12-15T10:10:00Z'), db, send, crm: { inactive_days: 90 } })
  assert.deepEqual(r.reactivation, { sent: 1, failed: 0 })
  assert.equal(sent.find((m) => m.template === 'te_echamos_de_menos').phone, '+34600555666')
})

test('si WhatsApp falla, queda anotado como error', async () => {
  const { tables, db } = setup()
  await runAutoMessages(center, { now: NOW, db, send: async () => { throw new Error('Plantilla no aprobada') } })
  assert.ok(tables.messages.length > 0)
  assert.ok(tables.messages.every((m) => m.status === 'failed' && m.error === 'Plantilla no aprobada'))
})
