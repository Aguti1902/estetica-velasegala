// Traspaso de clientas desde Gesden u otro programa: leer el archivo, adivinar las columnas y preparar las filas.
// Sin dependencias del navegador ni de la base de datos, para poder probarlo solo.

export const IMPORT_FIELDS = [
  ['full_name', 'Nombre completo'],
  ['first_name', 'Nombre'],
  ['last_name', 'Apellidos'],
  ['last_name2', 'Segundo apellido'],
  ['phone', 'Móvil'],
  ['phone2', 'Otro teléfono'],
  ['email', 'Email'],
  ['birth_date', 'Fecha de nacimiento'],
  ['tax_id', 'DNI / NIF'],
  ['address', 'Dirección'],
  ['postal_code', 'Código postal'],
  ['city', 'Población'],
  ['notes', 'Observaciones'],
  ['external_ref', 'Nº de ficha'],
  ['created_at', 'Fecha de alta'],
  ['marketing_opt_in', 'Acepta publicidad'],
]

const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()

// Cómo suelen llamarse las columnas en Gesden y en otros programas
const GUESS = {
  full_name: [/^(nombre y apellidos|nombre completo|paciente|cliente|nombre paciente|apellidos y nombre)$/],
  first_name: [/^nombre$/, /^nom$/],
  last_name: [/^(apellidos?|apellido 1|primer apellido|apellido1|cognoms?)$/],
  last_name2: [/^(apellido 2|segundo apellido|apellido2)$/],
  phone: [/(movil|mobil|celular)/, /^(telefono|tel|tlf|telefono 1|telefono1)$/],
  phone2: [/(telefono 2|telefono2|tel 2|fijo|telefono casa|otro telefono)/],
  email: [/(e ?mail|correo)/],
  birth_date: [/(nacimiento|f nac|fec nac|naixement|fecha nac)/],
  tax_id: [/^(dni|nif|nie|cif|dni nif|nif dni|documento)$/],
  address: [/(direccion|domicilio|adreca|calle)/],
  postal_code: [/(codigo postal|^cp$|^c p$|cod postal)/],
  city: [/(poblacion|localidad|ciudad|municipio|poblacio)/],
  notes: [/(observaciones|notas|comentarios|alertas|anotaciones)/],
  external_ref: [/^(n historia|num historia|historia|n ficha|ficha|codigo|cod paciente|id paciente|n paciente|numero)$/],
  created_at: [/(fecha alta|f alta|alta|fecha de alta|primera visita)/],
  marketing_opt_in: [/(publicidad|lopd comercial|acepta comunicaciones|marketing|comunicaciones comerciales)/],
}

/** Primera columna que encaja con cada campo */
export function guessMapping(headers) {
  const used = new Set()
  const map = {}
  for (const [field] of IMPORT_FIELDS) {
    for (const re of GUESS[field] || []) {
      const i = headers.findIndex((h, j) => !used.has(j) && re.test(norm(h)))
      if (i >= 0) { map[field] = i; used.add(i); break }
    }
  }
  // Con nombre completo no hace falta nombre + apellidos (y al revés)
  if (map.full_name !== undefined && map.first_name !== undefined) delete map.first_name
  return map
}

export function normalizePhone(raw) {
  if (raw === null || raw === undefined || raw === '') return null
  let s = String(raw).replace(/[^\d+]/g, '')
  if (s.startsWith('00')) s = '+' + s.slice(2)
  if (!s.startsWith('+')) {
    if (s.length === 9) s = '+34' + s
    else if (s.startsWith('34') && s.length === 11) s = '+' + s
    else s = '+' + s
  }
  return s.length >= 10 && s.length <= 16 ? s : null
}

