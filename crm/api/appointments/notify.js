// POST /api/appointments/notify  { appointmentId, kind: 'confirmation' | 'reminder' }
// Lo llama la agenda al crear una cita (o recepción para reenviar el aviso).
import { dbConfigured, staffWorksIn, staffFromRequest } from '../_lib/db.js'
import { loadAppointmentFull, notifyAppointment } from '../_lib/notify.js'

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido' })
  if (!dbConfigured()) return res.status(503).json({ error: 'Base de datos no configurada' })

  const staff = await staffFromRequest(req)
  if (!staff) return res.status(401).json({ error: 'Sesión caducada. Vuelve a entrar.' })

  const { appointmentId, kind = 'confirmation' } = req.body || {}
  if (!appointmentId || !['confirmation', 'reminder'].includes(kind)) {
    return res.status(400).json({ error: 'Faltan datos' })
  }

  try {
    const appt = await loadAppointmentFull(appointmentId)
    if (!appt || !(await staffWorksIn(staff, appt.center_id))) return res.status(404).json({ error: 'No encuentro la cita' })
    const result = await notifyAppointment(appt, kind)
    return res.status(200).json(result)
  } catch (err) {
    console.error('notify', err)
    return res.status(500).json({ error: 'No se ha podido enviar el aviso' })
  }
}
