// POST /api/demo-ai — solo para la versión de prueba online (datos inventados en el navegador).
// Deja hablar con la IA a quien tenga el código de prueba (DEMO_AI_CODE), con límites para que
// nadie pueda usar la clave de Anthropic para otra cosa.
import { timingSafeEqual } from 'node:crypto'
import { TOOLS } from './_lib/ai.js'
import { ASSISTANT_TOOLS } from './_lib/assistant.js'
import { callClaude } from './_lib/ai.js'

const KINDS = { whatsapp: { tools: TOOLS, maxTokens: 1024 }, assistant: { tools: ASSISTANT_TOOLS, maxTokens: 2048 } }
const hits = new Map() // por IP, en esta instancia: máximo de peticiones por hora
const LIMIT = 150

const same = (a, b) => {
  const x = Buffer.from(String(a || '')), y = Buffer.from(String(b || ''))
  return x.length === y.length && timingSafeEqual(x, y)
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido' })
  const code = process.env.DEMO_AI_CODE
  if (!code || !process.env.ANTHROPIC_API_KEY) return res.status(503).json({ error: 'La IA de la versión de prueba no está activada.' })
  if (!same(req.headers['x-demo-code'], code)) return res.status(401).json({ error: 'Código de prueba incorrecto.' })

  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'x'
  const now = Date.now()
  const h = (hits.get(ip) || []).filter((t) => now - t < 3600e3)
  if (h.length >= LIMIT) return res.status(429).json({ error: 'Demasiadas preguntas seguidas. Prueba dentro de un rato.' })
  hits.set(ip, [...h, now])

  const { kind, system, messages } = req.body || {}
  const k = KINDS[kind]
  if (!k || !Array.isArray(system) || !Array.isArray(messages) || !messages.length || messages.length > 60) return res.status(400).json({ error: 'Petición no válida' })
  if (JSON.stringify(req.body).length > 400_000) return res.status(413).json({ error: 'Demasiado largo' })
  const sys = system.filter((b) => b?.type === 'text' && typeof b.text === 'string').map((b) => ({ type: 'text', text: b.text.slice(0, 60_000) }))

  try {
    const out = await callClaude({ system: sys, messages, tools: k.tools, maxTokens: k.maxTokens })
    return res.status(200).json({ content: out.content, stop_reason: out.stop_reason })
  } catch (err) {
    return res.status(502).json({ error: `La IA no ha respondido: ${err.message}` })
  }
}
