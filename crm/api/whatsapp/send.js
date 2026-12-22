// POST /api/whatsapp/send  { clientId, text } o { phone, centerId, text } — responder desde la bandeja del CRM
// (a una clienta o a un número que todavía no tiene ficha).
// WhatsApp solo deja enviar texto libre si la clienta ha escrito en las últimas 24 h.
import { dbConfigured, enc, insert, select, staffFromRequest, staffWorksIn } from '../_lib/db.js'
import { phoneIdFor, sendText, whatsappConfigured } from '../_lib/whatsapp.js'
import { pauseAiForStaff } from '../_lib/aiReply.js'

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido' })
  if (!dbConfigured()) return res.status(503).json({ error: 'Base de datos no configurada' })
  const staff = await staffFromRequest(req)
  if (!staff) return res.status(401).json({ error: 'Sesión caducada. Vuelve a entrar.' })

  const { clientId, phone, centerId, text } = req.body || {}
  const body = String(text || '').trim()
  if ((!clientId && !(phone && centerId)) || !body) return res.status(400).json({ error: 'Faltan datos' })
  if (body.length > 4000) return res.status(400).json({ error: 'El mensaje es demasiado largo' })

  let client
  if (clientId) {
    ;[client] = await select('clients', `id=eq.${enc(clientId)}&select=id,phone,center_id,center:centers(id,wa_phone_id,ai_settings)`)
  } else {
    // Número sin ficha: tiene que haber escrito a esta clínica
    const [center] = await select('centers', `id=eq.${enc(centerId)}&select=id,wa_phone_id,ai_settings`)
    client = center && { id: null, phone: String(phone), center_id: center.id, center }
  }
  if (!client || !(await staffWorksIn(staff, client.center_id))) return res.status(404).json({ error: 'No encuentro a la clienta' })
  if (!client.phone) return res.status(400).json({ error: 'La clienta no tiene teléfono' })
  if (!whatsappConfigured(client.center)) return res.status(503).json({ error: 'El WhatsApp de esta clínica todavía no está conectado' })

  // WhatsApp solo deja escribir libremente si ha escrito en las últimas 24 h (a esta clínica, desde este número)
  const since = new Date(Date.now() - 24 * 3600e3).toISOString()
  const lastIn = await select('messages', `center_id=eq.${enc(client.center_id)}&phone=eq.${enc(client.phone)}&direction=eq.in&created_at=gte.${enc(since)}&select=id&limit=1`)
  if (!lastIn.length) {
    return res.status(409).json({ error: 'Han pasado más de 24 h desde su último mensaje. Escríbele desde «Abrir en WhatsApp».' })
  }

  const base = { center_id: client.center_id, client_id: client.id, direction: 'out', kind: 'free', phone: client.phone, body, sent_by: staff.id }
  try {
    const waId = await sendText({ phone: client.phone, text: body, phoneId: phoneIdFor(client.center) })
    await insert('messages', { ...base, wa_message_id: waId, status: 'sent' })
    // Recepción ha tomado la conversación: la IA no contesta durante unas horas
    await pauseAiForStaff(client.center, client.phone).catch((err) => console.error('pause ai', err))
    return res.status(200).json({ sent: true })
  } catch (err) {
    await insert('messages', { ...base, status: 'failed', error: err.message }).catch(() => {})
    return res.status(502).json({ error: `WhatsApp no ha aceptado el mensaje: ${err.message}` })
  }
}
