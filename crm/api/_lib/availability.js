// Huecos libres para reservar online. Todo en hora de la clínica (Europe/Madrid por defecto).
// Un hueco vale si: está dentro del horario, respeta la antelación mínima, hay al menos
// una cabina libre durante todo el tratamiento y, si el tratamiento usa máquina, la máquina está libre.

/** Desfase (en minutos) de una zona horaria en un instante dado */
function tzOffsetMinutes(date, tz) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(date).map((p) => [p.type, p.value]))
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second)
  return Math.round((asUtc - date.getTime()) / 60000)
}

/** «2026-12-15» + 600 min (10:00) en Madrid → instante real */
export function zonedTime(dateKey, minutes, tz = 'Europe/Madrid') {
  const [y, m, d] = dateKey.split('-').map(Number)
  const guess = new Date(Date.UTC(y, m - 1, d, 0, minutes))
  const off = tzOffsetMinutes(guess, tz)
  const t = new Date(guess.getTime() - off * 60000)
  // corrección en los días de cambio de hora
  const off2 = tzOffsetMinutes(t, tz)
  return off2 === off ? t : new Date(guess.getTime() - off2 * 60000)
}

/** Día de la semana ISO (1 = lunes … 7 = domingo) de una fecha «AAAA-MM-DD» */
export function isoWeekday(dateKey) {
  const [y, m, d] = dateKey.split('-').map(Number)
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
  return wd === 0 ? 7 : wd
}

const toMin = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m }
const overlaps = (a0, a1, b0, b1) => a0 < b1 && b0 < a1

/**
 * @param {object} p
 * @param {string} p.date            «AAAA-MM-DD» en hora de la clínica
 * @param {object} p.openingHours    {"1":[["09:00","14:00"],["16:00","20:30"]], …}
 * @param {number} p.duration        minutos del tratamiento
 * @param {string[]} p.roomIds       cabinas activas de la clínica
 * @param {string|null} p.machineId  máquina que necesita el tratamiento
 * @param {Array} p.busy             citas y bloqueos: {start, end, room_id, machine_id, wholeCenter}
 * @param {Date} p.now
 * @param {object} p.rules           {min_notice_minutes, max_days_ahead, slot_step_minutes}
 * @returns {Date[]} inicios posibles
 */
export function freeSlots({ date, openingHours, duration, roomIds, machineId = null, busy = [], now = new Date(), rules = {}, tz = 'Europe/Madrid' }) {
  const step = Math.max(5, rules.slot_step_minutes || 15)
  const minNotice = rules.min_notice_minutes ?? 120
  const maxDays = rules.max_days_ahead ?? 60
  const ranges = openingHours?.[String(isoWeekday(date))] || []
  if (!ranges.length || !roomIds?.length || !(duration > 0)) return []

  const dayStart = zonedTime(date, 0, tz)
  if (dayStart.getTime() > now.getTime() + maxDays * 86400e3) return []
  const earliest = now.getTime() + minNotice * 60000

  const items = busy.map((b) => ({ ...b, s: new Date(b.start).getTime(), e: new Date(b.end).getTime() }))
  const out = []
  for (const [from, to] of ranges) {
    const open = toMin(from), close = toMin(to)
    for (let m = open; m + duration <= close; m += step) {
      const s = zonedTime(date, m, tz).getTime()
      const e = s + duration * 60000
      if (s < earliest) continue
      const clash = items.filter((b) => overlaps(s, e, b.s, b.e))
      if (clash.some((b) => b.wholeCenter)) continue
      if (machineId && clash.some((b) => b.machine_id === machineId)) continue
      const busyRooms = new Set(clash.filter((b) => b.room_id).map((b) => b.room_id))
      if (roomIds.every((r) => busyRooms.has(r))) continue
      out.push(new Date(s))
    }
  }
  return out
}

/** Primera cabina libre para un hueco concreto */
export function pickRoom({ start, duration, roomIds, busy }) {
  const s = new Date(start).getTime(), e = s + duration * 60000
  const taken = new Set(busy.filter((b) => b.room_id && overlaps(s, e, new Date(b.start).getTime(), new Date(b.end).getTime())).map((b) => b.room_id))
  return roomIds.find((r) => !taken.has(r)) || null
}
