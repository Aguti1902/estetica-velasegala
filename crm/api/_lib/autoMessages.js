// Mensajes de WhatsApp que salen solos, además del recordatorio de la cita:
// indicaciones antes del tratamiento, cuidados después, seguimiento, cumpleaños y reactivación.
// Cada uno a su hora (hora de la clínica), una sola vez por cita o por clienta, y solo a quien lo ha aceptado.
import { enc, serviceDb } from './db.js'
import { firstName, formatDateEs, formatTimeEs } from './templates.js'
import { phoneIdFor, sendTemplate } from './whatsapp.js'
import { zonedTime } from './availability.js'

export const AUTO_KINDS = {
  pre: { label: 'Indicaciones antes del tratamiento', hour: 10, template: 'indicaciones_previas', marketing: false },
  post: { label: 'Cuidados después del tratamiento', hour: null, template: 'cuidados_posteriores', marketing: false },
  followup: { label: 'Seguimiento después de la visita', hour: 11, template: 'seguimiento_visita', marketing: false },
  birthday: { label: 'Felicitación de cumpleaños', hour: 10, template: 'felicitacion_cumpleanos', marketing: true },
  reactivation: { label: 'Reactivación de clientas que no vienen', hour: 11, weekday: 2, template: 'te_echamos_de_menos', marketing: true },
}
export const DEFAULT_AUTO = { pre: true, post: true, followup: true, birthday: true, reactivation: false }
const REACTIVATION_PER_WEEK = 25
const templateFor = (kind) => process.env[`WHATSAPP_TEMPLATE_${kind.toUpperCase()}`] || AUTO_KINDS[kind].template

/** Hora local y día de la semana (1 lunes … 7 domingo) de la clínica */
export function localClock(now, tz = 'Europe/Madrid') {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit', hourCycle: 'h23' })
    .formatToParts(now).map((p) => [p.type, p.value]))
  const wd = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 }[parts.weekday]
  return { hour: Number(parts.hour), weekday: wd, dateKey: `${parts.year}-${parts.month}-${parts.day}` }
}

/** Qué tipos tocan en esta pasada (el cron pasa cada hora) */
export function dueKinds(clock, enabled = DEFAULT_AUTO) {
  return Object.entries(AUTO_KINDS)
    .filter(([k]) => enabled[k] === true)
    .filter(([, c]) => c.hour === null || (c.hour === clock.hour && (!c.weekday || c.weekday === clock.weekday)))
    .map(([k]) => k)
}

