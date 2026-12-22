// Acceso a Supabase COMO la persona conectada: se aplican sus permisos (RLS) igual que en el CRM.
// Lo usa el asistente para que solo pueda ver y hacer lo que esa persona puede ver y hacer.

const url = () => process.env.SUPABASE_URL
const apikey = () => process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY

async function parse(res) {
  const text = await res.text()
  const data = text ? JSON.parse(text) : null
  if (!res.ok) {
    const err = new Error(data?.message || data?.msg || `Error ${res.status}`)
    err.status = res.status
    err.code = data?.code
    throw err
  }
  return data
}

export const tokenFromRequest = (req) => {
  const auth = req.headers.authorization || ''
  return auth.startsWith('Bearer ') ? auth.slice(7) : null
}

/** Cliente de base de datos con el token de la persona */
export function userDb(token) {
  const headers = (extra = {}) => ({ apikey: apikey(), Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...extra })
  return {
    select: async (table, query) => parse(await fetch(`${url()}/rest/v1/${table}?${query}`, { headers: headers() })),
    insert: async (table, row) => parse(await fetch(`${url()}/rest/v1/${table}`, { method: 'POST', headers: headers({ Prefer: 'return=representation' }), body: JSON.stringify(row) })),
    update: async (table, filter, patch) => parse(await fetch(`${url()}/rest/v1/${table}?${filter}`, { method: 'PATCH', headers: headers({ Prefer: 'return=representation' }), body: JSON.stringify(patch) })),
    rpc: async (fn, args) => parse(await fetch(`${url()}/rest/v1/rpc/${fn}`, { method: 'POST', headers: headers(), body: JSON.stringify(args) })),
  }
}
