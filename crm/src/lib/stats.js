import { dayHours } from './format.js'

/** Minutos de apertura del centro entre dos fechas (día a día, según su horario) */
export function openMinutes(openingHours, from, to) {
  let total = 0
  const d = new Date(from)
  d.setHours(12, 0, 0, 0)
  const end = new Date(to)
  while (d < end) {
    total += dayHours(openingHours, d).reduce((t, [a, b]) => t + (b - a), 0)
    d.setDate(d.getDate() + 1)
  }
  return total
}

/** % de ocupación: minutos reservados / minutos disponibles (cabinas × horario) */
export function occupancy(bookedMinutes, openMin, rooms) {
  const available = openMin * Math.max(1, rooms)
  return available > 0 ? Math.min(100, Math.round((bookedMinutes / available) * 1000) / 10) : 0
}

export function pct(part, total) {
  return total > 0 ? Math.round((part / total) * 1000) / 10 : 0
}

/** Periodos rápidos para los informes */
export function presetRange(key, now = new Date()) {
  const y = now.getFullYear(), m = now.getMonth()
  const today = new Date(y, m, now.getDate())
  const tomorrow = new Date(y, m, now.getDate() + 1)
  switch (key) {
    case 'mes': return [new Date(y, m, 1), new Date(y, m + 1, 1)]
    case 'mes_pasado': return [new Date(y, m - 1, 1), new Date(y, m, 1)]
    case '30': return [new Date(today.getTime() - 29 * 86400e3), tomorrow]
    case '90': return [new Date(today.getTime() - 89 * 86400e3), tomorrow]
    case 'trimestre': { const q = Math.floor(m / 3) * 3; return [new Date(y, q, 1), new Date(y, q + 3, 1)] }
    case 'anio': return [new Date(y, 0, 1), new Date(y + 1, 0, 1)]
    default: return [new Date(y, m, 1), new Date(y, m + 1, 1)]
  }
}
