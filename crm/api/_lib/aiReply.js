// Decide si la IA contesta un mensaje de WhatsApp y, si toca, contesta y lo deja anotado
import { enc, insert, select, update } from './db.js'
import { aiConfigured, runAssistant } from './ai.js'
import { phoneIdFor, sendText } from './whatsapp.js'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** Lo que se hace después de responder 200 a Meta (en Vercel sigue en marcha; fuera, se espera) */
export function afterResponse(promise) {
  const ctx = globalThis[Symbol.for('@vercel/request-context')]?.get?.()
  if (ctx?.waitUntil) { ctx.waitUntil(promise); return Promise.resolve() }
  return promise
}

/** Conversación (clínica + teléfono): la crea si no existe y anota el último mensaje recibido */
export async function touchConversation(centerId, phone, clientId) {
  const [conv] = await select('wa_conversations', `center_id=eq.${enc(centerId)}&phone=eq.${enc(phone)}&select=*`)
  const patch = { last_in_at: new Date().toISOString(), ...(clientId ? { client_id: clientId } : {}) }
  if (conv) {
    const [row] = await update('wa_conversations', `id=eq.${enc(conv.id)}`, patch)
    return row || { ...conv, ...patch }
  }
  try {
    const [row] = await insert('wa_conversations', { center_id: centerId, phone, ...patch })
    return row
  } catch {
    // Dos mensajes a la vez: la otra petición la ha creado
    const [again] = await select('wa_conversations', `center_id=eq.${enc(centerId)}&phone=eq.${enc(phone)}&select=*`)
    return again
  }
}

/** ¿Debe contestar la IA? Devuelve el motivo si no */
export function aiBlockedReason(center, conv, now = new Date()) {
  if (!center?.ai_enabled) return 'La IA no está activada en esta clínica'
  if (!aiConfigured()) return 'Falta la clave de la IA'
  if (!conv) return 'Sin conversación'
  if (conv.needs_human) return 'La conversación está pasada a recepción'
  if (conv.ai_paused_until && new Date(conv.ai_paused_until) > now) return 'Recepción está llevando la conversación'
  return null
}

/**
 * Contesta con la IA al mensaje recibido (msgId) si es el último de la clienta.
 * Si llegan varios mensajes seguidos, se contesta una sola vez a todos.
 */
export async function aiHandleIncoming({ center, phone, client, msgId, debounceMs = Number(process.env.AI_DEBOUNCE_MS ?? 4000) }) {
  const conv = await touchConversation(center.id, phone, client?.id)
  const blocked = aiBlockedReason(center, conv)
  if (blocked) return { replied: false, reason: blocked }

  if (debounceMs > 0) await sleep(debounceMs)
  const [latest] = await select('messages', `center_id=eq.${enc(center.id)}&phone=eq.${enc(phone)}&direction=eq.in&order=created_at.desc&limit=1&select=wa_message_id`)
  if (latest && latest.wa_message_id && latest.wa_message_id !== msgId) return { replied: false, reason: 'Hay un mensaje más nuevo' }

  // Límite de respuestas al día por teléfono (por si alguien abusa)
  const max = Number(center.ai_settings?.max_replies_per_day || 40)
  const dayStart = new Date(Date.now() - 24 * 3600e3).toISOString()
  const today = await select('messages', `center_id=eq.${enc(center.id)}&phone=eq.${enc(phone)}&by_ai=is.true&created_at=gte.${enc(dayStart)}&select=id&limit=${max}`)
  if (today.length >= max) {
    await handoff(conv, { reason: 'Demasiados mensajes hoy: la IA ha dejado de contestar', urgent: false })
    return { replied: false, reason: 'Límite diario' }
  }

  const since = new Date(Date.now() - 48 * 3600e3).toISOString()
  const history = (await select('messages', `center_id=eq.${enc(center.id)}&phone=eq.${enc(phone)}&created_at=gte.${enc(since)}&status=neq.failed&order=created_at.desc&limit=30&select=direction,body,created_at`)).reverse()

  let result
  try {
    result = await runAssistant({ center, phone, client, history })
  } catch (err) {
    console.error('ai', err)
    result = { reply: 'Ahora mismo no puedo contestarte, pero recepción te escribirá en cuanto pueda 🙏', handoff: { reason: `La IA ha fallado: ${err.message}`, urgent: false }, actions: [] }
  }

  const clientId = result.client?.id || client?.id || null
  if (result.reply) {
    const base = { center_id: center.id, client_id: clientId, direction: 'out', kind: 'free', phone, body: result.reply, by_ai: true }
    try {
      const waId = await sendText({ phone, text: result.reply, phoneId: phoneIdFor(center) })
      await insert('messages', { ...base, wa_message_id: waId, status: 'sent' })
    } catch (err) {
      await insert('messages', { ...base, status: 'failed', error: err.message }).catch(() => {})
    }
  }
  if (clientId && clientId !== conv.client_id) await update('wa_conversations', `id=eq.${enc(conv.id)}`, { client_id: clientId }).catch(() => {})
  if (result.handoff) await handoff(conv, result.handoff)
  return { replied: Boolean(result.reply), handoff: result.handoff, actions: result.actions }
}

async function handoff(conv, { reason, urgent }) {
  await update('wa_conversations', `id=eq.${enc(conv.id)}`, {
    needs_human: true, handoff_reason: `${urgent ? 'URGENTE · ' : ''}${reason}`, handoff_at: new Date().toISOString(),
  })
}

/** Recepción ha escrito: la IA se calla en esa conversación durante unas horas */
export async function pauseAiForStaff(center, phone, hours) {
  const h = Number(hours ?? center?.ai_settings?.pause_hours ?? 12)
  const until = new Date(Date.now() + h * 3600e3).toISOString()
  const [conv] = await select('wa_conversations', `center_id=eq.${enc(center.id)}&phone=eq.${enc(phone)}&select=id`)
  if (conv) await update('wa_conversations', `id=eq.${enc(conv.id)}`, { ai_paused_until: until, needs_human: false })
  else await insert('wa_conversations', { center_id: center.id, phone, ai_paused_until: until }).catch(() => {})
}
