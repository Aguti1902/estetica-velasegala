// GET /api/public/slots?clinic=vela&service=<id>&date=2026-12-15 — horas libres de un día
import { dbConfigured } from '../_lib/db.js'
import { freeSlots } from '../_lib/availability.js'
import { activeRooms, bookableService, busyBetween, cors, dayBounds, isDateKey, loadBookableCenter } from '../_lib/publicBooking.js'

export default async function handler(req, res) {
  if (!dbConfigured()) return res.status(503).json({ error: 'Reserva online no disponible' })
  const center = await loadBookableCenter(req.query.clinic)
  cors(req, res, center)
  if (req.method === 'OPTIONS') return res.status(204).end()
  if (req.method !== 'GET') return res.status(405).json({ error: 'Método no permitido' })
  if (!center || !center.booking_enabled) return res.status(404).json({ error: 'Esta clínica no tiene reserva online' })
  if (!isDateKey(req.query.date)) return res.status(400).json({ error: 'Fecha no válida' })

  const service = await bookableService(center.id, req.query.service)
  if (!service) return res.status(404).json({ error: 'Ese tratamiento no se puede reservar online' })

  const { from, to } = dayBounds(req.query.date)
  const [roomIds, busy] = await Promise.all([activeRooms(center.id), busyBetween(center.id, from, to)])
  const slots = freeSlots({
    date: req.query.date,
    openingHours: center.opening_hours,
    duration: service.duration_min,
    roomIds,
    machineId: service.machine_id,
    busy,
    rules: center.booking_rules,
    tz: center.timezone || 'Europe/Madrid',
  })
  res.setHeader('Cache-Control', 'no-store')
  return res.status(200).json({ date: req.query.date, slots: slots.map((d) => d.toISOString()) })
}
