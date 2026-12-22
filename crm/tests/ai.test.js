// IA de WhatsApp con una base de datos, un WhatsApp y una IA simulados
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

process.env.SUPABASE_URL = 'https://db.test'
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service'
process.env.WHATSAPP_TOKEN = 'wa'
process.env.ANTHROPIC_API_KEY = 'sk-test'
process.env.AI_DEBOUNCE_MS = '0'

const CV = 'cv000000-0000-0000-0000-000000000000'
const CS = 'cs000000-0000-0000-0000-000000000000'
const HIG = '11111111-1111-1111-1111-111111111111'
const TOX = '22222222-2222-2222-2222-222222222222'
const hours = { 1: [['09:00', '14:00']], 2: [['09:00', '14:00']], 3: [['09:00', '14:00']], 4: [['09:00', '14:00']], 5: [['09:00', '14:00']], 6: [['09:00', '14:00']], 7: [['09:00', '14:00']] }
const CENTER = { id: CV, name: 'Viladecans', brand: { name: 'Clíniques Segalà' }, timezone: 'Europe/Madrid', opening_hours: hours, booking_rules: { min_notice_minutes: 0, max_days_ahead: 3650, slot_step_minutes: 60 }, wa_phone_id: '123', ai_enabled: true, ai_settings: {}, ai_info: 'Parking gratuito delante.' }

let db, sent, insertedIds

// ── Mini base de datos con filtros de PostgREST ──
function matches(row, key, expr) {
  const [op, ...rest] = expr.split('.')
  const raw = decodeURIComponent(rest.join('.'))
  const v = row[key]
  switch (op) {
    case 'eq': return String(v) === raw
    case 'neq': return String(v) !== raw
    case 'is': return raw === 'null' ? v == null : String(v) === raw
    case 'gt': return v != null && String(v) > raw
    case 'gte': return v != null && String(v) >= raw
    case 'lt': return v != null && String(v) < raw
    case 'in': return raw.replace(/^\(|\)$/g, '').split(',').includes(String(v))
    case 'not': return !matches(row, key, rest.join('.'))
    default: return true
  }
}
function query(table, qs) {
  const params = new URLSearchParams(qs)
  let rows = db[table] || []
  for (const [k, v] of params) {
    if (['select', 'order', 'limit'].includes(k)) continue
    rows = rows.filter((r) => matches(r, k, v))
  }
  const sel = params.get('select') || ''
  rows = rows.map((r) => {
    const out = { ...r }
    if (sel.includes('service:services')) out.service = db.services.find((s) => s.id === r.service_id) || null
    if (sel.includes('uses:package_uses')) out.uses = db.package_uses.filter((u) => u.client_package_id === r.id)
    return out
  })
  const order = params.get('order')
  if (order) { const [col, dir] = order.split('.'); rows = [...rows].sort((a, b) => (String(a[col]) < String(b[col]) ? -1 : 1) * (dir === 'desc' ? -1 : 1)) }
  const limit = Number(params.get('limit'))
  return limit ? rows.slice(0, limit) : rows
}

