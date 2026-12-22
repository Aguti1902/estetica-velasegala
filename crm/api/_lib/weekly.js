// Resumen de cada lunes para gerencia: cómo ha ido la semana en cada clínica.
import { enc, rpc, serviceDb } from './db.js'
import { zonedTime } from './availability.js'
import { localClock } from './autoMessages.js'

const eur = (n) => new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(n || 0)
const addDays = (key, n) => { const d = new Date(`${key}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const change = (a, b) => (b ? `${a >= b ? '+' : '−'}${Math.abs(Math.round(((a - b) / b) * 100))} %` : '')

/** Lunes a domingo de la semana pasada (y la anterior, para comparar) */
export function lastWeek(now, tz = 'Europe/Madrid') {
  const { dateKey, weekday } = localClock(now, tz)
  const monday = addDays(dateKey, -(weekday - 1) - 7)
  return { from: monday, to: addDays(monday, 7), prevFrom: addDays(monday, -7) }
}

/** Cifras de una clínica entre dos días (AAAA-MM-DD, el último sin incluir) */
export async function weekFigures(center, from, to, { db = serviceDb, risk = rpc } = {}) {
  const tz = center.timezone || 'Europe/Madrid'
  const a = zonedTime(from, 0, tz).toISOString()
  const b = zonedTime(to, 0, tz).toISOString()
  const c = enc(center.id)
  const [pays, appts, clients, ratings] = await Promise.all([
    db.select('payments', `center_id=eq.${c}&paid_at=gte.${enc(a)}&paid_at=lt.${enc(b)}&method=neq.tarjeta_regalo&select=amount&limit=20000`),
    db.select('appointments', `center_id=eq.${c}&starts_at=gte.${enc(a)}&starts_at=lt.${enc(b)}&select=status,source,service:services(name)&limit=20000`),
    db.select('clients', `center_id=eq.${c}&created_at=gte.${enc(a)}&created_at=lt.${enc(b)}&select=id&limit=20000`),
    db.select('visit_ratings', `center_id=eq.${c}&created_at=gte.${enc(a)}&created_at=lt.${enc(b)}&select=rating&limit=20000`).catch(() => []),
  ])
  const done = appts.filter((x) => x.status === 'completed')
  const top = {}
  for (const x of done) if (x.service?.name) top[x.service.name] = (top[x.service.name] || 0) + 1
  const atRisk = await risk('clients_at_risk', { p_center: center.id, p_limit: 200 }).catch(() => [])
  return {
    billed: pays.reduce((t, p) => t + Number(p.amount), 0),
    visits: done.length,
    noShows: appts.filter((x) => x.status === 'no_show').length,
    cancelled: appts.filter((x) => x.status === 'cancelled').length,
    online: appts.filter((x) => ['web', 'whatsapp', 'booksy'].includes(x.source)).length,
    newClients: clients.length,
    rating: ratings.length ? ratings.reduce((t, r) => t + r.rating, 0) / ratings.length : null,
    ratings: ratings.length,
    atRisk: Array.isArray(atRisk) ? atRisk.length : 0,
    top: Object.entries(top).sort((x, y) => y[1] - x[1]).slice(0, 3),
  }
}

/** El correo: asunto, texto y HTML sencillo (se lee bien en el móvil) */
export function weeklyEmail({ week, clinics, crmUrl }) {
  const subject = `Resumen de la semana del ${week.from.split('-').reverse().join('/')}`
  const rows = clinics.map(({ name, now: n, prev: p }) => [
    `<h2 style="font:600 18px system-ui;margin:24px 0 8px">${name}</h2>`,
    '<table style="font:15px system-ui;border-collapse:collapse;width:100%">',
    ...[
      ['Cobrado', `${eur(n.billed)} <span style="color:#6f685f">${change(n.billed, p.billed)}</span>`],
      ['Visitas realizadas', `${n.visits} <span style="color:#6f685f">${change(n.visits, p.visits)}</span>`],
      ['Clientas nuevas', n.newClients],
      ['Reservas online (web, WhatsApp, Booksy)', n.online],
      ['No vinieron', n.noShows],
      ['Cancelaciones', n.cancelled],
      ['Nota media de las visitas', n.rating ? `${n.rating.toFixed(1).replace('.', ',')} / 5 (${n.ratings})` : '—'],
      ['Clientas en riesgo de perderse', n.atRisk],
      ['Lo más hecho', n.top.map(([s, k]) => `${s} (${k})`).join(', ') || '—'],
    ].map(([k, v]) => `<tr><td style="padding:6px 0;border-bottom:1px solid #eee;color:#6f685f">${k}</td><td style="padding:6px 0;border-bottom:1px solid #eee;text-align:right;font-weight:600">${v}</td></tr>`),
    '</table>',
  ].join('')).join('')
  const html = `<div style="max-width:560px;margin:0 auto;color:#1b1a18">${rows}<p style="font:14px system-ui;margin-top:24px"><a href="${crmUrl}/informes" style="color:#8b6a48">Ver los informes en el CRM</a></p></div>`
  const text = clinics.map(({ name, now: n }) => `${name}: ${eur(n.billed)} cobrado, ${n.visits} visitas, ${n.newClients} clientas nuevas, ${n.atRisk} en riesgo.`).join('\n')
  return { subject, html, text }
}

/** Envía con Resend (si está configurado) */
export async function sendEmail({ to, subject, html, text }) {
  const key = process.env.RESEND_API_KEY
  const from = process.env.RESEND_FROM || 'CRM <crm@esteticasegala.com>'
  if (!key || !to.length) return { skipped: true }
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to, subject, html, text }),
  })
  if (!r.ok) throw new Error(`Resend ${r.status}: ${(await r.text()).slice(0, 200)}`)
  return r.json()
}
