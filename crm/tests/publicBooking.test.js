// Reserva online desde la web, con base de datos y WhatsApp simulados
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

process.env.SUPABASE_URL = 'https://db.test'
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service'
process.env.WHATSAPP_TOKEN = 'wa'

const CENTER = {
  id: 'cv', slug: 'vela', name: 'Sant Celoni', brand: { name: 'Clíniques Vela-Segalà' }, website: 'https://www.esteticavela.com',
  timezone: 'Europe/Madrid', opening_hours: { 1: [['09:00', '14:00']], 2: [['09:00', '14:00']], 3: [['09:00', '14:00']], 4: [['09:00', '14:00']], 5: [['09:00', '14:00']] },
  booking_enabled: true, booking_rules: { min_notice_minutes: 0, max_days_ahead: 3650, slot_step_minutes: 30 }, wa_phone_id: '456',
}
const SERVICE = { id: '11111111-1111-1111-1111-111111111111', name: 'Higiene facial', duration_min: 60, price: 55, machine_id: null }
let db, calls

beforeEach(() => {
  calls = []
  db = { center: { ...CENTER }, appointments: [], clients: [] }
  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url), method = opts.method || 'GET'
    const body = opts.body ? JSON.parse(opts.body) : null
    calls.push({ u, method, body })
    const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s })
    if (u.startsWith('https://graph.facebook.com')) return json({ messages: [{ id: 'wamid.1' }] })
    if (u.includes('/rest/v1/centers')) return json(u.includes('slug=eq.vela') ? [db.center] : [])
    if (u.includes('/rest/v1/rooms')) return json([{ id: 'r1' }])
    if (u.includes('/rest/v1/services')) return json(u.includes(SERVICE.id) ? [SERVICE] : [])
    if (u.includes('/rest/v1/time_blocks')) return json([])
    if (u.includes('/rest/v1/clients') && method === 'GET') return json(db.clients)
    if (u.includes('/rest/v1/clients') && method === 'POST') { const c = { id: 'k1', ...body }; db.clients.push(c); return json([c], 201) }
    if (u.includes('/rest/v1/appointments') && method === 'POST') {
      const a = { id: 'a1', ...body }; db.appointments.push(a); return json([a], 201)
    }
    if (u.includes('/rest/v1/appointments') && u.includes('select=*,client')) {
      const a = db.appointments[0]
      return json([{ ...a, client: { ...db.clients[0], whatsapp_opt_in: true }, service: SERVICE, center: db.center }])
    }
    if (u.includes('/rest/v1/appointments') && method === 'GET') {
      if (u.includes('source=eq.web')) return json([])
      return json(db.appointments.map((a) => ({ starts_at: a.starts_at, ends_at: a.ends_at, room_id: a.room_id, machine_id: null })))
    }
    if (u.includes('/rest/v1/appointments') && method === 'PATCH') return json([{}])
    if (u.includes('/rest/v1/messages')) return json([{ id: 'm' }], 201)
    return json({ message: 'ruta no simulada ' + u }, 500)
  }
})

function res() {
  const r = { statusCode: 200, headers: {}, body: null }
  r.status = (c) => { r.statusCode = c; return r }
  r.json = (b) => { r.body = b; return r }
  r.end = () => r
  r.setHeader = (k, v) => { r.headers[k.toLowerCase()] = v }
  return r
}
const req = (body, origin = 'https://www.esteticavela.com') => ({ method: 'POST', headers: { origin }, query: {}, body })
const START = '2030-01-14T09:00:00.000Z' // lunes 10:00 en Madrid
const good = { clinic: 'vela', service_id: SERVICE.id, starts_at: START, full_name: 'Laura Pérez', phone: '600 111 222', privacy: true }

const { default: book } = await import('../api/public/book.js')
const { default: slots } = await import('../api/public/slots.js')

test('reserva correcta: crea la clienta en su clínica, la cita «web» y manda el WhatsApp por su número', async () => {
  const r = res()
  await book(req(good), r)
  assert.equal(r.statusCode, 201)
  assert.equal(r.headers['access-control-allow-origin'], 'https://www.esteticavela.com')
  assert.equal(db.clients[0].center_id, 'cv')
  assert.equal(db.clients[0].phone, '+34600111222')
  assert.equal(db.appointments[0].source, 'web')
  assert.equal(db.appointments[0].room_id, 'r1')
  assert.ok(calls.some((c) => c.u === 'https://graph.facebook.com/v21.0/456/messages'))
  assert.equal(r.body.whatsapp, true)
})

test('la hora ya ocupada no se puede reservar', async () => {
  db.appointments.push({ starts_at: START, ends_at: '2030-01-14T10:00:00.000Z', room_id: 'r1' })
  const r = res()
  await book(req(good), r)
  assert.equal(r.statusCode, 409)
})

test('desde otra web: rechazado', async () => {
  const r = res()
  await book(req(good, 'https://www.otra-web.com'), r)
  assert.equal(r.statusCode, 403)
  assert.equal(db.appointments.length, 0)
})

test('un robot que rellena el campo oculto no reserva nada', async () => {
  const r = res()
  await book(req({ ...good, website: 'http://spam' }), r)
  assert.equal(r.statusCode, 200)
  assert.equal(db.appointments.length, 0)
})

test('sin aceptar la privacidad no se reserva', async () => {
  const r = res()
  await book(req({ ...good, privacy: false }), r)
  assert.equal(r.statusCode, 400)
})

test('clínica sin reserva online', async () => {
  db.center.booking_enabled = false
  const r = res()
  await book(req(good), r)
  assert.equal(r.statusCode, 404)
})

test('huecos del día: la hora ocupada no aparece', async () => {
  db.appointments.push({ starts_at: START, ends_at: '2030-01-14T10:00:00.000Z', room_id: 'r1' })
  const r = res()
  await slots({ method: 'GET', headers: { origin: 'https://esteticavela.com' }, query: { clinic: 'vela', service: SERVICE.id, date: '2030-01-14' } }, r)
  assert.equal(r.statusCode, 200)
  assert.ok(!r.body.slots.includes(START))
  assert.ok(r.body.slots.includes('2030-01-14T10:00:00.000Z'))
  assert.equal(r.headers['access-control-allow-origin'], 'https://esteticavela.com')
})
