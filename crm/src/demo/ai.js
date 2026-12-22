// Versión de prueba: la IA corre en el navegador contra la base de datos de prueba.
// Solo las llamadas al modelo pasan por el servidor (/api/demo-ai), con un código de prueba.
import { DEMO_URL, demoFetch } from './server'

const CODE_KEY = 'crm.demoAiCode'

function demoCode() {
  let code = ''
  try { code = localStorage.getItem(CODE_KEY) || '' } catch { /* nada */ }
  if (!code) {
    code = (window.prompt('Para probar la IA en la versión de prueba, escribe el código de prueba que te ha dado Alejandro:') || '').trim()
    if (!code) throw new Error('Sin el código de prueba no se puede usar la IA.')
    try { localStorage.setItem(CODE_KEY, code) } catch { /* nada */ }
  }
  return code
}

/** Llama al modelo a través del servidor */
export const demoCallModel = (kind) => async ({ system, messages }) => {
  const res = await fetch('/api/demo-ai', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-demo-code': demoCode() },
    body: JSON.stringify({ kind, system, messages }),
  })
  const data = await res.json().catch(() => ({}))
  if (res.status === 401) { try { localStorage.removeItem(CODE_KEY) } catch { /* nada */ } }
  if (!res.ok) throw new Error(data.error || 'La IA no ha respondido')
  return data
}

/** Base de datos de prueba con los permisos de la persona conectada */
export function demoUserDb(token) {
  const call = async (path, { method = 'GET', body, prefer } = {}) => {
    const res = await demoFetch(`${DEMO_URL}/rest/v1/${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(prefer ? { Prefer: prefer } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const text = await res.text()
    const data = text ? JSON.parse(text) : null
    if (!res.ok) { const err = new Error(data?.message || `Error ${res.status}`); err.status = res.status; err.code = data?.code; throw err }
    return data
  }
  return {
    select: (t, q) => call(`${t}?${q}`),
    insert: (t, row) => call(t, { method: 'POST', body: row, prefer: 'return=representation' }),
    update: (t, f, patch) => call(`${t}?${f}`, { method: 'PATCH', body: patch, prefer: 'return=representation' }),
    rpc: (fn, args) => call(`rpc/${fn}`, { method: 'POST', body: args }),
  }
}
