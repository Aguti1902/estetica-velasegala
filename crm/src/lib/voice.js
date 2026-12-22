// Voz de Alba: escuchar (reconocimiento de voz del navegador) y hablar (síntesis de voz).
// Funciona en Chrome, Edge y Safari (iPhone incluido). No envía audio a ningún sitio nuestro:
// el navegador convierte la voz en texto y Alba recibe el texto como si lo hubieras escrito.

const Recognition = typeof window !== 'undefined' ? window.SpeechRecognition || window.webkitSpeechRecognition : null
export const canListen = Boolean(Recognition)
export const canSpeak = typeof window !== 'undefined' && 'speechSynthesis' in window

/** Escucha una frase. onText recibe el texto parcial; devuelve un objeto para pararlo. */
export function listen({ onText, onEnd, onError, lang = 'es-ES' }) {
  if (!Recognition) { onError?.('Este navegador no reconoce la voz. Prueba con Chrome o Safari.'); return null }
  const rec = new Recognition()
  rec.lang = lang
  rec.interimResults = true
  rec.continuous = false
  rec.maxAlternatives = 1
  let finalText = ''
  rec.onresult = (e) => {
    let interim = ''
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const t = e.results[i][0].transcript
      if (e.results[i].isFinal) finalText += t
      else interim += t
    }
    onText?.((finalText + interim).trim())
  }
  rec.onerror = (e) => {
    const msg = { 'not-allowed': 'Hay que dar permiso al micrófono para hablar con Alba.', 'no-speech': '', 'aborted': '', 'audio-capture': 'No encuentro el micrófono.', network: 'Sin conexión para reconocer la voz.' }[e.error]
    if (msg) onError?.(msg)
  }
  rec.onend = () => onEnd?.(finalText.trim())
  try { rec.start() } catch { /* ya estaba escuchando */ }
  return { stop: () => { try { rec.stop() } catch { /* nada */ } }, abort: () => { try { rec.abort() } catch { /* nada */ } } }
}

/**
 * Micrófono abierto para conversar: escucha sin parar (se reinicia solo si el navegador lo corta).
 * onSpeech(texto) recibe lo que se va diciendo desde el último reset().
 */
export function openMic({ onSpeech, onError, lang = 'es-ES' }) {
  if (!Recognition) { onError?.('Este navegador no reconoce la voz. Prueba con Chrome o Safari.'); return null }
  let rec = null
  let alive = true
  let base = 0
  let length = 0
  let restarts = []
  const begin = () => {
    if (!alive) return
    const now = Date.now()
    restarts = restarts.filter((t) => now - t < 4000)
    if (restarts.length > 6) { alive = false; onError?.('El micrófono se corta todo el rato. Revisa la conexión o el permiso del micrófono.'); return }
    restarts.push(now)
    rec = new Recognition()
    rec.lang = lang
    rec.continuous = true
    rec.interimResults = true
    rec.maxAlternatives = 1
    base = 0
    length = 0
    rec.onresult = (e) => {
      length = e.results.length
      let text = ''
      for (let i = base; i < e.results.length; i++) text += e.results[i][0].transcript
      const latest = e.results[e.results.length - 1]?.[0]?.transcript || ''
      onSpeech?.(text.replace(/\s+/g, ' ').trim(), latest.trim())
    }
    rec.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { alive = false; onError?.('Hay que dar permiso al micrófono para hablar con Alba.') }
      else if (e.error === 'audio-capture') { alive = false; onError?.('No encuentro el micrófono.') }
    }
    rec.onend = () => { if (alive) setTimeout(begin, 120) }
    try { rec.start() } catch { /* ya estaba escuchando */ }
  }
  begin()
  return {
    /** Lo dicho hasta ahora ya está atendido: lo siguiente empieza de cero (o desde la última frase) */
    reset(keepLast = false) { base = keepLast ? Math.max(0, length - 1) : length },
    stop() { alive = false; try { rec?.abort() } catch { /* nada */ } },
  }
}

