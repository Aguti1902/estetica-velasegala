/**
 * Versión de prueba del CRM: hace de Supabase y del servidor dentro del propio navegador.
 * La base de datos es PostgreSQL de verdad (PGlite), con las mismas migraciones, permisos y
 * reglas que el CRM real, guardada en el navegador de este ordenador.
 */
import { PGlite } from '@electric-sql/pglite'
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist'
import stubs from './stubs.sql?raw'
import m1 from '../../supabase/migrations/0001_base.sql?raw'
import m3 from '../../supabase/migrations/0003_modulos.sql?raw'
import m4 from '../../supabase/migrations/0004_storage_fotos.sql?raw'
import m5 from '../../supabase/migrations/0005_tickets_tarjetas.sql?raw'
import m6 from '../../supabase/migrations/0006_clinicas_independientes.sql?raw'
import m7 from '../../supabase/migrations/0007_reserva_online.sql?raw'
import m8 from '../../supabase/migrations/0008_ia_whatsapp.sql?raw'
import m9 from '../../supabase/migrations/0009_todo_reservable.sql?raw'
import m10 from '../../supabase/migrations/0010_envios_automaticos.sql?raw'
import m11 from '../../supabase/migrations/0011_facturacion.sql?raw'
import m12 from '../../supabase/migrations/0012_consentimientos.sql?raw'
import m13 from '../../supabase/migrations/0013_presupuestos.sql?raw'
import m14 from '../../supabase/migrations/0014_importar_clientas.sql?raw'
import m15 from '../../supabase/migrations/0015_sugerencias_venta.sql?raw'
import m16 from '../../supabase/migrations/0016_fidelizacion.sql?raw'
import { errorResponse, handleRest, handleRpc, loadMeta } from './postgrest'
import { seedDemo } from './seed'

export const DEMO_URL = 'https://demo.local'
const DB_NAME = typeof indexedDB === 'undefined' ? 'memory://' : 'idb://velasegala-crm-prueba-v5'
const SCHEMA_VERSION = 9

let dbPromise = null
let ready = false

async function open() {
  const db = new PGlite(DB_NAME, { extensions: { btree_gist }, relaxedDurability: true })
  await db.waitReady
  // La versión anterior de los datos de prueba ya no sirve: se borra
  try { indexedDB?.deleteDatabase?.('/pglite/velasegala-crm-prueba-v1'); indexedDB?.deleteDatabase?.('/pglite/velasegala-crm-prueba-v2'); indexedDB?.deleteDatabase?.('/pglite/velasegala-crm-prueba-v3'); indexedDB?.deleteDatabase?.('/pglite/velasegala-crm-prueba-v4') } catch { /* nada */ }
  const has = (await db.query(`select to_regclass('public.demo_meta') as t`)).rows[0].t
  if (!has) {
    // Todo de una vez: más rápido y, si algo falla, no queda a medias
    await db.exec('begin')
    try {
      await db.exec(stubs)
      for (const sql of [m1, m3, m4, m5, m6, m7, m8, m9, m10, m11, m12, m13, m14, m15, m16]) await db.exec(sql)
      await db.exec(`create table public.demo_meta (version int not null, seeded_at timestamptz not null default now()); revoke all on public.demo_meta from anon, authenticated;`)
      await seedDemo(db)
      await db.query('insert into public.demo_meta (version) values ($1)', [SCHEMA_VERSION])
      await db.exec('commit')
    } catch (err) {
      await db.exec('rollback').catch(() => {})
      throw err
    }
    await db.syncToFs?.()
  }
  await loadMeta(db)
  ready = true
  return db
}

export const getDb = () => (dbPromise ||= open())
export const isReady = () => ready

/** Borra todos los datos de prueba y los vuelve a crear */
export async function resetDemo() {
  try { const db = await getDb(); await db.close() } catch { /* nada */ }
  dbPromise = null
  await new Promise((resolve) => {
    const req = indexedDB.deleteDatabase(`/pglite/${DB_NAME.replace('idb://', '')}`)
    req.onsuccess = req.onerror = req.onblocked = () => resolve()
  })
  for (const k of Object.keys(localStorage)) if (k.startsWith('sb-') || k.startsWith('crm.')) localStorage.removeItem(k)
}

