// Valoración de la visita por WhatsApp: tras el mensaje de seguimiento, la clienta contesta del 1 al 5.
// 4 o 5 → se le pide una reseña en Google (si la clínica tiene el enlace puesto).
// 3 o menos → la conversación pasa a recepción para que la llamen, y no se le pide reseña.
import { enc, serviceDb } from './db.js'
import { firstName } from './templates.js'
import { phoneIdFor, sendText } from './whatsapp.js'

const WORDS = { uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, un: 1 }

/** «5», «4/5», «un 4», «⭐⭐⭐⭐⭐», «cinco estrellas» → número; cualquier otra cosa → null */
export function parseRating(text) {
  const t = String(text || '').trim().toLowerCase().replace(/[!.¡]+$/g, '').trim()
  if (!t || t.length > 40) return null
  const stars = (t.match(/⭐|★/g) || []).length
  if (stars >= 1 && stars <= 5 && t.replace(/⭐|★|\s|\ufe0f/g, '') === '') return stars
  const m = t.match(/^(?:un |una |le doy un |le pongo un |pongo un )?([1-5]|uno|una|dos|tres|cuatro|cinco)(?:\s*(?:\/\s*5|de 5|sobre 5|estrellas?|⭐+|★+))?$/)
  if (!m) return null
  return /^\d$/.test(m[1]) ? Number(m[1]) : WORDS[m[1]]
}

/** Si el mensaje es la respuesta a la valoración, la guarda y contesta. Devuelve true si lo ha atendido. */
export async function handleRating({ center, phone, client, text, now = new Date(), db = serviceDb, send = sendText }) {
  if (!client) return false
  const rating = parseRating(text)
  if (!rating) return false
  const since = new Date(now.getTime() - 4 * 86400e3).toISOString()
  const [ask] = await db.select('messages', `center_id=eq.${enc(center.id)}&client_id=eq.${enc(client.id)}&kind=eq.followup&direction=eq.out&created_at=gte.${enc(since)}&order=created_at.desc&limit=1&select=appointment_id,created_at`)
  if (!ask) return false
  const already = await db.select('visit_ratings', `client_id=eq.${enc(client.id)}&created_at=gte.${enc(ask.created_at)}&select=id`)
  if (already.length) return false

  const good = rating >= 4
  const review = good && center.review_url
  await db.insert('visit_ratings', { center_id: center.id, client_id: client.id, appointment_id: ask.appointment_id, rating, review_asked: Boolean(review) })
  const name = firstName(client.full_name)
  const brand = center.brand?.name || center.name
  const reply = review
    ? `¡Muchas gracias, ${name}! Nos alegra un montón. Si tienes un minuto, ¿nos dejarías tu opinión en Google? Nos ayuda muchísimo: ${center.review_url}`
    : good ? `¡Muchas gracias, ${name}! Nos alegra un montón. Te esperamos pronto en ${brand}.`
      : `Gracias por decírnoslo, ${name}. Sentimos que no haya sido perfecta: alguien del equipo te llamará para saber qué podemos mejorar.`
  try {
    const waId = await send({ phone, text: reply, phoneId: phoneIdFor(center) })
    await db.insert('messages', { center_id: center.id, client_id: client.id, appointment_id: ask.appointment_id, direction: 'out', kind: 'review', phone, body: reply, wa_message_id: waId, status: 'sent' })
  } catch (err) {
    await db.insert('messages', { center_id: center.id, client_id: client.id, direction: 'out', kind: 'review', phone, body: reply, status: 'failed', error: err.message }).catch(() => {})
  }
  if (!good) {
    await db.update('wa_conversations', `center_id=eq.${enc(center.id)}&phone=eq.${enc(phone)}`, {
      needs_human: true, handoff_reason: `Ha valorado su visita con un ${rating} de 5: llamarla`, handoff_at: now.toISOString(),
    }).catch(() => {})
  }
  return true
}
