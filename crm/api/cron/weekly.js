// GET /api/cron/weekly — lo lanza Vercel Cron los lunes por la mañana.
// Manda a gerencia y administración un resumen de la semana pasada de sus clínicas.
// Necesita RESEND_API_KEY (y RESEND_FROM con un remitente verificado); si no está, no envía nada.
import { dbConfigured, select } from '../_lib/db.js'
import { lastWeek, sendEmail, weekFigures, weeklyEmail } from '../_lib/weekly.js'

export default async function handler(req, res) {
  if (!process.env.CRON_SECRET || req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) {
    return res.status(401).json({ error: 'No autorizado' })
  }
  if (!dbConfigured()) return res.status(503).json({ error: 'Base de datos no configurada' })
  if (!process.env.RESEND_API_KEY) return res.status(200).json({ skipped: 'Falta RESEND_API_KEY' })

  const now = new Date()
  const week = lastWeek(now)
  const centers = await select('centers', 'active=is.true&select=*&order=name')
  const figures = {}
  for (const c of centers) {
    figures[c.id] = { name: c.brand?.name ? `${c.brand.name} · ${c.name}` : c.name, now: await weekFigures(c, week.from, week.to), prev: await weekFigures(c, week.prevFrom, week.from) }
  }
  // A cada persona, las clínicas en las que trabaja (gerencia: todas)
  const staff = await select('staff', 'active=is.true&role=eq.admin&email=not.is.null&select=id,email,is_manager,staff_centers(center_id)')
  const crmUrl = process.env.CRM_URL || 'https://crm.esteticasegala.com'
  const out = []
  for (const p of staff) {
    const mine = centers.filter((c) => p.is_manager || (p.staff_centers || []).some((x) => x.center_id === c.id)).map((c) => figures[c.id])
    if (!mine.length) continue
    try {
      await sendEmail({ to: [p.email], ...weeklyEmail({ week, clinics: mine, crmUrl }) })
      out.push({ to: p.email, ok: true })
    } catch (err) {
      console.error('weekly', p.email, err)
      out.push({ to: p.email, error: err.message })
    }
  }
  return res.status(200).json({ week, sent: out })
}
