// /api/whatsapp/webhook — Meta avisa aquí de los mensajes recibidos y del estado de los enviados.
// GET: verificación inicial. POST: avisos (firmados con WHATSAPP_APP_SECRET).
import { dbConfigured, enc, insert, select, update } from '../_lib/db.js'
import { appointmentParams, parsePayload, replyText, waToPhone } from '../_lib/templates.js'
import { phoneIdFor, sendText, validSignature } from '../_lib/whatsapp.js'
import { loadAppointmentFull } from '../_lib/notify.js'
import { afterResponse, aiHandleIncoming, touchConversation } from '../_lib/aiReply.js'
import { handleRating } from '../_lib/ratings.js'

export const config = { api: { bodyParser: false } }

const STATUS_MAP = { sent: 'sent', delivered: 'delivered', read: 'read', failed: 'failed' }

async function rawBody(req) {
  const chunks = []
  for await (const c of req) chunks.push(typeof c === 'string' ? Buffer.from(c) : c)
  return Buffer.concat(chunks)
}

export default async function handler(req, res) {
  if (req.method === 'GET') {
    const mode = req.query['hub.mode']
    const token = req.query['hub.verify_token']
    if (mode === 'subscribe' && token && token === process.env.WHATSAPP_VERIFY_TOKEN) {
      return res.status(200).send(req.query['hub.challenge'])
    }
    return res.status(403).send('Forbidden')
  }
  if (req.method !== 'POST') return res.status(405).end()

  const body = await rawBody(req)
  if (!validSignature(body, req.headers['x-hub-signature-256'])) return res.status(401).end()
  if (!dbConfigured()) return res.status(503).end()

  let payload
  try { payload = JSON.parse(body.toString('utf8')) } catch { return res.status(400).end() }

  try {
    for (const entry of payload.entry || []) {
      for (const change of entry.changes || []) {
        const v = change.value || {}
        for (const st of v.statuses || []) await handleStatus(st)
        if (v.messages?.length) {
          // Cada clínica tiene su número: el mensaje es de la clínica a la que se ha escrito
          const center = await centerForNumber(v.metadata?.phone_number_id)
          if (!center) { console.warn('webhook: número sin clínica', v.metadata?.phone_number_id); continue }
          for (const msg of v.messages) await handleMessage(msg, center)
        }
      }
    }
  } catch (err) {
    // Respondemos 200 igualmente: si no, Meta reintenta en bucle. El error queda en los logs.
    console.error('webhook', err)
  }
  return res.status(200).json({ ok: true })
}

async function handleStatus(st) {
  const status = STATUS_MAP[st.status]
  if (!status || !st.id) return
  const patch = { status }
  if (status === 'failed') patch.error = st.errors?.[0]?.title || st.errors?.[0]?.message || 'Error de WhatsApp'
  // No retrocedemos de "leído" a "entregado" si los avisos llegan desordenados
  const order = { queued: 0, sent: 1, delivered: 2, read: 3, failed: 4 }
  const [current] = await select('messages', `wa_message_id=eq.${enc(st.id)}&select=status`)
  if (current && order[current.status] >= order[status] && status !== 'failed') return
  await update('messages', `wa_message_id=eq.${enc(st.id)}`, patch)
}

async function centerForNumber(phoneNumberId) {
  if (phoneNumberId) {
    const [c] = await select('centers', `wa_phone_id=eq.${enc(phoneNumberId)}&select=*`)
    if (c) return c
  }
  // Si solo hay un número para todo (reserva), y una sola clínica sin número propio
  const all = await select('centers', 'active=is.true&select=*')
  const withoutNumber = all.filter((c) => !c.wa_phone_id)
  if (phoneNumberId && phoneNumberId === process.env.WHATSAPP_PHONE_NUMBER_ID && withoutNumber.length === 1) return withoutNumber[0]
  return all.length === 1 ? all[0] : null
}

