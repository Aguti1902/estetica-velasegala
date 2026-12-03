export const STATUSES = {
  pending:   { label: 'Pendiente',   cls: 'bg-amber-50 text-amber-800 border-amber-200/70' },
  confirmed: { label: 'Confirmada',  cls: 'bg-emerald-50 text-emerald-800 border-emerald-200/70' },
  completed: { label: 'Realizada',   cls: 'bg-sky-50 text-sky-800 border-sky-200/70' },
  no_show:   { label: 'No vino',     cls: 'bg-orange-50 text-orange-800 border-orange-200/70' },
  cancelled: { label: 'Cancelada',   cls: 'bg-red-50 text-red-700 border-red-200/70' },
}

export const SOURCES = {
  recepcion: 'Recepción', telefono: 'Teléfono', whatsapp: 'WhatsApp', web: 'Web',
  booksy: 'Booksy', instagram: 'Instagram', presencial: 'Presencial', google: 'Google', otro: 'Otro',
}

export const METHODS = {
  tarjeta: 'Tarjeta', efectivo: 'Efectivo', bizum: 'Bizum', transferencia: 'Transferencia', tarjeta_regalo: 'Tarjeta regalo', otro: 'Otro',
}

export const ROLES = { admin: 'Administración', recepcion: 'Recepción', profesional: 'Profesional' }

const tf = new Intl.DateTimeFormat('es-ES', { hour: '2-digit', minute: '2-digit' })
const df = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long' })
const dsf = new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric' })

export const fmtTime = (d) => tf.format(new Date(d))
export const fmtDayLong = (d) => {
  const s = df.format(new Date(d))
  return s.charAt(0).toUpperCase() + s.slice(1)
}
export const fmtDate = (d) => (d ? dsf.format(new Date(d)) : '—')
export const fmtDateTime = (d) => `${fmtDate(d)} · ${fmtTime(d)}`
export const fmtMoney = (n) =>
  n == null || n === '' ? '—' : new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' }).format(n)

/** "2027-01-11" en hora local */
export function toDateKey(d) {
  const x = new Date(d)
  const p = (n) => String(n).padStart(2, '0')
  return `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())}`
}

/** "10:30" en hora local */
export function toTimeKey(d) {
  const x = new Date(d)
  const p = (n) => String(n).padStart(2, '0')
  return `${p(x.getHours())}:${p(x.getMinutes())}`
}

/** Junta fecha "2027-01-11" y hora "10:30" en un Date local */
export function joinDateTime(dateKey, timeKey) {
  const [y, m, d] = dateKey.split('-').map(Number)
  const [hh, mm] = timeKey.split(':').map(Number)
  return new Date(y, m - 1, d, hh, mm, 0, 0)
}

export function addMinutes(d, min) {
  return new Date(new Date(d).getTime() + min * 60000)
}

export function startOfDay(d) {
  const x = new Date(d)
  x.setHours(0, 0, 0, 0)
  return x
}

/** Teléfono español a formato internacional: "600 11 12 22" → "+34600111222" */
export function normalizePhone(raw) {
  if (!raw) return null
  let s = String(raw).replace(/[^\d+]/g, '')
  if (s.startsWith('00')) s = '+' + s.slice(2)
  if (!s.startsWith('+')) {
    if (s.length === 9) s = '+34' + s
    else if (s.startsWith('34') && s.length === 11) s = '+' + s
    else s = '+' + s
  }
  return s.length >= 8 ? s : null
}

/** Minutos desde medianoche → "09:30" */
export function minutesToKey(min) {
  const p = (n) => String(n).padStart(2, '0')
  return `${p(Math.floor(min / 60))}:${p(min % 60)}`
}

export function keyToMinutes(key) {
  const [h, m] = key.split(':').map(Number)
  return h * 60 + m
}

/** Horario de un día (1 = lunes … 7 = domingo) a partir del JSON del centro */
export function dayHours(openingHours, date) {
  const dow = ((new Date(date).getDay() + 6) % 7) + 1
  const ranges = openingHours?.[String(dow)] || []
  return ranges.map(([a, b]) => [keyToMinutes(a), keyToMinutes(b)])
}