let modelScript, modelCalls
beforeEach(() => {
  sent = []; insertedIds = 0; modelCalls = []
  const future = (h) => new Date(Date.now() + h * 3600e3).toISOString()
  db = {
    centers: [{ ...CENTER }],
    services: [
      { id: HIG, center_id: CV, name: 'Higiene facial', area: 'estetica', category: 'Facial', duration_min: 60, price: 55, online_booking: true, active: true, machine_id: null },
      { id: TOX, center_id: CV, name: 'Toxina botulínica', area: 'medicina', duration_min: 30, price: 320, online_booking: false, active: true, machine_id: null },
    ],
    rooms: [{ id: 'r1', center_id: CV, active: true, sort_order: 0, name: 'Cabina 1' }],
    time_blocks: [],
    clients: [
      { id: 'k1', center_id: CV, full_name: 'Laura Pérez', phone: '+34600111222', archived: false },
      { id: 'k2', center_id: CV, full_name: 'Otra Clienta', phone: '+34600999999', archived: false },
      { id: 'k3', center_id: CS, full_name: 'Laura Pérez', phone: '+34600111222', archived: false },
    ],
    appointments: [
      { id: 'a1000000-0000-0000-0000-000000000001', center_id: CV, client_id: 'k1', service_id: HIG, starts_at: future(72), ends_at: future(73), status: 'confirmed', notes: null },
      { id: 'a2000000-0000-0000-0000-000000000002', center_id: CV, client_id: 'k2', service_id: HIG, starts_at: future(96), ends_at: future(97), status: 'confirmed', notes: null },
    ],
    client_packages: [{ id: 'p1', client_id: 'k1', name: 'Bono 5 higienes', sessions_total: 5, expires_at: '2099-01-01' }],
    package_uses: [{ id: 'u1', client_package_id: 'p1' }, { id: 'u2', client_package_id: 'p1' }],
    messages: [],
    wa_conversations: [],
  }
  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url), method = opts.method || 'GET'
    const body = opts.body ? JSON.parse(opts.body) : null
    const json = (d, s = 200) => new Response(JSON.stringify(d), { status: s })
    if (u.startsWith('https://graph.facebook.com')) { sent.push(body); return json({ messages: [{ id: `wamid.out${sent.length}` }] }) }
    if (u.startsWith('https://api.anthropic.com')) {
      modelCalls.push(body)
      const step = modelScript.shift()
      return json(typeof step === 'function' ? step(body) : step)
    }
    const m = u.match(/\/rest\/v1\/([a-z_]+)\??(.*)$/)
    if (!m) return json({ message: 'ruta no simulada ' + u }, 500)
    const [, table, qs] = m
    if (method === 'GET') return json(query(table, qs))
    if (method === 'POST') {
      const row = { id: `${table}-${++insertedIds}`, created_at: new Date(Date.now() + insertedIds).toISOString(), ...body }
      db[table].push(row); return json([row], 201)
    }
    if (method === 'PATCH') {
      const rows = query(table, qs)
      for (const r of rows) Object.assign(db[table].find((x) => x.id === r.id), body)
      return json(rows.map((r) => db[table].find((x) => x.id === r.id)))
    }
    return json({}, 500)
  }
})

const { runAssistant, toModelMessages, makeTools } = await import('../api/_lib/ai.js')
const { aiHandleIncoming, pauseAiForStaff } = await import('../api/_lib/aiReply.js')

const tool = (name, input, id = name) => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id, name, input }] })
const say = (text) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text }] })
const lastToolResult = (call) => JSON.parse(call.messages.at(-1).content[0].content)
const nextWeekday = () => { const d = new Date(Date.now() + 2 * 86400e3); return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(d) }

test('el historial empieza por la clienta y junta mensajes seguidos', () => {
  const { messages, earlier } = toModelMessages([
    { direction: 'out', body: 'Recordatorio de tu cita' },
    { direction: 'in', body: 'Hola' }, { direction: 'in', body: '¿Tenéis hueco?' },
    { direction: 'out', body: 'Sí' }, { direction: 'in', body: 'Genial' }, { direction: 'out', body: 'respuesta sin contestar' },
  ])
  assert.deepEqual(messages.map((m) => m.role), ['user', 'assistant', 'user'])
  assert.equal(messages[0].content, 'Hola\n¿Tenéis hueco?')
  assert.deepEqual(earlier, ['Recordatorio de tu cita'])
})

test('busca huecos y reserva para la clienta que escribe', async () => {
  const day = nextWeekday()
  let slot
  modelScript = [
    tool('buscar_huecos', { tratamiento_id: HIG, desde: day, dias: 1 }),
    (body) => { slot = lastToolResult(body).huecos[0].horas[0].inicio; return tool('reservar_cita', { tratamiento_id: HIG, inicio: slot }) },
    (body) => { assert.equal(lastToolResult(body).ok, true); return say('¡Hecho! Te espero.') },
  ]
  const out = await runAssistant({ center: CENTER, phone: '+34600111222', client: db.clients[0], history: [{ direction: 'in', body: 'Quiero una higiene' }] })
  assert.equal(out.reply, '¡Hecho! Te espero.')
  const created = db.appointments.find((a) => a.source === 'whatsapp')
  assert.ok(created, 'se ha creado la cita')
  assert.equal(created.client_id, 'k1')
  assert.equal(created.center_id, CV)
  assert.equal(created.starts_at, slot)
  assert.equal(out.actions.length, 1)
  // Las instrucciones llevan la información de la clínica y los tratamientos
  assert.match(modelCalls[0].system[0].text, /Parking gratuito/)
  assert.match(modelCalls[0].system[0].text, /Higiene facial/)
})

