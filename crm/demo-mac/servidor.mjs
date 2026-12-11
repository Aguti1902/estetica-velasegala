// Servidor mínimo para abrir la versión de prueba del CRM en este ordenador.
// No necesita instalar nada: solo Node.js. Solo escucha en este ordenador (127.0.0.1).
import { createServer } from 'node:http'
import { readFile, stat } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import { exec } from 'node:child_process'

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), 'app')
const PORT = Number(process.env.PORT || 5180)
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.wasm': 'application/wasm', '.data': 'application/octet-stream', '.gz': 'application/gzip', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webp': 'image/webp', '.woff2': 'font/woff2',
}

const server = createServer(async (req, res) => {
  try {
    const path = decodeURIComponent(new URL(req.url, 'http://x').pathname)
    let file = normalize(join(ROOT, path))
    if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end() }
    let info = await stat(file).catch(() => null)
    if (!info || info.isDirectory()) { file = join(ROOT, 'index.html'); info = await stat(file) } // páginas del CRM
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream', 'Cache-Control': file.endsWith('index.html') ? 'no-cache' : 'public, max-age=31536000' })
    res.end(await readFile(file))
  } catch {
    res.writeHead(500); res.end('Error')
  }
})

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.log(`El CRM ya está abierto en http://localhost:${PORT}`)
    if (!process.env.NO_OPEN) exec(`open http://localhost:${PORT}`)
    process.exit(0)
  }
  throw err
})

server.listen(PORT, '127.0.0.1', () => {
  const url = `http://localhost:${PORT}`
  console.log(`\n  CRM Clíniques Vela-Segalà · versión de prueba\n  Abierto en ${url}\n\n  Para cerrarlo, cierra esta ventana.\n`)
  if (!process.env.NO_OPEN) exec(`open ${url}`)
})
