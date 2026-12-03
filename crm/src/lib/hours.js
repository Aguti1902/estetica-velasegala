export const WEEKDAYS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo']

const RANGE = /^([01]?\d|2[0-3]):([0-5]\d)\s*-\s*([01]?\d|2[0-4]):([0-5]\d)$/

/** "09:00-14:00, 16:00-20:30" → [["09:00","14:00"],["16:00","20:30"]] (o lanza un error) */
export function parseDayHours(text) {
  const t = (text || '').trim()
  if (!t || /^cerrado$/i.test(t)) return []
  const out = []
  for (const part of t.split(',')) {
    const m = part.trim().match(RANGE)
    if (!m) throw new Error(`No entiendo "${part.trim()}". Escribe por ejemplo 09:00-14:00`)
    const a = `${m[1].padStart(2, '0')}:${m[2]}`
    const b = `${m[3].padStart(2, '0')}:${m[4]}`
    if (b <= a) throw new Error(`En "${part.trim()}" la hora de cierre va antes que la de apertura`)
    out.push([a, b])
  }
  out.sort((x, y) => x[0].localeCompare(y[0]))
  for (let i = 1; i < out.length; i++) {
    if (out[i][0] < out[i - 1][1]) throw new Error('Hay tramos que se solapan')
  }
  return out
}

export function formatDayHours(ranges) {
  if (!ranges || ranges.length === 0) return 'Cerrado'
  return ranges.map(([a, b]) => `${a}-${b}`).join(', ')
}
