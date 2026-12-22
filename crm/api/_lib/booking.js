// Comprobar huecos y reservar: lo comparten la reserva web y la IA de WhatsApp
import { freeSlots, pickRoom } from './availability.js'
import { activeRooms, busyBetween, dayBounds } from './publicBooking.js'
import { serviceDb } from './db.js'

export const tzOf = (center) => center?.timezone || 'Europe/Madrid'

/** «AAAA-MM-DD» de un instante en hora de la clínica */
export const dateKeyIn = (date, tz = 'Europe/Madrid') => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date(date))

/** Huecos libres de un día. ignoreAppointmentId: la cita que se está cambiando no se cuenta como ocupada */
export async function slotsForDay(center, service, dateKey, { ignoreAppointmentId = null, now = new Date(), rules = center.booking_rules, db = serviceDb } = {}) {
  const { from, to } = dayBounds(dateKey)
  const [roomIds, all] = await Promise.all([activeRooms(center.id, db), busyBetween(center.id, from, to, db)])
  const busy = ignoreAppointmentId ? all.filter((b) => b.id !== ignoreAppointmentId) : all
  const slots = freeSlots({
    date: dateKey, openingHours: center.opening_hours, duration: service.duration_min, roomIds,
    machineId: service.machine_id, busy, rules, tz: tzOf(center), now,
  })
  return { slots, roomIds, busy }
}

/** ¿Sigue libre esta hora? Devuelve la cabina a usar o null */
export async function freeRoomAt(center, service, start, opts = {}) {
  const { slots, roomIds, busy } = await slotsForDay(center, service, dateKeyIn(start, tzOf(center)), opts)
  if (!slots.some((s) => s.getTime() === start.getTime())) return null
  return pickRoom({ start, duration: service.duration_min, roomIds, busy })
}

/** La base de datos impide solapes: este es el error que da si alguien ha reservado a la vez */
export const isOverlapError = (err) => err?.code === '23P01' || /bloqueo|solap|overlap|exclusion/i.test(err?.message || '')

/** Reglas para el equipo: puede reservar con poca antelación y más lejos que la web */
export const staffRules = (center) => ({ ...(center.booking_rules || {}), min_notice_minutes: 0, max_days_ahead: 730 })
