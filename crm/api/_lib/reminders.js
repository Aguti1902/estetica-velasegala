/**
 * Recordatorio de la cita (sale siempre, la reserve quien la reserve: web, teléfono, WhatsApp, recepción…):
 * - Si se reservó con 24 h o más de antelación: 24 h antes de la cita.
 * - Si se reservó con menos de 24 h: 6 h antes de la cita.
 * - Si se reservó con menos de 6 h: no se envía (ya recibió la confirmación al reservar).
 * El cron pasa cada hora, así que sale en la hora en que se cumple el plazo.
 */
export const REMINDER_HOURS = 24
export const LATE_REMINDER_HOURS = 6

/** Cuántas horas antes de la cita toca el recordatorio, o null si no toca ninguno */
export function reminderLeadHours(appt) {
  const start = new Date(appt.starts_at).getTime()
  const created = new Date(appt.created_at || 0).getTime()
  const ahead = (start - created) / 3600e3
  if (ahead >= REMINDER_HOURS) return REMINDER_HOURS
  if (ahead >= LATE_REMINDER_HOURS) return LATE_REMINDER_HOURS
  return null
}

/** ¿Hay que enviar ya el recordatorio de esta cita? */
export function reminderDue(appt, now = new Date()) {
  if (appt.reminder_sent_at || !['confirmed', 'pending'].includes(appt.status)) return false
  const lead = reminderLeadHours(appt)
  if (!lead) return false
  const start = new Date(appt.starts_at).getTime()
  const t = now.getTime()
  // Ya estamos dentro del plazo, y la cita no ha empezado (ni empieza en menos de 1 h)
  return t >= start - lead * 3600e3 && t < start - 3600e3
}

/** Cuándo sale (o salió) el recordatorio: para enseñarlo en el CRM */
export function reminderAt(appt) {
  const lead = reminderLeadHours(appt)
  return lead ? new Date(new Date(appt.starts_at).getTime() - lead * 3600e3) : null
}

/** Citas que pueden necesitar recordatorio en esta pasada (luego se filtra con reminderDue) */
export function reminderWindow(now) {
  const t = now.getTime()
  return { from: new Date(t + 3600e3), to: new Date(t + REMINDER_HOURS * 3600e3) }
}
