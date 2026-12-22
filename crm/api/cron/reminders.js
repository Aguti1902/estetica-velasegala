// GET /api/cron/reminders — lo lanza Vercel Cron cada hora.
// Envía el recordatorio de cada cita: 24 h antes, o 6 h antes si se reservó con menos de 24 h.
import { dbConfigured, enc, select, update } from '../_lib/db.js'
import { loadAppointmentFull, notifyAppointment } from '../_lib/notify.js'
import { reminderDue, reminderWindow } from '../_lib/reminders.js'

export default async function handler(req, res) {
  // Vercel firma las llamadas del cron con CRON_SECRET
  if (!process.env.CRON_SECRET || req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) {
    return res.status(401).json({ error: 'No autorizado' })
  }
  if (!dbConfigured()) return res.status(503).json({ error: 'Base de datos no configurada' })
  // Sin WhatsApp conectado no marcamos nada: así, cuando se conecte, los recordatorios salen
  if (!process.env.WHATSAPP_TOKEN) return res.status(200).json({ skipped: 'WhatsApp no conectado' })

  const now = new Date()
  const { from, to } = reminderWindow(now)

  const candidates = await select(
    'appointments',
    [
      // solo clientas con teléfono y que aceptan avisos
      'select=id,starts_at,created_at,status,reminder_sent_at,client:clients!inner(phone,whatsapp_opt_in)',
      'client.phone=not.is.null',
      'client.whatsapp_opt_in=is.true',
      'status=in.(confirmed,pending)',
      'reminder_sent_at=is.null',
      `starts_at=gt.${enc(from.toISOString())}`,
      `starts_at=lte.${enc(to.toISOString())}`,
      'limit=500',
    ].join('&'),
  )

  const due = candidates.filter((a) => reminderDue(a, now))
  const results = { checked: candidates.length, due: due.length, sent: 0, skipped: 0, failed: 0 }
  for (const { id } of due) {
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
