// GET /api/public/clinic?clinic=vela — datos de la clínica y tratamientos que se pueden reservar online
import { dbConfigured, enc, select } from '../_lib/db.js'
import { cors, loadBookableCenter } from '../_lib/publicBooking.js'

export default async function handler(req, res) {
  if (!dbConfigured()) return res.status(503).json({ error: 'Reserva online no disponible' })
  const center = await loadBookableCenter(req.query.clinic)
  cors(req, res, center)
  if (req.method === 'OPTIONS') return res.status(204).end()
  if (req.method !== 'GET') return res.status(405).json({ error: 'Método no permitido' })
  if (!center || !center.booking_enabled) return res.status(404).json({ error: 'Esta clínica no tiene reserva online' })

  const services = await select('services',
    `center_id=eq.${enc(center.id)}&active=is.true&online_booking=is.true&select=id,name,area,category,duration_min,price,online_description&order=area,category,name`)
  res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=300')
  return res.status(200).json({
    name: center.brand?.name || center.name,
    place: center.name,
    phone: center.phone,
    address: center.address,
    rules: center.booking_rules,
    // días que abre (1 = lunes … 7 = domingo)
    open_days: Object.entries(center.opening_hours || {}).filter(([, r]) => r?.length).map(([d]) => Number(d)),
    services: services.map((s) => ({
      id: s.id, name: s.name, area: s.area, category: s.category, duration: s.duration_min,
      price: s.price, description: s.online_description,
    })),
  })
}
