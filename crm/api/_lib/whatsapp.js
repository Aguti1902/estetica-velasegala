// WhatsApp Cloud API (Meta)
import crypto from 'node:crypto'
import { buttonPayloads, phoneToWa } from './templates.js'

const GRAPH = 'https://graph.facebook.com/v21.0'

// Cada clínica tiene su número oficial (centers.wa_phone_id). WHATSAPP_PHONE_NUMBER_ID queda como reserva.
export const phoneIdFor = (center) => center?.wa_phone_id || process.env.WHATSAPP_PHONE_NUMBER_ID || null

export function whatsappConfigured(center) {
  return Boolean(process.env.WHATSAPP_TOKEN && phoneIdFor(center))
}

async function post(body, phoneId) {
  if (!phoneId) throw new Error('Esta clínica todavía no tiene su número de WhatsApp conectado')
  const res = await fetch(`${GRAPH}/${phoneId}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', ...body }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new Error(data?.error?.error_user_msg || data?.error?.message || `WhatsApp respondió ${res.status}`)
  }
  return data.messages?.[0]?.id || null
}

/** Plantilla de cita con 5 variables y 3 botones (Confirmo / Cambiar / Cancelar) */
export function sendAppointmentTemplate({ phone, template, params, appointmentId, phoneId }) {
  const payloads = buttonPayloads(appointmentId)
  return post({
    to: phoneToWa(phone),
    type: 'template',
    template: {
      name: template,
      language: { code: process.env.WHATSAPP_TEMPLATE_LANG || 'es' },
      components: [
        { type: 'body', parameters: params.map((text) => ({ type: 'text', text: String(text) })) },
        ...payloads.map((payload, index) => ({
          type: 'button', sub_type: 'quick_reply', index: String(index), parameters: [{ type: 'payload', payload }],
        })),
      ],
    },
  }, phoneId)
}

/** Plantilla sin botones (indicaciones, cuidados, seguimiento, cumpleaños, reactivación) */
export function sendTemplate({ phone, template, params, phoneId }) {
  return post({
    to: phoneToWa(phone),
    type: 'template',
    template: {
      name: template,
      language: { code: process.env.WHATSAPP_TEMPLATE_LANG || 'es' },
      components: params.length ? [{ type: 'body', parameters: params.map((text) => ({ type: 'text', text: String(text).slice(0, 900) })) }] : [],
    },
  }, phoneId)
}

/** Texto libre: solo se puede enviar si la clienta ha escrito en las últimas 24 h */
export function sendText({ phone, text, phoneId }) {
  return post({ to: phoneToWa(phone), type: 'text', text: { body: text } }, phoneId)
}

/** Comprueba que el aviso viene de Meta (cabecera X-Hub-Signature-256) */
export function validSignature(rawBody, header, secret = process.env.WHATSAPP_APP_SECRET) {
  if (!secret || !header || !header.startsWith('sha256=')) return false
  const expected = crypto.createHmac('sha256', secret).update(rawBody).digest('hex')
  const given = header.slice(7)
  if (given.length !== expected.length) return false
  return crypto.timingSafeEqual(Buffer.from(given, 'hex'), Buffer.from(expected, 'hex'))
}
