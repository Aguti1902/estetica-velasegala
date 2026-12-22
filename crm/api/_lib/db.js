// Acceso a Supabase desde el servidor (clave de servicio: nunca llega al navegador)

const url = () => process.env.SUPABASE_URL
const key = () => process.env.SUPABASE_SERVICE_ROLE_KEY

export function dbConfigured() {
  return Boolean(url() && key())
}

function headers(extra = {}) {
  return { apikey: key(), Authorization: `Bearer ${key()}`, 'Content-Type': 'application/json', ...extra }
}

async function parse(res) {
  const text = await res.text()
  const data = text ? JSON.parse(text) : null
  if (!res.ok) {
    const err = new Error(data?.message || data?.msg || data?.error_description || `Error ${res.status}`)
    err.status = res.status
    err.code = data?.code
    throw err
  }
  return data
}

/** GET /rest/v1/<table>?<query> */
export async function select(table, query) {
  return parse(await fetch(`${url()}/rest/v1/${table}?${query}`, { headers: headers() }))
}

export async function insert(table, row) {
  return parse(await fetch(`${url()}/rest/v1/${table}`, {
    method: 'POST', headers: headers({ Prefer: 'return=representation' }), body: JSON.stringify(row),
  }))
}

/** PATCH con filtro; devuelve las filas cambiadas */
export async function update(table, filter, patch) {
  return parse(await fetch(`${url()}/rest/v1/${table}?${filter}`, {
    method: 'PATCH', headers: headers({ Prefer: 'return=representation' }), body: JSON.stringify(patch),
  }))
}

/** POST /rest/v1/rpc/<función> */
export async function rpc(fn, args = {}) {
  return parse(await fetch(`${url()}/rest/v1/rpc/${fn}`, { method: 'POST', headers: headers(), body: JSON.stringify(args) }))
}

export async function remove(table, filter) {
  return parse(await fetch(`${url()}/rest/v1/${table}?${filter}`, { method: 'DELETE', headers: headers() }))
}

/** Invita a una persona por email (Supabase Auth). Devuelve el usuario creado. */
export async function inviteUser(email, redirectTo, data = {}) {
  return parse(await fetch(`${url()}/auth/v1/invite?redirect_to=${encodeURIComponent(redirectTo)}`, {
    method: 'POST', headers: headers(), body: JSON.stringify({ email, data }),
  }))
}

/** Comprueba el token de la persona conectada y devuelve su ficha de equipo (o null) */
export async function staffFromRequest(req) {
  const auth = req.headers.authorization || ''
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : null
  if (!token) return null
  const res = await fetch(`${url()}/auth/v1/user`, { headers: { apikey: key(), Authorization: `Bearer ${token}` } })
  if (!res.ok) return null
  const user = await res.json()
  if (!user?.id) return null
  const rows = await select('staff', `id=eq.${user.id}&active=is.true&select=*`)
  return rows[0] || null
}

export const enc = encodeURIComponent

/** La base de datos con la clave de servicio, en forma de objeto (se puede cambiar por otra en pruebas) */
export const serviceDb = {
  select: (t, q) => select(t, q),
  insert: (t, r) => insert(t, r),
  update: (t, f, p) => update(t, f, p),
}

/** ¿Esta persona trabaja en esta clínica? (gerencia: en todas) */
export async function staffWorksIn(staff, centerId) {
  if (!staff || !centerId) return false
  if (staff.is_manager) return true
  const rows = await select('staff_centers', `staff_id=eq.${enc(staff.id)}&center_id=eq.${enc(centerId)}&select=center_id`)
  return rows.length > 0
}
