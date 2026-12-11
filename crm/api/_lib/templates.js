// Textos y botones de los mensajes de WhatsApp de las citas (sin dependencias: se prueba con node --test)

const TZ = 'Europe/Madrid'

export function formatDateEs(iso, timeZone = TZ) {
  const s = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long', timeZone }).format(new Date(iso))
  return s
}

export function formatTimeEs(iso, timeZone = TZ) {
  return new Intl.DateTimeFormat('es-ES', { hour: '2-digit', minute: '2-digit', timeZone }).format(new Date(iso))
}

export function firstName(fullName) {
  return (fullName || '').trim().split(/\s+/)[0] || 'hola'
}

/**
 * Variables de la plantilla, en este orden:
 * {{1}} nombre · {{2}} tratamiento · {{3}} centro · {{4}} día · {{5}} hora
 */
export function appointmentParams({ appointment, client, service, center }) {
  const tz = center?.timezone || TZ
  return [
    firstName(client?.full_name),
    service?.name || 'tu tratamiento',
    center?.brand?.name || center?.name || '',
    formatDateEs(appointment.starts_at, tz),
    formatTimeEs(appointment.starts_at, tz),
  ]
}

/** Texto legible del mensaje, para guardarlo en el historial de la clienta */
export function appointmentPreview(kind, params) {
  const [name, service, center, day, time] = params
  const intro = kind === 'reminder' ? 'Te recordamos tu cita' : 'Tu cita está reservada'
  return `Hola ${name}, ${intro.toLowerCase()} de ${service} en ${center}: ${day} a las ${time}.`
}

export const ACTIONS = ['CONFIRM', 'RESCHEDULE', 'CANCEL']

/** Botones de respuesta rápida: el payload lleva la acción y la cita */
export function buttonPayloads(appointmentId) {
  return ACTIONS.map((a) => `${a}:${appointmentId}`)
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** "CONFIRM:<uuid>" → { action: 'CONFIRM', appointmentId } o null si no es válido */
export function parsePayload(payload) {
  if (typeof payload !== 'string') return null
  const [action, id] = payload.split(':')
  if (!ACTIONS.includes(action) || !UUID.test(id || '')) return null
  return { action, appointmentId: id }
}

/** Respuesta automática a la clienta según el botón que ha pulsado */
export function replyText(action, params) {
  const [name, , , day, time] = params
  if (action === 'CONFIRM') return `¡Gracias, ${name}! Tu cita del ${day} a las ${time} queda confirmada. Te esperamos.`
  if (action === 'CANCEL') return `Hecho, ${name}: hemos cancelado tu cita del ${day} a las ${time}. Si quieres otra fecha, escríbenos por aquí.`
  return `De acuerdo, ${name}. En breve te escribimos desde recepción para buscar otra hora.`
}

/** Teléfono de WhatsApp ("34600111222") a nuestro formato ("+34600111222") */
export function waToPhone(wa) {
  const digits = String(wa || '').replace(/\D/g, '')
  return digits ? `+${digits}` : null
}

/** Nuestro formato a WhatsApp (sin "+") */
export function phoneToWa(phone) {
  return String(phone || '').replace(/\D/g, '')
}
