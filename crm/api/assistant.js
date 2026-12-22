// POST /api/assistant  { centerId, messages: [{ role: 'user'|'assistant', content }] }
// El asistente del CRM. Actúa con el token de la persona: solo ve y hace lo que ella puede.
import { dbConfigured, enc, select, staffFromRequest, staffWorksIn } from './_lib/db.js'
import { aiConfigured } from './_lib/ai.js'
import { runCrmAssistant } from './_lib/assistant.js'
import { tokenFromRequest, userDb } from './_lib/userDb.js'

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido' })
  if (!dbConfigured()) return res.status(503).json({ error: 'Base de datos no configurada' })
  const staff = await staffFromRequest(req)
  if (!staff) return res.status(401).json({ error: 'Sesión caducada. Vuelve a entrar.' })
  if (!aiConfigured()) return res.status(503).json({ error: 'Falta conectar la IA (la clave de Anthropic en Vercel).' })

  const { centerId, messages, voice, screen } = req.body || {}
  if (!centerId || !(await staffWorksIn(staff, centerId))) return res.status(404).json({ error: 'Clínica no encontrada' })
  const history = (Array.isArray(messages) ? messages : []).slice(-24)
    .map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '').slice(0, 6000) }))
  if (!history.length || history[history.length - 1].role !== 'user') return res.status(400).json({ error: 'Escribe una pregunta' })

  const [center] = await select('centers', `id=eq.${enc(centerId)}&select=*`)
  try {
    const out = await runCrmAssistant({ db: userDb(tokenFromRequest(req)), center, staff, history, voice: voice === true, screen: typeof screen === 'string' ? screen : null })
    return res.status(200).json(out)
  } catch (err) {
    console.error('assistant', err)
    return res.status(502).json({ error: `El asistente no ha respondido: ${err.message}` })
  }
}