test('en modo prueba no guarda nada', async () => {
  const day = nextWeekday()
  modelScript = [
    tool('buscar_huecos', { tratamiento_id: HIG, desde: day, dias: 1 }),
    (body) => tool('reservar_cita', { tratamiento_id: HIG, inicio: lastToolResult(body).huecos[0].horas[0].inicio }),
    (body) => { assert.equal(lastToolResult(body).simulada, true); return say('Reservada (prueba)') },
  ]
  const before = db.appointments.length
  await runAssistant({ center: CENTER, phone: '+34600111222', client: db.clients[0], history: [{ direction: 'in', body: 'hola' }], dryRun: true })
  assert.equal(db.appointments.length, before)
})

test('no reserva lo que no se reserva por WhatsApp ni horas ocupadas', async () => {
  const tools = makeTools({ center: CENTER, phone: '+34600111222', services: db.services, state: { client: db.clients[0], actions: [] } })
  assert.ok((await tools.buscar_huecos({ tratamiento_id: TOX })).error)
  const taken = db.appointments[0].starts_at
  assert.ok((await tools.reservar_cita({ tratamiento_id: HIG, inicio: taken })).error)
})

test('una persona nueva necesita nombre y aceptar la privacidad', async () => {
  const state = { client: null, actions: [] }
  const tools = makeTools({ center: CENTER, phone: '+34611222333', services: db.services, state })
  const { huecos } = await tools.buscar_huecos({ tratamiento_id: HIG, desde: nextWeekday(), dias: 1 })
  const inicio = huecos[0].horas[0].inicio
  assert.match((await tools.reservar_cita({ tratamiento_id: HIG, inicio })).error, /nombre/)
  assert.match((await tools.reservar_cita({ tratamiento_id: HIG, inicio, nombre_completo: 'Marta Soler' })).error, /privacidad/)
  assert.equal((await tools.reservar_cita({ tratamiento_id: HIG, inicio, nombre_completo: 'Marta Soler', acepta_privacidad: true })).ok, true)
  const nueva = db.clients.find((c) => c.phone === '+34611222333')
  assert.equal(nueva.center_id, CV)
  assert.equal(nueva.source, 'whatsapp')
  assert.ok(nueva.privacy_accepted_at)
})

test('solo ve y toca sus propias citas, y en su clínica', async () => {
  const tools = makeTools({ center: CENTER, phone: '+34600111222', services: db.services, state: { client: db.clients[0], actions: [] } })
  const mine = await tools.ver_mis_citas()
  assert.deepEqual(mine.citas.map((c) => c.cita_id), ['a1000000-0000-0000-0000-000000000001'])
  // La cita de otra clienta no se puede cancelar
  assert.ok((await tools.cancelar_cita({ cita_id: 'a2000000-0000-0000-0000-000000000002' })).error)
  assert.equal(db.appointments[1].status, 'confirmed')
  // La suya sí
  assert.equal((await tools.cancelar_cita({ cita_id: 'a1000000-0000-0000-0000-000000000001', motivo: 'viaje' })).ok, true)
  assert.equal(db.appointments[0].status, 'cancelled')
  const bonos = await tools.ver_mis_bonos()
  assert.deepEqual(bonos.bonos.map((b) => b.quedan), [3])
})

test('cambia su cita a otra hora libre', async () => {
  const tools = makeTools({ center: CENTER, phone: '+34600111222', services: db.services, state: { client: db.clients[0], actions: [] } })
  const { huecos } = await tools.buscar_huecos({ tratamiento_id: HIG, desde: nextWeekday(), dias: 1 })
  const nuevo = huecos[0].horas[1].inicio
  const r = await tools.cambiar_cita({ cita_id: 'a1000000-0000-0000-0000-000000000001', nuevo_inicio: nuevo })
  assert.equal(r.ok, true)
  assert.equal(db.appointments[0].starts_at, nuevo)
  assert.equal(db.appointments[0].reminder_sent_at, null)
})

