// Asistente del CRM con una base de datos y una IA simuladas
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { makeFakeRest } from './helpers/fakeRest.js'

process.env.SUPABASE_URL = 'https://db.test'
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service'

const CV = 'cv000000-0000-0000-0000-000000000000'
const CS = 'cs000000-0000-0000-0000-000000000000'
const HIG = '11111111-1111-1111-1111-111111111111'
const K1 = '0a000000-0000-0000-0000-0000000000a1'
const K3 = '0a000000-0000-0000-0000-0000000000a3'
const A1 = 'a1000000-0000-0000-0000-000000000001'
const hours = Object.fromEntries([1, 2, 3, 4, 5, 6, 7].map((d) => [d, [['09:00', '20:00']]]))
const CENTER = { id: CV, name: 'Viladecans', brand: { name: 'Clíniques Segalà' }, timezone: 'Europe/Madrid', opening_hours: hours, booking_rules: { slot_step_minutes: 60 } }
const STAFF = { id: 's1', full_name: 'Leti', role: 'recepcion', is_manager: false }

let tables, db, rest
const future = (h) => new Date(Date.now() + h * 3600e3).toISOString()
beforeEach(() => {
  tables = {
    services: [{ id: HIG, center_id: CV, name: 'Higiene facial', area: 'estetica', duration_min: 60, price: 55, active: true, machine_id: null }],
    staff: [{ id: 's1', full_name: 'Leti', role: 'recepcion', active: true }],
    rooms: [{ id: 'r1', center_id: CV, name: 'Cabina 1', active: true, sort_order: 0 }],
    time_blocks: [],
    clients: [
      { id: K1, center_id: CV, full_name: 'Laura Pérez', phone: '+34600111222', email: null, archived: false, last_visit_at: '2026-01-01T10:00:00Z' },
      { id: K3, center_id: CS, full_name: 'Laura Sant Celoni', phone: '+34600333444', archived: false },
    ],
    appointments: [{ id: A1, center_id: CV, client_id: K1, service_id: HIG, room_id: 'r1', starts_at: future(30), ends_at: future(31), status: 'confirmed' }],
    client_notes: [],
  }
  db = makeFakeRest(tables, { embeds: {
    appointments: { service: (r, d) => d.services.find((s) => s.id === r.service_id), client: (r, d) => d.clients.find((c) => c.id === r.client_id), staff: () => null, room: () => null },
  } })
  // La disponibilidad se calcula en el servidor con la clave de servicio: misma base simulada
  rest = makeFakeRest(tables)
  globalThis.fetch = async (url) => {
    const m = String(url).match(/\/rest\/v1\/([a-z_]+)\??(.*)$/)
    return new Response(JSON.stringify(m ? rest.query(m[1], m[2]) : []), { status: 200 })
  }
})

const { makeAssistantTools, runCrmAssistant } = await import('../api/_lib/assistant.js')
const tools = () => {
  const state = { services: tables.services, changed: false, actions: [], links: [] }
  return { t: makeAssistantTools({ db, center: CENTER, state }), state }
}
const tool = (name, input) => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: name, name, input }] })
const say = (text) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text }] })

test('busca clientas solo de su clínica', async () => {
  const { t } = tools()
  const r = await t.buscar_clientas({ texto: 'Laura' })
  assert.deepEqual(r.clientas.map((c) => c.clienta_id), [K1])
})

test('no cambia nada sin que la persona haya dicho que sí', async () => {
  const { t, state } = tools()
  const r = await t.anadir_nota({ clienta_id: K1, texto: 'Prefiere tardes' })
  assert.match(r.error, /pregunta/)
  assert.equal(tables.client_notes.length, 0)
  assert.equal((await t.anadir_nota({ clienta_id: K1, texto: 'Prefiere tardes', confirmado: true })).ok, true)
  assert.equal(tables.client_notes.length, 1)
  assert.equal(state.changed, true)
})

test('no toca clientas ni citas de otra clínica', async () => {
  const { t } = tools()
  assert.ok((await t.anadir_nota({ clienta_id: K3, texto: 'x', confirmado: true })).error)
  assert.ok((await t.ficha_clienta({ clienta_id: K3 })).error)
  assert.equal(tables.client_notes.length, 0)
})

