// POST /api/whatsapp/send  { clientId, text } — responder a una clienta desde la bandeja del CRM.
// WhatsApp solo deja enviar texto libre si la clienta ha escrito en las últimas 24 h.
import { dbConfigured, enc, insert, select, staffFromRequest, staffWorksIn } from '../_lib/db.js'
import { phoneIdFor, sendText, whatsappConfigured } from '../_lib/whatsapp.js'

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido' })
  if (!dbConfigured()) return res.status(503).json({ error: 'Base de datos no configurada' })
  const staff = await staffFromRequest(req)
  if (!staff) return res.status(401).json({ error: 'Sesión caducada. Vuelve a entrar.' })

  const { clientId, text } = req.body || {}
  const body = String(text || '').trim()
  if (!clientId || !body) return res.status(400).json({ error: 'Faltan datos' })
  if (body.length > 4000) return res.status(400).json({ error: 'El mensaje es demasiado largo' })

  const [client] = await select('clients', `id=eq.${enc(clientId)}&select=id,phone,center_id,center:centers(wa_phone_id)`)
  if (!client || !(await staffWorksIn(staff, client.center_id))) return res.status(404).json({ error: 'No encuentro a la clienta' })
  if (!client.phone) return res.status(400).json({ error: 'La clienta no tiene teléfono' })
  if (!whatsappConfigured(client.center)) return res.status(503).json({ error: 'El WhatsApp de esta clínica todavía no está conectado' })

  const since = new Date(Date.now() - 24 * 3600e3).toISOString()
  const lastIn = await select('messages', `client_id=eq.${enc(clientId)}&direction=eq.in&created_at=gte.${enc(since)}&select=id&limit=1`)
  if (!lastIn.length) {
    return res.status(409).json({ error: 'Han pasado más de 24 h desde su último mensaje. Escríbele desde «Abrir en WhatsApp».' })
  }

  const base = { center_id: client.center_id, client_id: client.id, direction: 'out', kind: 'free', phone: client.phone, body, sent_by: staff.id }
  try {
    const waId = await sendText({ phone: client.phone, text: body, phoneId: phoneIdFor(client.center) })
    await insert('messages', { ...base, wa_message_id: waId, status: 'sent' })
    return res.status(200).json({ sent: true })
  } catch (err) {
    await insert('messages', { ...base, status: 'failed', error: err.message }).catch(() => {})
    return res.status(502).json({ error: `WhatsApp no ha aceptado el mensaje: ${err.message}` })
  }
}
