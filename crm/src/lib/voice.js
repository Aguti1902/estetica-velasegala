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

// ── Voz de ElevenLabs (la voz clonada de Alba), con la del navegador como reserva ──
let player = null
let elevenOff = false
let headersFn = null
/** El CRM le dice a la voz cómo autenticarse ante /api/tts */
export const setVoiceAuth = (fn) => { headersFn = fn }

async function speakEleven(t) {
  if (elevenOff || !headersFn || typeof Audio === 'undefined') return false
  const headers = await headersFn().catch(() => null)
  if (!headers) return false
  let res
  try {
    res = await fetch('/api/tts', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ text: t }) })
  } catch { return false }
  if (res.status === 503 || res.status === 404) { elevenOff = true; return false }
  if (!res.ok) return false
  const url = URL.createObjectURL(await res.blob())
  player ||= new Audio()
  player.src = url
  return new Promise((resolve) => {
    const done = () => { URL.revokeObjectURL(url); resolve(true) }
    player.onended = done
    player.onerror = done
    player.play().catch(() => { URL.revokeObjectURL(url); resolve(false) })
  })
}

/** Lee un texto en voz alta. Devuelve una promesa que acaba al terminar de hablar. */
export async function speak(text) {
  const t = speakable(text)
  if (!t) return
  stopSpeaking()
  if (await speakEleven(t)) return
  return speakBrowser(t)
}

function speakBrowser(t) {
  if (!canSpeak) return Promise.resolve()
  window.speechSynthesis.cancel()
  return new Promise((resolve) => {
    const u = new SpeechSynthesisUtterance(t)
    u.lang = 'es-ES'
    const v = pickVoice()
    if (v) u.voice = v
    u.rate = 1.04
    u.onend = resolve
    u.onerror = resolve
    window.speechSynthesis.speak(u)
  })
}

export const stopSpeaking = () => {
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
