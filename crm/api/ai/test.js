// POST /api/ai/test  { centerId, clientId?, messages: [{ direction: 'in'|'out', body }] }
// Probar la IA desde Ajustes sin WhatsApp: mira la agenda de verdad pero no reserva, cambia ni cancela nada.
import { dbConfigured, enc, select, staffFromRequest, staffWorksIn } from '../_lib/db.js'
import { aiConfigured, runAssistant } from '../_lib/ai.js'

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido' })
  if (!dbConfigured()) return res.status(503).json({ error: 'Base de datos no configurada' })
  const staff = await staffFromRequest(req)
  if (!staff) return res.status(401).json({ error: 'Sesión caducada. Vuelve a entrar.' })
  if (staff.role !== 'admin') return res.status(403).json({ error: 'Solo administración puede probar la IA' })
  if (!aiConfigured()) return res.status(503).json({ error: 'Falta conectar la IA (la clave de Anthropic en Vercel).' })

  const { centerId, clientId, messages } = req.body || {}
  if (!centerId || !(await staffWorksIn(staff, centerId))) return res.status(404).json({ error: 'Clínica no encontrada' })
  const history = (Array.isArray(messages) ? messages : []).slice(-30)
    .map((m) => ({ direction: m.direction === 'out' ? 'out' : 'in', body: String(m.body || '').slice(0, 2000) }))
  if (!history.length || history[history.length - 1].direction !== 'in') return res.status(400).json({ error: 'Escribe un mensaje' })

  const [center] = await select('centers', `id=eq.${enc(centerId)}&select=*`)
  let client = null
  if (clientId) [client] = await select('clients', `id=eq.${enc(clientId)}&center_id=eq.${enc(centerId)}&select=id,full_name,phone`)

  try {
    const out = await runAssistant({ center, phone: client?.phone || null, client: client || null, history, dryRun: true })
    return res.status(200).json({ reply: out.reply, handoff: out.handoff, actions: out.actions })
  } catch (err) {
    console.error('ai/test', err)
    return res.status(502).json({ error: `La IA no ha respondido: ${err.message}` })
  }
}