// ── Sesión: un «token» con el id de la persona ──
const b64 = (o) => btoa(unescape(encodeURIComponent(JSON.stringify(o)))).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')
const unb64 = (s) => JSON.parse(decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/')))))
function tokenFor(user) {
  const exp = Math.floor(Date.now() / 1000) + 7 * 86400
  return `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: user.id, email: user.email, role: 'authenticated', aud: 'authenticated', exp })}.demo`
}
function userFromAuth(headers) {
  const auth = headers.get('authorization') || ''
  const token = auth.replace(/^Bearer\s+/i, '')
  try {
    const p = unb64(token.split('.')[1])
    if (p.exp * 1000 < Date.now()) return null
    return { id: p.sub, email: p.email }
  } catch { return null }
}
const userJson = (u) => ({ id: u.id, email: u.email, aud: 'authenticated', role: 'authenticated', app_metadata: { provider: 'email' }, user_metadata: {}, created_at: new Date().toISOString() })
const session = (u) => {
  const t = tokenFor(u)
  return { access_token: t, token_type: 'bearer', expires_in: 7 * 86400, expires_at: Math.floor(Date.now() / 1000) + 7 * 86400, refresh_token: `r.${b64({ id: u.id, email: u.email })}`, user: userJson(u) }
}

const json = (status, body, extra = {}) => new Response(body === null || body === undefined ? null : JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json', ...extra },
})

/** Ejecuta algo con los permisos de la persona conectada (o sin sesión) */
export async function asUser(uid, fn) {
  const db = await getDb()
  return db.transaction(async (tx) => {
    await tx.exec(`set local role ${uid ? 'authenticated' : 'anon'}`)
    await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [uid || ''])
    return fn(tx)
  })
}

async function handleAuth(url, method, headers, body) {
  const db = await getDb()
  const path = url.pathname.replace('/auth/v1', '')
  if (path === '/token') {
    const grant = url.searchParams.get('grant_type')
    let user
    if (grant === 'password') {
      user = (await db.query('select id, email from auth.users where lower(email) = lower($1) and password = $2', [body?.email || '', body?.password || ''])).rows[0]
      if (!user) return json(400, { error: 'invalid_grant', error_description: 'Invalid login credentials', code: 'invalid_credentials', msg: 'Invalid login credentials' })
    } else if (grant === 'refresh_token') {
      try { user = unb64(String(body?.refresh_token || '').slice(2)) } catch { user = null }
      if (!user) return json(400, { error: 'invalid_grant', error_description: 'Invalid Refresh Token' })
    }
    return json(200, session(user))
  }
  if (path === '/user') {
    const u = userFromAuth(headers)
    if (!u) return json(401, { msg: 'JWT expired', code: 'bad_jwt' })
    if (method === 'PUT' && body?.password) await db.query('update auth.users set password = $1 where id = $2', [body.password, u.id])
    return json(200, userJson(u))
  }
  if (path === '/logout') return new Response(null, { status: 204 })
  if (path === '/recover' || path === '/otp') return json(200, {})
  return json(404, { msg: 'No disponible en la versión de prueba' })
}

/** fetch que entiende las direcciones de Supabase y las resuelve aquí mismo */
export async function demoFetch(input, init = {}) {
  const req = input instanceof Request ? input : null
  const url = new URL(req ? req.url : String(input))
  if (url.origin !== DEMO_URL) return fetch(input, init)
  const method = (init.method || req?.method || 'GET').toUpperCase()
  const headers = new Headers(init.headers || req?.headers || {})
  let body = init.body ?? (req ? await req.clone().text() : undefined)
  if (typeof body === 'string' && body) { try { body = JSON.parse(body) } catch { /* no es JSON */ } }

  try {
    if (url.pathname.startsWith('/auth/v1')) return await handleAuth(url, method, headers, body)
    if (url.pathname.startsWith('/rest/v1')) {
      const user = userFromAuth(headers)
      const rest = url.pathname.replace('/rest/v1/', '')
      const out = await asUser(user?.id, (tx) => (rest.startsWith('rpc/')
        ? handleRpc(tx, rest.slice(4), body)
        : handleRest(tx, { method, table: decodeURIComponent(rest), searchParams: url.searchParams, headers, body })))
      return json(out.status, out.body)
    }
    return json(404, { message: 'No disponible en la versión de prueba' })
  } catch (err) {
    const { status, body: b } = errorResponse(err)
    return json(status, b)
  }
}

