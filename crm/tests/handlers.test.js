// Pruebas de las funciones de servidor con una base de datos y un WhatsApp simulados
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { Readable } from 'node:stream'

process.env.SUPABASE_URL = 'https://db.test'
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service'
process.env.WHATSAPP_TOKEN = 'wa'
process.env.WHATSAPP_PHONE_NUMBER_ID = '123'
process.env.WHATSAPP_APP_SECRET = 'secreto'
process.env.CRON_SECRET = 'cron'

const APPT = '6213ddfc-b053-4088-b5a7-da4a3da62be4'
let calls
let appointment

function fullAppt() {
  return {
    ...appointment,
    client: { id: 'c1', full_name: 'Laura Pérez', phone: '+34600111222', whatsapp_opt_in: true },
    service: { name: 'Láser' },
    center: { id: 'cv', name: 'Viladecans', timezone: 'Europe/Madrid', wa_phone_id: '123', brand: { name: 'Clíniques Segalà' } },
  }
}

beforeEach(() => {
  calls = []
  appointment = { id: APPT, center_id: 'cv', client_id: 'c1', status: 'confirmed', starts_at: new Date(Date.now() + 20 * 3600e3).toISOString(), created_at: new Date(Date.now() - 72 * 3600e3).toISOString(), notes: null, reminder_sent_at: null }
  globalThis.fetch = async (url, opts = {}) => {
    const method = opts.method || 'GET'
    const body = opts.body ? JSON.parse(opts.body) : null
    calls.push({ url: String(url), method, body })
    const json = (data, status = 200) => new Response(JSON.stringify(data), { status })
    const u = String(url)
    if (u.startsWith('https://graph.facebook.com')) return json({ messages: [{ id: `wamid.${calls.length}` }] })
    if (u.includes('/rest/v1/centers')) {
      const all = [{ id: 'cv', wa_phone_id: '123' }, { id: 'cs', wa_phone_id: '456' }]
      const m = u.match(/wa_phone_id=eq\.([^&]+)/)
      return json(m ? all.filter((c) => c.wa_phone_id === decodeURIComponent(m[1])) : all)
    }
    if (u.includes('/rest/v1/messages') && method === 'GET') return json([])
    if (u.includes('/rest/v1/messages')) return json([{ id: 'm' }], 201)
    if (u.includes('/rest/v1/clients')) return json([{ id: 'c1', full_name: 'Laura Pérez' }])
    if (u.includes('/rest/v1/appointments') && method === 'GET' && u.includes('select=*,client')) return json([fullAppt()])
    if (u.includes('/rest/v1/appointments') && method === 'GET') return json([{ ...appointment }])
    if (u.includes('/rest/v1/appointments') && method === 'PATCH') {
      if (u.includes('reminder_sent_at=is.null') && appointment.reminder_sent_at) return json([])
      Object.assign(appointment, body)
      return json([appointment])
    }
    return json({ message: 'ruta no simulada ' + u }, 500)
  }
})

function mockRes() {
  const res = { statusCode: 200, body: null }
  res.status = (c) => { res.statusCode = c; return res }
  res.json = (b) => { res.body = b; return res }
  res.send = (b) => { res.body = b; return res }
  res.end = () => res
  return res
}

function webhookReq(payload, secret = 'secreto') {
  const raw = Buffer.from(JSON.stringify(payload))
  const req = Readable.from([raw])
  req.method = 'POST'
  req.query = {}
  req.headers = { 'x-hub-signature-256': 'sha256=' + crypto.createHmac('sha256', secret).update(raw).digest('hex') }
  return req
}

const buttonMsg = (payload, from = '34600111222', number = '123') => ({
  entry: [{ changes: [{ value: { metadata: { phone_number_id: number }, messages: [{ id: 'wamid.in1', from, type: 'button', button: { payload, text: 'Confirmo' } }] } }] }],
})

const { default: webhook } = await import('../api/whatsapp/webhook.js')
const { default: cron } = await import('../api/cron/reminders.js')

test('webhook: la clienta confirma con el botón', async () => {
  const res = mockRes()
  await webhook(webhookReq(buttonMsg(`CONFIRM:${APPT}`)), res)
  assert.equal(res.statusCode, 200)
  assert.equal(appointment.status, 'confirmed')
  assert.ok(appointment.client_confirmed_at)
  const sent = calls.find((c) => c.url.startsWith('https://graph.facebook.com'))
  assert.match(sent.body.text.body, /confirmada/)
})

test('webhook: cancelar desde WhatsApp cancela la cita', async () => {
  await webhook(webhookReq(buttonMsg(`CANCEL:${APPT}`)), mockRes())
  assert.equal(appointment.status, 'cancelled')
  assert.match(appointment.cancel_reason, /WhatsApp/)
})

test('webhook: la respuesta sale del número de su clínica', async () => {
  await webhook(webhookReq(buttonMsg(`CONFIRM:${APPT}`)), mockRes())
  const sent = calls.find((c) => c.url.startsWith('https://graph.facebook.com'))
  assert.match(sent.url, /\/123\/messages$/)
  const saved = calls.find((c) => c.url.includes('/rest/v1/messages') && c.method === 'POST')
  assert.equal(saved.body.center_id, 'cv')
})

test('webhook: un botón pulsado en el número de la otra clínica no toca la cita', async () => {
  await webhook(webhookReq(buttonMsg(`CANCEL:${APPT}`, '34600111222', '456')), mockRes())
  assert.equal(appointment.status, 'confirmed')
  const saved = calls.find((c) => c.url.includes('/rest/v1/messages') && c.method === 'POST')
  assert.equal(saved.body.center_id, 'cs')
})

test('webhook: un botón de otra persona no toca la cita', async () => {
  await webhook(webhookReq(buttonMsg(`CANCEL:${APPT}`, '34699999999')), mockRes())
  assert.equal(appointment.status, 'confirmed')
})

test('webhook: sin firma correcta se rechaza', async () => {
  const res = mockRes()
  await webhook(webhookReq(buttonMsg(`CANCEL:${APPT}`), 'falso'), res)
  assert.equal(res.statusCode, 401)
  assert.equal(appointment.status, 'confirmed')
})

test('cron: envía un recordatorio y no lo repite', async () => {
  const req = { method: 'GET', headers: { authorization: 'Bearer cron' } }
  const r1 = mockRes()
  await cron(req, r1)
  assert.equal(r1.body.sent, 1)
  const tpl = calls.find((c) => c.url.startsWith('https://graph.facebook.com'))
  assert.equal(tpl.body.template.name, 'recordatorio_cita')
  assert.equal(tpl.body.template.components[0].parameters.length, 5)
  const r2 = mockRes()
  await cron(req, r2)
  assert.equal(r2.body.sent, 0)
})

test('cron: sin el secreto no hace nada', async () => {
  const res = mockRes()
  await cron({ method: 'GET', headers: {} }, res)
  assert.equal(res.statusCode, 401)
})