async function handleMessage(msg, center) {
  const phone = waToPhone(msg.from)
  // Evitar duplicados si Meta reenvía el aviso
  const dup = await select('messages', `wa_message_id=eq.${enc(msg.id)}&select=id`)
  if (dup.length) return

  const [client] = await select('clients', `phone=eq.${enc(phone)}&center_id=eq.${enc(center.id)}&archived=is.false&select=id,full_name`)
  const buttonPayload = msg.button?.payload || msg.interactive?.button_reply?.id
  const text = msg.text?.body || msg.button?.text || msg.interactive?.button_reply?.title || msg.interactive?.list_reply?.title
    || ({ audio: '[Ha enviado un audio]', image: '[Ha enviado una foto]', video: '[Ha enviado un vídeo]', document: '[Ha enviado un documento]', sticker: '[Ha enviado un sticker]', location: '[Ha enviado una ubicación]' }[msg.type] || `[${msg.type}]`)

  const parsed = parsePayload(buttonPayload)
  if (parsed) {
    const appt = await loadAppointmentFull(parsed.appointmentId)
    // Solo aceptamos el botón si lo pulsa la propia clienta de la cita, en el número de su clínica
    if (appt && appt.client?.phone === phone && appt.center_id === center.id) {
      await insert('messages', { center_id: appt.center_id, client_id: appt.client_id, appointment_id: appt.id, direction: 'in', kind: 'reply', wa_message_id: msg.id, phone, body: text, status: 'received' })
      await applyAction(parsed.action, appt)
      return
    }
  }

  await insert('messages', {
    center_id: center.id, client_id: client?.id || null, direction: 'in', kind: 'free',
    wa_message_id: msg.id, phone, body: text, status: 'received',
  })

  // ¿Es la nota (1 a 5) que pedimos en el seguimiento? Se guarda y se contesta sin pasar por la IA
  if (msg.type === 'text' || msg.button || msg.interactive) {
    try {
      if (client) await touchConversation(center.id, phone, client.id)
      if (await handleRating({ center, phone, client, text })) return
    } catch (err) { console.error('webhook rating', err) }
  }

  // La IA contesta si está activada y la conversación no la lleva recepción
  await afterResponse(aiHandleIncoming({ center, phone, client, msgId: msg.id }).catch((err) => console.error('webhook ai', err)))
}

async function applyAction(action, appt) {
  const active = ['confirmed', 'pending'].includes(appt.status)
  const inFuture = new Date(appt.starts_at) > new Date()
  if (!active || !inFuture) {
    await reply(appt, 'Esta cita ya no está activa. Si necesitas algo, escríbenos por aquí y te respondemos.')
    return
  }
  if (action === 'CONFIRM') {
    await update('appointments', `id=eq.${enc(appt.id)}`, { status: 'confirmed', client_confirmed_at: new Date().toISOString() })
  } else if (action === 'CANCEL') {
    await update('appointments', `id=eq.${enc(appt.id)}`, { status: 'cancelled', cancel_reason: 'Cancelada por la clienta por WhatsApp' })
  } else if (action === 'RESCHEDULE') {
    const note = `[${new Date().toLocaleString('es-ES', { timeZone: 'Europe/Madrid' })}] La clienta ha pedido cambiar la cita por WhatsApp.`
    await update('appointments', `id=eq.${enc(appt.id)}`, { status: 'pending', notes: appt.notes ? `${appt.notes}\n${note}` : note })
  }
  const params = appointmentParams({ appointment: appt, client: appt.client, service: appt.service, center: appt.center })
  await reply(appt, replyText(action, params))
}

async function reply(appt, text) {
  const base = { center_id: appt.center_id, client_id: appt.client_id, appointment_id: appt.id, direction: 'out', kind: 'reply', phone: appt.client.phone, body: text }
  try {
    const waId = await sendText({ phone: appt.client.phone, text, phoneId: phoneIdFor(appt.center) })
    await insert('messages', { ...base, wa_message_id: waId, status: 'sent' })
  } catch (err) {
    await insert('messages', { ...base, status: 'failed', error: err.message })
  }
}
