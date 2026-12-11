// Envía la confirmación o el recordatorio de una cita y lo deja anotado
import { enc, insert, select, update } from './db.js'
import { appointmentParams, appointmentPreview } from './templates.js'
import { phoneIdFor, sendAppointmentTemplate, whatsappConfigured } from './whatsapp.js'

export async function loadAppointmentFull(id) {
  const rows = await select(
    'appointments',
    `id=eq.${enc(id)}&select=*,client:clients(*),service:services(*),center:centers(*)`,
  )
  return rows[0] || null
}

/**
 * kind: 'confirmation' | 'reminder'
 * Devuelve { sent: true } o { sent: false, reason }
 */
export async function notifyAppointment(appt, kind) {
  const client = appt.client
  if (!client?.phone) return { sent: false, reason: 'La clienta no tiene teléfono' }
  if (!client.whatsapp_opt_in) return { sent: false, reason: 'La clienta no quiere avisos por WhatsApp' }
  if (!['confirmed', 'pending'].includes(appt.status)) return { sent: false, reason: 'La cita no está activa' }
  if (!whatsappConfigured(appt.center)) return { sent: false, reason: 'WhatsApp de esta clínica todavía no está conectado' }

  const template = kind === 'reminder'
    ? process.env.WHATSAPP_TEMPLATE_REMINDER || 'recordatorio_cita'
    : process.env.WHATSAPP_TEMPLATE_CONFIRMATION || 'confirmacion_cita'
  const params = appointmentParams({ appointment: appt, client, service: appt.service, center: appt.center })
  const base = { center_id: appt.center_id, client_id: client.id, appointment_id: appt.id, direction: 'out', kind, phone: client.phone, body: appointmentPreview(kind, params) }

  try {
    const waId = await sendAppointmentTemplate({ phone: client.phone, template, params, appointmentId: appt.id, phoneId: phoneIdFor(appt.center) })
    await insert('messages', { ...base, wa_message_id: waId, status: 'sent' })
    const stamp = kind === 'reminder' ? 'reminder_sent_at' : 'confirmation_sent_at'
    await update('appointments', `id=eq.${enc(appt.id)}`, { [stamp]: new Date().toISOString() })
    return { sent: true }
  } catch (err) {
    await insert('messages', { ...base, status: 'failed', error: err.message }).catch(() => {})
    return { sent: false, reason: err.message }
  }
}
