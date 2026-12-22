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

/** Lee un texto en voz alta. Devuelve una promesa que acaba al terminar de hablar. */
export function speak(text) {
  if (!canSpeak) return Promise.resolve()
  const t = speakable(text)
  if (!t) return Promise.resolve()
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

export const stopSpeaking = () => { if (canSpeak) window.speechSynthesis.cancel() }

/** iPhone: la voz solo se puede usar si antes ha habido un toque; se «desbloquea» al pulsar */
let unlocked = false
export function unlockSpeech() {
  if (unlocked || !canSpeak) return
  unlocked = true
  try { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; window.speechSynthesis.speak(u) } catch { /* nada */ }
}