const addDays = (key, n) => { const d = new Date(`${key}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }

/** Quién debería recibir cada tipo ahora mismo (sin enviar nada) */
export async function candidatesFor(kind, center, { now = new Date(), crm = {}, db = serviceDb } = {}) {
  const tz = center.timezone || 'Europe/Madrid'
  const { dateKey } = localClock(now, tz)
  const c = enc(center.id)
  const sel = 'id,starts_at,ends_at,status,client:clients!inner(id,full_name,phone,whatsapp_opt_in,marketing_opt_in,archived),service:services(name,pre_instructions,post_instructions)'
  const dayRange = (key) => `starts_at=gte.${enc(zonedTime(key, 0, tz).toISOString())}&starts_at=lt.${enc(zonedTime(key, 24 * 60, tz).toISOString())}`
  const ok = (cl, marketing) => cl?.phone && !cl.archived && cl.whatsapp_opt_in && (!marketing || cl.marketing_opt_in)
  const brand = center.brand?.name || center.name

  if (kind === 'pre') {
    const rows = await db.select('appointments', `center_id=eq.${c}&status=in.(confirmed,pending)&${dayRange(addDays(dateKey, 1))}&select=${sel}`)
    return rows.filter((a) => ok(a.client) && a.service?.pre_instructions).map((a) => ({
      kind, client: a.client, appointmentId: a.id,
      params: [firstName(a.client.full_name), a.service.name, `${formatDateEs(a.starts_at, tz)} a las ${formatTimeEs(a.starts_at, tz)}`, a.service.pre_instructions],
      body: `Hola ${firstName(a.client.full_name)}, para tu cita de ${a.service.name} (${formatDateEs(a.starts_at, tz)} a las ${formatTimeEs(a.starts_at, tz)}): ${a.service.pre_instructions}`,
    }))
  }
  if (kind === 'post') {
    // Citas realizadas que acabaron en las últimas 4 horas
    const from = new Date(now.getTime() - 4 * 3600e3).toISOString()
    const rows = await db.select('appointments', `center_id=eq.${c}&status=eq.completed&ends_at=gte.${enc(from)}&ends_at=lte.${enc(now.toISOString())}&select=${sel}`)
    return rows.filter((a) => ok(a.client) && a.service?.post_instructions).map((a) => ({
      kind, client: a.client, appointmentId: a.id,
      params: [firstName(a.client.full_name), a.service.name, a.service.post_instructions],
      body: `Gracias por venir, ${firstName(a.client.full_name)}. Para tu ${a.service.name}: ${a.service.post_instructions}`,
    }))
  }
  if (kind === 'followup') {
    const days = Number(crm.followup_days || 2)
    const rows = await db.select('appointments', `center_id=eq.${c}&status=eq.completed&${dayRange(addDays(dateKey, -days))}&select=${sel}`)
    const seen = new Set()
    return rows.filter((a) => ok(a.client) && !seen.has(a.client.id) && seen.add(a.client.id)).map((a) => ({
      kind, client: a.client, appointmentId: a.id,
      params: [firstName(a.client.full_name), a.service?.name || 'tu tratamiento', brand],
      body: `Hola ${firstName(a.client.full_name)}, ¿qué tal después de tu ${a.service?.name || 'tratamiento'}? Cualquier duda, escríbenos. ${brand}`,
    }))
  }
  if (kind === 'birthday') {
    const md = dateKey.slice(5)
    const rows = await db.select('clients', `center_id=eq.${c}&archived=is.false&birth_date=not.is.null&marketing_opt_in=is.true&whatsapp_opt_in=is.true&phone=not.is.null&select=id,full_name,phone,birth_date,whatsapp_opt_in,marketing_opt_in,archived&limit=10000`)
    return rows.filter((cl) => String(cl.birth_date).slice(5) === md && ok(cl, true)).map((cl) => ({
      kind, client: cl, appointmentId: null,
      params: [firstName(cl.full_name), brand],
      body: `¡Feliz cumpleaños, ${firstName(cl.full_name)}! Todo el equipo de ${brand} te desea un día precioso.`,
    }))
  }
  if (kind === 'reactivation') {
    const days = Number(crm.inactive_days || 90)
    const before = new Date(now.getTime() - days * 86400e3).toISOString()
    const rows = await db.select('clients', `center_id=eq.${c}&archived=is.false&last_visit_at=lt.${enc(before)}&marketing_opt_in=is.true&whatsapp_opt_in=is.true&phone=not.is.null&order=last_visit_at.desc&limit=300&select=id,full_name,phone,whatsapp_opt_in,marketing_opt_in,archived`)
    if (!rows.length) return []
    const future = await db.select('appointments', `center_id=eq.${c}&status=in.(confirmed,pending)&starts_at=gte.${enc(now.toISOString())}&select=client_id&limit=5000`)
    const busy = new Set(future.map((a) => a.client_id))
    return rows.filter((cl) => ok(cl, true) && !busy.has(cl.id)).slice(0, REACTIVATION_PER_WEEK * 3).map((cl) => ({
      kind, client: cl, appointmentId: null,
      params: [firstName(cl.full_name), brand],
      body: `Hola ${firstName(cl.full_name)}, ¡hace tiempo que no te vemos en ${brand}! Si te apetece, te buscamos hueco cuando quieras.`,
    }))
  }
  return []
}

/** Quita a quien ya lo recibió (por cita, o por clienta en el periodo de cada tipo) */
async function notSentYet(kind, center, list, now, db) {
  if (!list.length) return []
  const since = { pre: 3, post: 2, followup: 10, birthday: 300, reactivation: 90 }[kind]
  const from = new Date(now.getTime() - since * 86400e3).toISOString()
  const sent = await db.select('messages', `center_id=eq.${enc(center.id)}&kind=eq.${kind}&direction=eq.out&created_at=gte.${enc(from)}&status=neq.failed&select=client_id,appointment_id&limit=10000`)
  const keys = new Set(sent.map((m) => (m.appointment_id && ['pre', 'post', 'followup'].includes(kind) ? `a:${m.appointment_id}` : `c:${m.client_id}`)))
  const out = list.filter((x) => !keys.has(x.appointmentId && ['pre', 'post', 'followup'].includes(kind) ? `a:${x.appointmentId}` : `c:${x.client.id}`))
  return kind === 'reactivation' ? out.slice(0, REACTIVATION_PER_WEEK) : out
}

/** Una pasada para una clínica: envía lo que toca a esta hora y lo deja anotado */
export async function runAutoMessages(center, { now = new Date(), db = serviceDb, send = sendTemplate, crm = {} } = {}) {
  const clock = localClock(now, center.timezone || 'Europe/Madrid')
  const kinds = dueKinds(clock, { ...DEFAULT_AUTO, ...(center.wa_auto || {}) })
  const result = {}
  for (const kind of kinds) {
    const list = await notSentYet(kind, center, await candidatesFor(kind, center, { now, crm, db }), now, db)
    result[kind] = { sent: 0, failed: 0 }
    for (const item of list) {
      const base = { center_id: center.id, client_id: item.client.id, appointment_id: item.appointmentId, direction: 'out', kind, phone: item.client.phone, body: item.body }
      try {
        const waId = await send({ phone: item.client.phone, template: templateFor(kind), params: item.params, phoneId: phoneIdFor(center) })
        await db.insert('messages', { ...base, wa_message_id: waId, status: 'sent' })
        result[kind].sent++
      } catch (err) {
        await db.insert('messages', { ...base, status: 'failed', error: err.message }).catch(() => {})
        result[kind].failed++
      }
    }
  }
  return result
}
