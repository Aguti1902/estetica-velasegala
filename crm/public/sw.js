// Service worker del CRM: permite instalarlo como app y abrirlo aunque la conexión falle un momento.
// Nunca guarda datos de clientas: solo los archivos de la aplicación.
const CACHE = 'crm-app-v1'

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k)
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', (e) => {
  const req = e.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return
  // Páginas: primero la red; sin conexión, la última versión guardada
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then((res) => {
      const copy = res.clone(); caches.open(CACHE).then((c) => c.put('/', copy)); return res
    }).catch(() => caches.match('/')))
    return
  }
  // Archivos con huella (assets/…): se guardan y se sirven desde la caché
  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/brands/')) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)) }
      return res
    })))
  }
})
