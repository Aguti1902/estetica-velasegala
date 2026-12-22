// Piezas comunes de la reserva online (las usan las webs de las clínicas, sin iniciar sesión)
import { enc, select, serviceDb } from './db.js'

/** Orígenes que pueden llamar: la web de cada clínica y los de PUBLIC_BOOKING_ORIGINS */
export function allowedOrigin(origin, center) {
  if (!origin) return null
  const list = new Set((process.env.PUBLIC_BOOKING_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean))
  if (center?.website) {
    try {
      const u = new URL(center.website)
      list.add(u.origin)
      // con y sin «www.»
      const host = u.hostname.startsWith('www.') ? u.hostname.slice(4) : `www.${u.hostname}`
      list.add(`${u.protocol}//${host}`)
    } catch { /* web mal escrita */ }
  }
  if (/^http:\/\/localhost(:\d+)?$/.test(origin) && process.env.VERCEL_ENV !== 'production') return origin
  return list.has(origin) ? origin : null
}

export function cors(req, res, center) {
  const origin = allowedOrigin(req.headers.origin, center)
  if (origin) {
    res.setHeader('Access-Control-Allow-Origin', origin)
    res.setHeader('Vary', 'Origin')
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
    res.setHeader('Access-Control-Max-Age', '86400')
  }
  return origin
}

/** Clínica por su identificador (segala, vela). Solo si tiene la reserva online activa. */
export async function loadBookableCenter(slug) {
  if (!/^[a-z0-9-]{2,40}$/.test(String(slug || ''))) return null
  const [c] = await select('centers',
    `slug=eq.${enc(slug)}&active=is.true&select=id,slug,name,brand,website,phone,address,timezone,opening_hours,booking_enabled,booking_rules,wa_phone_id`)
  return c || null
}

/** Citas y bloqueos de la clínica entre dos instantes */
export async function busyBetween(centerId, from, to, db = serviceDb) {
  const range = `starts_at=lt.${enc(to.toISOString())}&ends_at=gt.${enc(from.toISOString())}`
  const [appts, blocks] = await Promise.all([
    db.select('appointments', `center_id=eq.${enc(centerId)}&status=not.in.(cancelled,no_show)&${range}&select=id,starts_at,ends_at,room_id,machine_id`),
    db.select('time_blocks', `center_id=eq.${enc(centerId)}&${range}&select=starts_at,ends_at,room_id,machine_id,staff_id`),
  ])
  return [
    ...appts.map((a) => ({ id: a.id, start: a.starts_at, end: a.ends_at, room_id: a.room_id, machine_id: a.machine_id })),
    ...blocks.map((b) => ({
      start: b.starts_at, end: b.ends_at, room_id: b.room_id, machine_id: b.machine_id,
      wholeCenter: !b.room_id && !b.machine_id && !b.staff_id,
    })),
  ]
}

export async function activeRooms(centerId, db = serviceDb) {
  const rows = await db.select('rooms', `center_id=eq.${enc(centerId)}&active=is.true&select=id&order=sort_order,name`)
  return rows.map((r) => r.id)
}

export async function bookableService(centerId, serviceId) {
  if (!/^[0-9a-f-]{36}$/i.test(String(serviceId || ''))) return null
  const [s] = await select('services',
    `id=eq.${enc(serviceId)}&center_id=eq.${enc(centerId)}&active=is.true&online_booking=is.true&select=id,name,duration_min,price,machine_id,area,category`)
  return s || null
}

/** Teléfono español a formato internacional: "600 11 12 22" → "+34600111222" */
export function normalizePhone(raw) {
  if (!raw) return null
  let s = String(raw).replace(/[^\d+]/g, '')
  if (s.startsWith('00')) s = '+' + s.slice(2)
  if (!s.startsWith('+')) {
    if (s.length === 9) s = '+34' + s
    else if (s.startsWith('34') && s.length === 11) s = '+' + s
    else s = '+' + s
  }
  return /^\+\d{8,15}$/.test(s) ? s : null
}

/** Inicio y fin de un día en hora de la clínica, con margen */
export function dayBounds(dateKey) {
  const start = new Date(`${dateKey}T00:00:00Z`)
  return { from: new Date(start.getTime() - 3 * 3600e3), to: new Date(start.getTime() + 27 * 3600e3) }
}

export const isDateKey = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''))