/** Fecha a AAAA-MM-DD: acepta 15/03/1985, 15-3-85, 1985-03-15, una fecha de Excel o un número de serie de Excel */
export function parseDate(v) {
  if (v === null || v === undefined || v === '') return null
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString().slice(0, 10)
  if (typeof v === 'number' && v > 59 && v < 80000) return new Date(Date.UTC(1899, 11, 30) + v * 86400e3).toISOString().slice(0, 10)
  const s = String(v).trim()
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/)
  if (m) return valid(+m[1], +m[2], +m[3])
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/)
  if (m) { let y = +m[3]; if (y < 100) y += y > (new Date().getFullYear() % 100) ? 1900 : 2000; return valid(y, +m[2], +m[1]) }
  return null
}
function valid(y, mo, d) {
  if (y < 1900 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31) return null
  const dt = new Date(Date.UTC(y, mo - 1, d))
  return dt.getUTCMonth() === mo - 1 ? dt.toISOString().slice(0, 10) : null
}

const yes = (v) => /^(s|si|sí|yes|y|1|true|x|verdadero)$/i.test(String(v ?? '').trim())
const title = (s) => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase().replace(/(^|[\s'-])(\p{L})/gu, (a, b, c) => b + c.toUpperCase())

/** Filas del archivo → clientas listas para importar, con lo que no cuadra */
export function buildClients(rows, map) {
  const get = (r, f) => (map[f] === undefined ? '' : r[map[f]])
  const seen = new Map()
  const out = []
  rows.forEach((r, i) => {
    if (!r || r.every((c) => c === null || c === undefined || String(c).trim() === '')) return
    let name = String(get(r, 'full_name') || '').trim()
    if (!name) name = [get(r, 'first_name'), get(r, 'last_name'), get(r, 'last_name2')].map((x) => String(x || '').trim()).filter(Boolean).join(' ')
    // «APELLIDOS, NOMBRE» → «Nombre Apellidos»
    if (/^[^,]+,\s*[^,]+$/.test(name)) { const [a, b] = name.split(','); name = `${b.trim()} ${a.trim()}` }
    if (name === name.toUpperCase() || name === name.toLowerCase()) name = title(name)
    const phone = normalizePhone(get(r, 'phone')) || normalizePhone(get(r, 'phone2'))
    const emailRaw = String(get(r, 'email') || '').trim().toLowerCase()
    const email = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailRaw) ? emailRaw : null
    const addr = [get(r, 'address'), [get(r, 'postal_code'), get(r, 'city')].map((x) => String(x || '').trim()).filter(Boolean).join(' ')]
      .map((x) => String(x || '').trim()).filter(Boolean).join(' · ')
    const row = {
      row: i + 2, full_name: name, phone, email,
      birth_date: parseDate(get(r, 'birth_date')),
      tax_id: String(get(r, 'tax_id') || '').toUpperCase().replace(/[^A-Z0-9]/g, '') || null,
      address: addr || null,
      notes: String(get(r, 'notes') || '').trim() || null,
      external_ref: String(get(r, 'external_ref') ?? '').trim() || null,
      created_at: parseDate(get(r, 'created_at')),
      marketing_opt_in: map.marketing_opt_in === undefined ? false : yes(get(r, 'marketing_opt_in')),
      problem: null,
    }
    if (name.length < 2) row.problem = 'Sin nombre'
    const k = phone || email
    if (!row.problem && k) {
      if (seen.has(k)) row.problem = `Repetida en el archivo (fila ${seen.get(k)})`
      else seen.set(k, row.row)
    }
    out.push(row)
  })
  return out
}

/** CSV con separador ; , o tabulador, y comillas */
export function parseCsv(text) {
  const src = String(text).replace(/^\uFEFF/, '')
  const first = src.split(/\r?\n/, 1)[0] || ''
  const sep = [';', '\t', ','].sort((a, b) => first.split(b).length - first.split(a).length)[0]
  const rows = []
  let row = [], cell = '', q = false
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (q) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++ } else if (ch === '"') q = false
      else cell += ch
    } else if (ch === '"') q = true
    else if (ch === sep) { row.push(cell); cell = '' }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++
      row.push(cell); rows.push(row); row = []; cell = ''
    } else cell += ch
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row) }
  return rows
}
