// POST /api/public/book — reserva desde la web de la clínica
// { clinic, service_id, starts_at, full_name, phone, email, notes, privacy: true, marketing, website (trampa para robots) }
// La cita entra en la agenda de esa clínica con origen «web» y la clienta recibe la confirmación por WhatsApp.
import { dbConfigured, enc, insert, select } from '../_lib/db.js'
import { freeSlots, pickRoom } from '../_lib/availability.js'
import { loadAppointmentFull, notifyAppointment } from '../_lib/notify.js'
import { activeRooms, bookableService, busyBetween, cors, dayBounds, loadBookableCenter, normalizePhone } from '../_lib/publicBooking.js'

const MAX_ACTIVE_WEB_BOOKINGS = 3

export default async function handler(req, res) {
  if (!dbConfigured()) return res.status(503).json({ error: 'Reserva online no disponible' })
  const body = req.body || {}
  const center = await loadBookableCenter(body.clinic || req.query.clinic)
  const origin = cors(req, res, center)
  if (req.method === 'OPTIONS') return res.status(204).end()
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido' })
  if (!origin) return res.status(403).json({ error: 'Reserva no permitida desde esta web' })
  if (!center || !center.booking_enabled) return res.status(404).json({ error: 'Esta clínica no tiene reserva online' })

  // Trampa para robots: un campo oculto que una persona nunca rellena
  if (body.website) return res.status(200).json({ ok: true })

  const fullName = String(body.full_name || '').trim().replace(/\s+/g, ' ')
  const phone = normalizePhone(body.phone)
  const email = String(body.email || '').trim().toLowerCase() || null
  if (fullName.length < 3 || fullName.length > 120) return res.status(400).json({ error: 'Escribe tu nombre y apellidos' })
  if (!phone) return res.status(400).json({ error: 'Revisa el teléfono' })
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).json({ error: 'Revisa el email' })
  if (body.privacy !== true) return res.status(400).json({ error: 'Tienes que aceptar la política de privacidad' })

  const service = await bookableService(center.id, body.service_id)
  if (!service) return res.status(404).json({ error: 'Ese tratamiento no se puede reservar online' })
  const start = new Date(body.starts_at)
  if (Number.isNaN(start.getTime())) return res.status(400).json({ error: 'Hora no válida' })

  // La hora tiene que seguir libre ahora mismo
  const tz = center.timezone || 'Europe/Madrid'
  const dateKey = new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(start)
  const { from, to } = dayBounds(dateKey)
  const [roomIds, busy] = await Promise.all([activeRooms(center.id), busyBetween(center.id, from, to)])
  const slots = freeSlots({ date: dateKey, openingHours: center.opening_hours, duration: service.duration_min, roomIds, machineId: service.machine_id, busy, rules: center.booking_rules, tz })
  if (!slots.some((s) => s.getTime() === start.getTime())) {
    return res.status(409).json({ error: 'Esa hora ya no está libre. Elige otra, por favor.' })
  }

  // Clienta de esta clínica por su teléfono; si no existe, se crea
  let [client] = await select('clients', `center_id=eq.${enc(center.id)}&phone=eq.${enc(phone)}&archived=is.false&select=id,full_name,email,whatsapp_opt_in`)
  if (!client) {
    ;[client] = await insert('clients', {
      center_id: center.id, full_name: fullName, phone, email, source: 'web',
      whatsapp_opt_in: true, marketing_opt_in: body.marketing === true, privacy_accepted_at: new Date().toISOString(),
    })
  }

  // Límite de reservas web activas por teléfono
  const active = await select('appointments',
    `center_id=eq.${enc(center.id)}&client_id=eq.${enc(client.id)}&source=eq.web&status=in.(confirmed,pending)&starts_at=gt.${enc(new Date().toISOString())}&select=id`)
  if (active.length >= MAX_ACTIVE_WEB_BOOKINGS) {
    return res.status(429).json({ error: 'Ya tienes varias citas reservadas. Si necesitas otra, llámanos o escríbenos por WhatsApp.' })
  }

  const roomId = pickRoom({ start, duration: service.duration_min, roomIds, busy })
  const end = new Date(start.getTime() + service.duration_min * 60000)
  const notes = String(body.notes || '').trim().slice(0, 500)
  let appt
  try {
    ;[appt] = await insert('appointments', {
      center_id: center.id, client_id: client.id, service_id: service.id, room_id: roomId, machine_id: service.machine_id,
      starts_at: start.toISOString(), ends_at: end.toISOString(), price: service.price, status: 'confirmed', source: 'web',
      notes: notes ? `Desde la web: ${notes}` : 'Reservada desde la web',
    })
  } catch (err) {
    // Si otra persona ha reservado a la vez, la base de datos lo impide
    if (err.code === '23P01' || /bloqueo|solap|overlap|exclusion/i.test(err.message)) {
      return res.status(409).json({ error: 'Esa hora ya no está libre. Elige otra, por favor.' })
    }
    console.error('public/book', err)
    return res.status(500).json({ error: 'No se ha podido reservar. Llámanos y te la buscamos.' })
  }

  // Confirmación por WhatsApp (si falla, la cita ya está hecha)
  let whatsapp = false
  try {
    const full = await loadAppointmentFull(appt.id)
    whatsapp = (await notifyAppointment(full, 'confirmation')).sent
  } catch (err) { console.error('public/book notify', err) }

  return res.status(201).json({
    ok: true,
    appointment: { starts_at: appt.starts_at, ends_at: appt.ends_at, service: service.name },
    clinic: { name: center.brand?.name || center.name, place: center.name, address: center.address, phone: center.phone },
    whatsapp,
  })
}
