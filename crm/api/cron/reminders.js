// GET /api/cron/reminders — lo lanza Vercel Cron cada hora.
// Envía el recordatorio a las citas que empiezan dentro de las próximas REMINDER_HOURS horas.
import { dbConfigured, enc, select, update } from '../_lib/db.js'
import { loadAppointmentFull, notifyAppointment } from '../_lib/notify.js'
import { reminderWindow } from '../_lib/reminders.js'
import { whatsappConfigured } from '../_lib/whatsapp.js'

export default async function handler(req, res) {
  // Vercel firma las llamadas del cron con CRON_SECRET
  if (!process.env.CRON_SECRET || req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) {
    return res.status(401).json({ error: 'No autorizado' })
  }
  if (!dbConfigured()) return res.status(503).json({ error: 'Base de datos no configurada' })
  // Sin WhatsApp conectado no marcamos nada: así, cuando se conecte, los recordatorios salen
  if (!whatsappConfigured()) return res.status(200).json({ skipped: 'WhatsApp no conectado' })

  const hours = Number(process.env.REMINDER_HOURS || 24)
  const { from, to, createdBefore } = reminderWindow(new Date(), hours)

  const candidates = await select(
    'appointments',
    [
      // solo clientas con teléfono y que aceptan avisos
      'select=id,client:clients!inner(phone,whatsapp_opt_in)',
      'client.phone=not.is.null',
      'client.whatsapp_opt_in=is.true',
      'status=in.(confirmed,pending)',
      'reminder_sent_at=is.null',
      `starts_at=gt.${enc(from.toISOString())}`,
      `starts_at=lte.${enc(to.toISOString())}`,
      `created_at=lt.${enc(createdBefore.toISOString())}`,
      'limit=200',
    ].join('&'),
  )

  const results = { checked: candidates.length, sent: 0, skipped: 0, failed: 0 }
  for (const { id } of candidates) {
    // Reservamos la cita antes de enviar para no mandar dos recordatorios si el cron se solapa
    const claimed = await update('appointments', `id=eq.${enc(id)}&reminder_sent_at=is.null`, {
      reminder_sent_at: new Date().toISOString(),
    })
    if (!claimed.length) continue
    const appt = await loadAppointmentFull(id)
    const r = await notifyAppointment(appt, 'reminder')
    if (r.sent) results.sent++
    else if (r.reason?.includes('teléfono') || r.reason?.includes('no quiere')) results.skipped++
    else results.failed++
  }
  return res.status(200).json(results)
}
