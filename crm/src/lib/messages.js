import { fmtTime } from './format.js'

/** Rellena una plantilla: {nombre} {tratamiento} {centro} {dia} {hora} {indicaciones} */
export function fillTemplate(body, vars) {
  return String(body || '').replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null && vars[k] !== '' ? String(vars[k]) : m === '{indicaciones}' ? '' : m))
    .replace(/\s+([.,])/g, '$1').replace(/:\s*\./g, '.').trim()
}

export function varsFor({ client, appointment, service, center }) {
  const first = (client?.full_name || '').trim().split(/\s+/)[0] || ''
  const day = appointment ? new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(appointment.starts_at)) : ''
  return {
    nombre: first,
    tratamiento: service?.name || 'tu tratamiento',
    centro: center?.brand?.name || center?.name || '',
    dia: day,
    hora: appointment ? fmtTime(appointment.starts_at) : '',
    indicaciones: '',
  }
}

/** Enlace que abre WhatsApp (web o móvil) con el mensaje escrito */
export function waLink(phone, text) {
  const digits = String(phone || '').replace(/\D/g, '')
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`
}

/** ¿Cumple años hoy? (birth_date "1990-12-03") */
export function isBirthday(birthDate, today = new Date()) {
  if (!birthDate) return false
  const [, m, d] = birthDate.split('-').map(Number)
  return m === today.getMonth() + 1 && d === today.getDate()
}
