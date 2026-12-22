// POST /api/tts  { text } → audio (mp3) con la voz de Alba en ElevenLabs.
// Si no está configurado (ELEVENLABS_API_KEY y ELEVENLABS_VOICE_ID), responde 503 y el CRM usa la voz del navegador.
// Solo para el equipo (o, en la versión de prueba online, con el código de prueba).
import { timingSafeEqual } from 'node:crypto'
import { dbConfigured, staffFromRequest } from './_lib/db.js'

const hits = new Map()
const same = (a, b) => {
  const x = Buffer.from(String(a || '')), y = Buffer.from(String(b || ''))
  return x.length > 0 && x.length === y.length && timingSafeEqual(x, y)
}

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido' })
  const key = process.env.ELEVENLABS_API_KEY
  const voice = process.env.ELEVENLABS_VOICE_ID
  if (!key || !voice) return res.status(503).json({ error: 'La voz de Alba no está configurada' })

  // ¿Quién lo pide?
  const demo = process.env.VITE_DEMO === '1'
  if (demo) {
    if (!same(req.headers['x-demo-code'], process.env.DEMO_AI_CODE)) return res.status(401).json({ error: 'Código de prueba incorrecto' })
  } else {
    if (!dbConfigured() || !(await staffFromRequest(req))) return res.status(401).json({ error: 'Sesión caducada' })
  }

  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'x'
  const now = Date.now()
  const h = (hits.get(ip) || []).filter((t) => now - t < 3600e3)
  if (h.length >= 200) return res.status(429).json({ error: 'Demasiadas peticiones' })
  hits.set(ip, [...h, now])

  const text = String(req.body?.text || '').trim().slice(0, 1500)
  if (!text) return res.status(400).json({ error: 'Sin texto' })

  const model = process.env.ELEVENLABS_MODEL || 'eleven_flash_v2_5'
  const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voice)}?output_format=mp3_44100_64`, {
    method: 'POST',
    headers: { 'xi-api-key': key, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
    body: JSON.stringify({
      text,
      model_id: model,
      voice_settings: { stability: 0.5, similarity_boost: 0.8, style: 0.2, use_speaker_boost: true },
      ...(/flash|turbo/.test(model) ? { language_code: 'es' } : {}),
    }),
  })
  if (!r.ok) {
    const err = await r.text().catch(() => '')
    console.error('elevenlabs', r.status, err.slice(0, 300))
    return res.status(502).json({ error: 'La voz de Alba no ha respondido' })
  }
  const audio = Buffer.from(await r.arrayBuffer())
  res.setHeader('Content-Type', 'audio/mpeg')
  res.setHeader('Cache-Control', 'no-store')
  return res.status(200).send(audio)
}
