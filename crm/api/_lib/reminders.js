/**
 * Qué citas reciben recordatorio en esta pasada del cron:
 * - empiezan dentro de las próximas `hours` horas, pero no en menos de 2 h (ya no tiene sentido)
 * - se crearon hace más de 1 h (si se acaba de reservar, ya recibió la confirmación)
 */
export function reminderWindow(now, hours = 24) {
  const t = now.getTime()
  return {
    from: new Date(t + 2 * 3600e3),
    to: new Date(t + hours * 3600e3),
    createdBefore: new Date(t - 3600e3),
  }
}
