// GET /api/cron/messages — lo lanza Vercel Cron cada hora.
// Envía solos los mensajes que tocan a esta hora en cada clínica (indicaciones, cuidados,
// seguimiento, cumpleaños y reactivación). El recordatorio de la cita va en /api/cron/reminders.
import { dbConfigured, enc, select } from '../_lib/db.js'
import { runAutoMessages } from '../_lib/autoMessages.js'
import { phoneIdFor } from '../_lib/whatsapp.js'

export default async function handler(req, res) {
  if (!process.env.CRON_SECRET || req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) {
    return res.status(401).json({ error: 'No autorizado' })
  }
  if (!dbConfigured()) return res.status(503).json({ error: 'Base de datos no configurada' })
  if (!process.env.WHATSAPP_TOKEN) return res.status(200).json({ skipped: 'WhatsApp no conectado' })

  const centers = await select('centers', 'active=is.true&select=*')
  const out = {}
  for (const center of centers) {
    if (!phoneIdFor(center)) { out[center.name] = 'sin número de WhatsApp'; continue }
    const settings = await select('app_settings', `key=eq.crm&or=(center_id.is.null,center_id.eq.${enc(center.id)})&select=center_id,value`)
    const crm = Object.assign({}, ...settings.sort((a, b) => (a.center_id ? 1 : 0) - (b.center_id ? 1 : 0)).map((r) => r.value || {}))
    try {
      out[center.name] = await runAutoMessages(center, { crm })
    } catch (err) {
      console.error('cron messages', center.name, err)
      out[center.name] = { error: err.message }
    }
  }
  return res.status(200).json(out)
}