test('crea una cita en un hueco libre y no en uno ocupado', async () => {
  const { t, state } = tools()
  const busy = await t.crear_cita({ clienta_id: K1, tratamiento_id: HIG, inicio: tables.appointments[0].starts_at, confirmado: true })
  assert.ok(busy.error)
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(new Date(Date.now() + 3 * 86400e3))
  const { huecos } = await t.buscar_huecos({ tratamiento_id: HIG, desde: day, dias: 1 })
  const r = await t.crear_cita({ clienta_id: K1, tratamiento_id: HIG, inicio: huecos[0].horas[0].inicio, confirmado: true })
  assert.equal(r.ok, true)
  assert.equal(tables.appointments.length, 2)
  assert.equal(tables.appointments[1].center_id, CV)
  assert.match(state.actions[0], /Laura Pérez/)
  assert.equal(state.navigate, `/agenda?dia=${day}`) // y enseña la agenda de ese día
})

test('abre pantallas del CRM, pero no fichas de otra clínica', async () => {
  const { t, state } = tools()
  await t.abrir_pantalla({ pantalla: 'agenda', dia: '2027-01-15', vista: 'lista' })
  assert.equal(state.navigate, '/agenda?dia=2027-01-15&vista=lista')
  await t.abrir_pantalla({ pantalla: 'ficha_clienta', clienta_id: K1, pestana: 'bonos' })
  assert.equal(state.navigate, `/clientas/${K1}?tab=bonos`)
  await t.abrir_pantalla({ pantalla: 'whatsapp', pestana: 'bandeja' })
  assert.equal(state.navigate, '/mensajes?tab=bandeja')
  const other = await t.abrir_pantalla({ pantalla: 'ficha_clienta', clienta_id: K3 })
  assert.ok(other.error)
  assert.equal(state.navigate, '/mensajes?tab=bandeja')
})

test('en modo conversación responde corto y sabe qué pantalla tienes abierta', async () => {
  const r = await runCrmAssistant({ db, center: CENTER, staff: STAFF, voice: true, screen: `/clientas/${K1}?tab=notas`, history: [{ role: 'user', content: 'llévame a la agenda de mañana' }], callModel: async (req) => {
    assert.match(req.system[1].text, /conversación hablada/)
    assert.match(req.system[1].text, new RegExp(`clienta_id ${K1}`))
    assert.ok(req.maxTokens <= 700)
    return req.messages.length === 1 ? tool('abrir_pantalla', { pantalla: 'agenda', dia: '2027-01-16' }) : say('Ahí la tienes.')
  } })
  assert.equal(r.navigate, '/agenda?dia=2027-01-16')
  assert.equal(r.reply, 'Ahí la tienes.')
})

test('cancela y marca «no vino»', async () => {
  const { t } = tools()
  assert.equal((await t.cancelar_cita({ cita_id: A1, no_vino: true, confirmado: true })).ok, true)
  assert.equal(tables.appointments[0].status, 'no_show')
})

test('las cifras salen de la base de datos con los permisos de la persona', async () => {
  const { t } = tools()
  const r = await t.cifras({ desde: '2026-12-01', hasta: '2026-12-22' })
  assert.equal(r.cifras.ingresos, 1234.5)
  assert.deepEqual(db.calls.at(-1).slice(0, 2), ['rpc', 'stats_for'])
})

test('una conversación completa: busca, pregunta y lo hace al confirmar', async () => {
  const script = [tool('buscar_clientas', { texto: 'Laura' }), say(`He encontrado a [Laura Pérez](/clientas/${K1}). ¿Le apunto la nota «Prefiere tardes»? ¿Lo hago?`)]
  const r1 = await runCrmAssistant({ db, center: CENTER, staff: STAFF, history: [{ role: 'user', content: 'Apunta a Laura que prefiere tardes' }], callModel: async () => script.shift() })
  assert.match(r1.reply, /¿Lo hago\?/)
  assert.equal(r1.changed, false)
  const script2 = [tool('anadir_nota', { clienta_id: K1, texto: 'Prefiere tardes', confirmado: true }), say('Hecho.')]
  const r2 = await runCrmAssistant({ db, center: CENTER, staff: STAFF, history: [{ role: 'user', content: 'Apunta a Laura que prefiere tardes' }, { role: 'assistant', content: r1.reply }, { role: 'user', content: 'sí' }], callModel: async (req) => {
    assert.match(req.system[0].text, /Hablas con Leti \(recepción\)/)
    return script2.shift()
  } })
  assert.equal(r2.changed, true)
  assert.deepEqual(r2.actions, ['Nota añadida a Laura Pérez'])
})