/** Texto de Alba preparado para leerlo en voz alta (sin enlaces, asteriscos ni listas) */
export function speakable(text) {
  return String(text || '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_~#`>]/g, '')
    .replace(/^\s*[-•]\s+/gm, '')
    .replace(/(\d+),(\d{2}) ?€/g, '$1 con $2 euros')
    .replace(/€/g, ' euros')
    .replace(/\n{2,}/g, '. ')
    .replace(/\n/g, '. ')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

let voice = null
function pickVoice() {
  if (voice || !canSpeak) return voice
  const all = window.speechSynthesis.getVoices()
  // Una voz femenina en español de España si la hay
  const es = all.filter((v) => /^es(-ES)?/i.test(v.lang))
  voice = es.find((v) => /monica|mónica|paulina|helena|elvira|lucia|laura|google español/i.test(v.name) && /es-ES/i.test(v.lang))
    || es.find((v) => /es-ES/i.test(v.lang)) || es[0] || null
  return voice
}
if (canSpeak) window.speechSynthesis.onvoiceschanged = () => { voice = null; pickVoice() }

// ── Voz de ElevenLabs (la voz de Alba), con la del navegador como reserva ──
// Se pide frase a frase: la primera suena enseguida mientras se preparan las siguientes.
let player = null
let elevenOff = false
let headersFn = null
let generation = 0
/** El CRM le dice a la voz cómo autenticarse ante /api/tts */
export const setVoiceAuth = (fn) => { headersFn = fn }

/** Trozos de una o varias frases, de hasta ~220 letras */
export function chunks(t) {
  const parts = String(t).match(/[^.!?¿¡]*[.!?]+|[^.!?]+$/g)?.map((x) => x.trim()).filter(Boolean) || []
  const out = []
  for (const p of parts) {
    const last = out[out.length - 1]
    if (last && last.length + p.length < 220 && (out.length > 1 || last.length < 60)) out[out.length - 1] = `${last} ${p}`
    else out.push(p)
  }
  return out
}

async function fetchAudio(t) {
  if (elevenOff || !headersFn || typeof Audio === 'undefined') return null
  const headers = await headersFn().catch(() => null)
  if (!headers) return null
  try {
    const res = await fetch('/api/tts', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ text: t }) })
    if (res.status === 503 || res.status === 404) { elevenOff = true; return null }
    if (!res.ok) return null
    return URL.createObjectURL(await res.blob())
  } catch { return null }
}

function play(url, gen) {
  if (gen !== generation) return Promise.resolve(false)
  player ||= new Audio()
  player.src = url
  return new Promise((resolve) => {
    const done = () => { URL.revokeObjectURL(url); resolve(true) }
    player.onended = done
    player.onerror = done
    player.onpause = () => { if (gen !== generation) done() }
    player.play().catch(() => { URL.revokeObjectURL(url); resolve(false) })
  })
}

/** Lee un texto en voz alta. Devuelve una promesa que acaba al terminar (o al cortarla). */
export async function speak(text) {
  const t = speakable(text)
  if (!t) return
  stopSpeaking()
  const gen = generation
  const parts = chunks(t)
  const pending = parts.map(() => null)
  const get = (i) => (pending[i] ||= fetchAudio(parts[i]))
  const first = await get(0)
  if (gen !== generation) return
  if (!first) return speakBrowser(t)
  if (parts.length > 1) get(1)
  for (let i = 0; i < parts.length; i++) {
    const url = i === 0 ? first : await get(i)
    if (gen !== generation) { if (url) URL.revokeObjectURL(url); return }
    if (parts[i + 1]) get(i + 1)
    if (!url) { await speakBrowser(parts.slice(i).join(' ')); return }
    await play(url, gen)
  }
}

function speakBrowser(t) {
  if (!canSpeak) return Promise.resolve()
  window.speechSynthesis.cancel()
  const gen = generation
  return new Promise((resolve) => {
    const u = new SpeechSynthesisUtterance(t)
    u.lang = 'es-ES'
    const v = pickVoice()
    if (v) u.voice = v
    u.rate = 1.04
    u.onend = resolve
    u.onerror = resolve
    if (gen !== generation) return resolve()
    window.speechSynthesis.speak(u)
  })
}

export const stopSpeaking = () => {
  generation++
  if (canSpeak) window.speechSynthesis.cancel()
  if (player) { try { player.pause() } catch { /* nada */ } }
}

/** iPhone: la voz solo se puede usar si antes ha habido un toque; se «desbloquea» al pulsar */
let unlocked = false
const SILENCE = 'data:audio/mpeg;base64,SUQzBAAAAAAAI1RTU0UAAAAPAAADTGF2ZjYwLjE2LjEwMAAAAAAAAAAAAAAA//NwwAAAAAAAAAAAAEluZm8AAAAPAAAABgAAAykAWlpaWlpaWlpaWlpaWlpaWnt7e3t7e3t7e3t7e3t7e3t7nJycnJycnJycnJycnJycnL29vb29vb29vb29vb29vb293t7e3t7e3t7e3t7e3t7e3t7/////////////////////AAAAAExhdmM2MC4zMQAAAAAAAAAAAAAAACQCowAAAAAAAAMpso+sIAAAAAAAAAAAAAAAAAD/80DEAAAAA0gAAAAATEFNRTMuMTAwVVVVVVVVVVVVVUxBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVf/zQsRbAAADSAAAAABVVVVVVVVVVVVVVVVVVVVVVVVVVUxBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVf/zQMSkAAADSAAAAABVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//NCxKMAAANIAAAAAFVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//NAxKQAAANIAAAAAFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVX/80LEowAAA0gAAAAAVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVU='
export function unlockSpeech() {
  if (unlocked) return
  unlocked = true
  if (canSpeak) { try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; window.speechSynthesis.speak(u) } catch { /* nada */ } }
  if (typeof Audio !== 'undefined') {
    try { player ||= new Audio(); player.src = SILENCE; player.play().catch(() => {}) } catch { /* nada */ }
  }
}