test('lo médico pasa a recepción y la IA deja de contestar', async () => {
  modelScript = [tool('pasar_a_recepcion', { motivo: 'Pregunta si puede ponerse toxina embarazada' }), say('Te paso con el equipo clínico 😊')]
  db.messages.push({ id: 'm1', center_id: CV, phone: '+34600111222', direction: 'in', body: 'Estoy embarazada, ¿me puedo poner bótox?', wa_message_id: 'wamid.in1', status: 'received', created_at: new Date().toISOString() })
  const r = await aiHandleIncoming({ center: CENTER, phone: '+34600111222', client: db.clients[0], msgId: 'wamid.in1', debounceMs: 0 })
  assert.equal(r.replied, true)
  assert.equal(sent.length, 1)
  assert.equal(sent[0].text.body, 'Te paso con el equipo clínico 😊')
  const conv = db.wa_conversations[0]
  assert.equal(conv.needs_human, true)
  assert.match(conv.handoff_reason, /embarazada/)
  assert.equal(db.messages.find((m) => m.direction === 'out').by_ai, true)
  // El siguiente mensaje ya no lo contesta la IA
  db.messages.push({ id: 'm2', center_id: CV, phone: '+34600111222', direction: 'in', body: '¿Hola?', wa_message_id: 'wamid.in2', status: 'received', created_at: new Date(Date.now() + 1000).toISOString() })
  const r2 = await aiHandleIncoming({ center: CENTER, phone: '+34600111222', client: db.clients[0], msgId: 'wamid.in2', debounceMs: 0 })
  assert.equal(r2.replied, false)
  assert.equal(sent.length, 1)
})

test('si recepción contesta, la IA se calla unas horas', async () => {
  await pauseAiForStaff(CENTER, '+34600111222')
  db.messages.push({ id: 'm1', center_id: CV, phone: '+34600111222', direction: 'in', body: 'Gracias', wa_message_id: 'wamid.in1', status: 'received', created_at: new Date().toISOString() })
  modelScript = [say('no debería salir')]
  const r = await aiHandleIncoming({ center: CENTER, phone: '+34600111222', client: db.clients[0], msgId: 'wamid.in1', debounceMs: 0 })
  assert.equal(r.replied, false)
  assert.match(r.reason, /Recepción/)
  assert.equal(modelCalls.length, 0)
})

test('si la clínica no tiene la IA activada, no contesta', async () => {
  db.messages.push({ id: 'm1', center_id: CV, phone: '+34600111222', direction: 'in', body: 'Hola', wa_message_id: 'wamid.in1', status: 'received', created_at: new Date().toISOString() })
  const r = await aiHandleIncoming({ center: { ...CENTER, ai_enabled: false }, phone: '+34600111222', client: db.clients[0], msgId: 'wamid.in1', debounceMs: 0 })
  assert.equal(r.replied, false)
  assert.equal(sent.length, 0)
})

test('varios mensajes seguidos: contesta una sola vez, al último', async () => {
  const t = Date.now()
  db.messages.push({ id: 'm1', center_id: CV, phone: '+34600111222', direction: 'in', body: 'Hola', wa_message_id: 'wamid.in1', status: 'received', created_at: new Date(t).toISOString() })
  db.messages.push({ id: 'm2', center_id: CV, phone: '+34600111222', direction: 'in', body: '¿abrís el sábado?', wa_message_id: 'wamid.in2', status: 'received', created_at: new Date(t + 1000).toISOString() })
  modelScript = [say('Sí, de 9 a 14 h.')]
  const r1 = await aiHandleIncoming({ center: CENTER, phone: '+34600111222', client: db.clients[0], msgId: 'wamid.in1', debounceMs: 0 })
  const r2 = await aiHandleIncoming({ center: CENTER, phone: '+34600111222', client: db.clients[0], msgId: 'wamid.in2', debounceMs: 0 })
  assert.equal(r1.replied, false)
  assert.equal(r2.replied, true)
  assert.equal(modelCalls.length, 1)
  assert.equal(modelCalls[0].messages[0].content, 'Hola\n¿abrís el sábado?')
})

test('si la IA falla, avisa a la clienta y pasa a recepción', async () => {
  db.messages.push({ id: 'm1', center_id: CV, phone: '+34600111222', direction: 'in', body: 'Hola', wa_message_id: 'wamid.in1', status: 'received', created_at: new Date().toISOString() })
  globalThis.fetch = ((orig) => async (url, opts) => (String(url).startsWith('https://api.anthropic.com') ? new Response('{"error":{"message":"caída"}}', { status: 529 }) : orig(url, opts)))(globalThis.fetch)
  const r = await aiHandleIncoming({ center: CENTER, phone: '+34600111222', client: db.clients[0], msgId: 'wamid.in1', debounceMs: 0 })
  assert.equal(r.replied, true)
  assert.match(sent[0].text.body, /recepción/)
  assert.equal(db.wa_conversations[0].needs_human, true)
})
