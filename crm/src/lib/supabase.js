import { createClient } from '@supabase/supabase-js'

/** Versión de prueba: todo funciona dentro del navegador, sin Supabase ni servidor */
export const DEMO = import.meta.env.VITE_DEMO === '1'
const DEMO_URL = 'https://demo.local'

// En la versión de prueba, la base de datos se carga solo cuando hace falta
let demoMod = null
const demo = () => (demoMod ||= (import.meta.env.VITE_DEMO === '1' ? import('../demo/server.js') : Promise.reject(new Error('Sin versión de prueba'))))
const demoFetch = async (input, init) => (await demo()).demoFetch(input, init)

const url = DEMO ? DEMO_URL : import.meta.env.VITE_SUPABASE_URL
const key = DEMO ? 'demo' : import.meta.env.VITE_SUPABASE_ANON_KEY

export const supabaseConfigured = Boolean(url && key)

export const supabase = supabaseConfigured
  ? createClient(url, key, {
    auth: { persistSession: true, autoRefreshToken: !DEMO },
    ...(DEMO ? { global: { fetch: demoFetch } } : {}),
  })
  : null

if (DEMO && supabase) {
  // Sin avisos en directo: la agenda se refresca sola al guardar
  const fake = { on() { return fake }, subscribe() { return fake }, unsubscribe() {} }
  supabase.channel = () => fake
  supabase.removeChannel = async () => 'ok'
  // Fotos guardadas dentro de la base de datos de prueba
  const realFrom = supabase.storage.from.bind(supabase.storage)
  supabase.storage.from = (bucket) => {
    if (bucket !== 'fotos') return realFrom(bucket)
    const call = (name) => async (...args) => {
      const { data } = await supabase.auth.getSession()
      const s = await (await demo()).demoStorage(data.session?.access_token)
      return s[name](...args)
    }
    return { upload: call('upload'), createSignedUrls: call('createSignedUrls'), remove: call('remove') }
  }
}

/** Prepara la base de datos de prueba (la primera vez tarda unos segundos) */
export const demoWarmUp = () => demo().then((m) => m.getDb())

/** Borra los datos de prueba y los vuelve a crear */
export async function resetDemoData() {
  await (await demo()).resetDemo()
  window.location.href = '/'
}

/** Cabeceras para pedir la voz de Alba al servidor (o null si no se puede) */
export async function ttsHeaders() {
  if (DEMO) {
    let code = ''
    try { code = localStorage.getItem('crm.demoAiCode') || '' } catch { /* nada */ }
    return code ? { 'x-demo-code': code } : null
  }
  const { data } = await supabase.auth.getSession()
  return data.session ? { Authorization: `Bearer ${data.session.access_token}` } : null
}

/** Llama a una función del servidor del CRM con la sesión de la persona conectada */
export async function callApi(path, { method = 'POST', body } = {}) {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  if (DEMO) {
    const r = await (await demo()).demoApi(path, body, token)
    if (r.status >= 400) throw new Error(r.body?.error || 'No se ha podido completar la acción')
    return r.body
  }
  const res = await fetch(path, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: body ? JSON.stringify(body) : undefined,
  })
  const json = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(json.error || 'No se ha podido completar la acción')
  return json
}