// ── Funciones del servidor del CRM (/api/...) en la versión de prueba ──
// No se envía ningún WhatsApp de verdad: los mensajes se guardan como enviados.
export async function demoApi(path, body, token) {
  const db = await getDb()
  const headers = new Headers({ authorization: `Bearer ${token || ''}` })
  const me0 = userFromAuth(headers)
  if (!me0) return { status: 401, body: { error: 'Sesión caducada. Vuelve a entrar.' } }
  const me = (await db.query('select * from public.staff where id = $1 and active', [me0.id])).rows[0]
  if (!me) return { status: 403, body: { error: 'Sin acceso' } }
  const myCenters = (await db.query('select center_id from public.staff_centers where staff_id = $1', [me.id])).rows.map((r) => r.center_id)
  const worksIn = (c) => me.is_manager || myCenters.includes(c)

  if (path === '/api/staff/invite') {
    if (me.role !== 'admin') return { status: 403, body: { error: 'Solo administración puede dar de alta al equipo' } }
    const { full_name, email, role = 'profesional', color = '#c9a882', center_ids = [], is_manager = false } = body || {}
    const mail = String(email || '').trim().toLowerCase()
    if (!full_name?.trim() || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail)) return { status: 400, body: { error: 'Revisa el nombre y el email' } }
    if (is_manager && !me.is_manager) return { status: 403, body: { error: 'Solo gerencia puede dar acceso a las dos clínicas como gerencia' } }
    if (!is_manager && !center_ids.length) return { status: 400, body: { error: 'Elige al menos una clínica' } }
    if (center_ids.some((c) => !worksIn(c))) return { status: 403, body: { error: 'Solo puedes dar de alta en tus clínicas' } }
    if ((await db.query('select 1 from auth.users where email = $1', [mail])).rows.length) return { status: 409, body: { error: 'Ese email ya tiene usuario. Si es del equipo, edítalo en la lista.' } }
    const id = crypto.randomUUID()
    await db.query('insert into auth.users (id, email, password) values ($1, $2, $3)', [id, mail, 'demo1234'])
    const row = (await db.query('insert into public.staff (id, full_name, email, role, color, is_manager) values ($1,$2,$3,$4,$5,$6) returning *', [id, full_name.trim(), mail, role, color, Boolean(is_manager)])).rows[0]
    for (const c of center_ids) await db.query('insert into public.staff_centers (staff_id, center_id) values ($1, $2)', [id, c])
    return { status: 201, body: row }
  }

  if (path === '/api/appointments/notify') {
    const a = (await db.query(`select a.*, c.phone, c.whatsapp_opt_in, s.name as service from public.appointments a join public.clients c on c.id = a.client_id
      left join public.services s on s.id = a.service_id where a.id = $1`, [body?.appointmentId])).rows[0]
    if (!a || !worksIn(a.center_id)) return { status: 404, body: { error: 'Cita no encontrada' } }
    if (!a.phone || !a.whatsapp_opt_in) return { status: 200, body: { sent: false, reason: 'la clienta no recibe avisos por WhatsApp' } }
    const when = new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(new Date(a.starts_at))
    await db.query(`insert into public.messages (center_id, client_id, appointment_id, direction, kind, phone, body, status, sent_by)
      values ($1,$2,$3,'out','confirmation',$4,$5,'sent',$6)`, [a.center_id, a.client_id, a.id, a.phone, `Tu cita de ${a.service || 'tratamiento'} está confirmada para el ${when}. (Versión de prueba: no se ha enviado de verdad)`, me.id])
    await db.query('update public.appointments set confirmation_sent_at = now() where id = $1', [a.id])
    return { status: 200, body: { sent: true } }
  }

  if (path === '/api/whatsapp/send') {
    const c = body?.clientId
      ? (await db.query('select id, center_id, phone from public.clients where id = $1', [body.clientId])).rows[0]
      : body?.phone && body?.centerId ? { id: null, center_id: body.centerId, phone: body.phone } : null
    if (!c || !worksIn(c.center_id)) return { status: 404, body: { error: 'Clienta no encontrada' } }
    const text = String(body?.text || '').trim()
    if (!text) return { status: 400, body: { error: 'Escribe el mensaje' } }
    await db.query(`insert into public.messages (center_id, client_id, direction, kind, phone, body, status, sent_by) values ($1,$2,'out','free',$3,$4,'sent',$5)`, [c.center_id, c.id, c.phone, text, me.id])
    // Igual que en el CRM real: si contesta recepción, la IA se aparta unas horas
    await db.query(`update public.wa_conversations set needs_human = false, ai_paused_until = now() + interval '12 hours' where center_id = $1 and phone = $2`, [c.center_id, c.phone])
    return { status: 200, body: { ok: true } }
  }

  if (path === '/api/assistant' || path === '/api/ai/test') {
    const { demoCallModel, demoUserDb } = await import('./ai.js')
    const center = (await db.query('select * from public.centers where id = $1', [body?.centerId])).rows[0]
    if (!center || !worksIn(center.id)) return { status: 404, body: { error: 'Clínica no encontrada' } }
    const userDb = demoUserDb(token)
    try {
      if (path === '/api/assistant') {
        const { runCrmAssistant } = await import('../../api/_lib/assistant.js')
        const history = (body?.messages || []).slice(-24)
        return { status: 200, body: await runCrmAssistant({ db: userDb, center, staff: me, history, voice: body?.voice === true, screen: typeof body?.screen === 'string' ? body.screen : null, callModel: demoCallModel('assistant') }) }
      }
      if (me.role !== 'admin') return { status: 403, body: { error: 'Solo administración puede probar la IA' } }
      const { runAssistant } = await import('../../api/_lib/ai.js')
      const history = (body?.messages || []).slice(-30).map((m) => ({ direction: m.direction === 'out' ? 'out' : 'in', body: String(m.body || '') }))
      const out = await runAssistant({ center, phone: null, client: null, history, dryRun: true, db: userDb, callModel: demoCallModel('whatsapp') })
      return { status: 200, body: { reply: out.reply, handoff: out.handoff, actions: out.actions } }
    } catch (err) {
      return { status: 502, body: { error: err.message } }
    }
  }

  return { status: 404, body: { error: 'Esta función no está en la versión de prueba' } }
}

// ── Fotos: se guardan dentro de la base de datos, con los mismos permisos ──
export async function demoStorage(token) {
  const u = userFromAuth(new Headers({ authorization: `Bearer ${token || ''}` }))
  const run = (fn) => asUser(u?.id, fn)
  return {
    async upload(path, file, opts = {}) {
      try {
        const bytes = new Uint8Array(await file.arrayBuffer())
        await run((tx) => tx.query(`insert into storage.objects (bucket_id, name, mime, data) values ('fotos', $1, $2, $3)`, [path, opts.contentType || file.type || 'image/jpeg', bytes]))
        return { data: { path }, error: null }
      } catch (err) { return { data: null, error: { message: err.message } } }
    },
    async createSignedUrls(paths) {
      try {
        const rows = await run((tx) => tx.query(`select name, mime, data from storage.objects where bucket_id = 'fotos' and name = any($1::text[])`, [paths]))
        const byName = Object.fromEntries(rows.rows.map((r) => [r.name, URL.createObjectURL(new Blob([r.data], { type: r.mime }))]))
        return { data: paths.map((p) => ({ path: p, signedUrl: byName[p] || null, error: byName[p] ? null : 'not found' })), error: null }
      } catch (err) { return { data: null, error: { message: err.message } } }
    },
    async remove(paths) {
      try {
        await run((tx) => tx.query(`delete from storage.objects where bucket_id = 'fotos' and name = any($1::text[])`, [paths]))
        return { data: [], error: null }
      } catch (err) { return { data: null, error: { message: err.message } } }
    },
  }
}
