import { MessageSquareText, Mic, MicOff, PhoneOff } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { callApi } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { openMic, speak, speakable, stopSpeaking, unlockSpeech } from '../lib/voice'

// Conversación por voz con Alba, como una llamada: el micrófono queda abierto, Alba nota cuándo
// has terminado de hablar, contesta en voz alta y puedes cortarla hablando. Mientras tanto el CRM
// sigue a la vista y Alba te lleva a las pantallas de lo que estáis hablando.

const SILENCE_MS = 1100 // pausa que cuenta como «he terminado de hablar»
const BYE = /^(adi[oó]s|hasta luego|hasta ma[ñn]ana|cuelga|colgar|termina|terminar|para de escuchar|nada m[aá]s|eso es todo|ya est[aá],? gracias|gracias,? (eso es todo|ya est[aá]))\b/i

const historyKey = (centerId) => `crm.asistente.${centerId}`
const readHistory = (centerId) => { try { return JSON.parse(sessionStorage.getItem(historyKey(centerId)) || '[]') } catch { return [] } }
const writeHistory = (centerId, msgs) => { try { sessionStorage.setItem(historyKey(centerId), JSON.stringify(msgs.slice(-40))) } catch { /* sin espacio */ } }

const words = (t) => String(t).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').match(/[a-zñ0-9]+/g) || []

/** ¿Lo que oye el micrófono es la propia Alba (eco del altavoz) o la persona interrumpiendo? */
function isOwnEcho(heard, spoken) {
  const h = words(heard)
  if (h.length < 3) return true // demasiado corto para cortarla
  const said = new Set(words(spoken))
  const overlap = h.filter((w) => said.has(w)).length / h.length
  return overlap >= 0.5
}

export default function VoiceCall({ centerId, onEnd, onOpenChat }) {
  const { staff } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [phase, setPhaseState] = useState('starting') // listening | thinking | speaking | muted
  const [heard, setHeard] = useState('')
  const [said, setSaid] = useState('')
  const [error, setError] = useState('')

  const phaseRef = useRef('starting')
  const setPhase = useCallback((p) => { phaseRef.current = p; setPhaseState(p) }, [])
  const mic = useRef(null)
  const timer = useRef(null)
  const buffer = useRef('')
  const spoken = useRef('')
  const screen = useRef('')
  useEffect(() => { screen.current = location.pathname + location.search }, [location])
  const alive = useRef(true)

  const turn = useRef(0)
  const say = useCallback(async (text) => {
    const mine = ++turn.current
    spoken.current = speakable(text)
    setSaid(spoken.current)
    setPhase('speaking')
    await speak(text)
    if (!alive.current || mine !== turn.current || phaseRef.current !== 'speaking') return
    mic.current?.reset()
    buffer.current = ''
    setHeard('')
    setPhase('listening')
  }, [setPhase])

  const hangUp = useCallback(() => {
    alive.current = false
    clearTimeout(timer.current)
    mic.current?.stop()
    stopSpeaking()
    onEnd()
  }, [onEnd])

  const send = useCallback(async (text) => {
    const body = text.trim()
    mic.current?.reset()
    buffer.current = ''
    if (!body) return
    if (BYE.test(body)) {
      setHeard(body)
      await say('¡Hasta luego!')
      hangUp()
      return
    }
    setPhase('thinking')
    const next = [...readHistory(centerId), { role: 'user', content: body }]
    writeHistory(centerId, next)
    try {
      const r = await callApi('/api/assistant', { body: { centerId, voice: true, screen: screen.current, messages: next.map(({ role, content }) => ({ role, content })) } })
      if (!alive.current) return
      writeHistory(centerId, [...next, { role: 'assistant', content: r.reply, actions: r.actions || [] }])
      if (r.navigate && r.navigate !== screen.current) navigate(r.navigate)
      if (r.changed) window.dispatchEvent(new Event('crm:changed'))
      window.dispatchEvent(new Event('crm:assistant'))
      await say(r.reply)
    } catch (err) {
      if (!alive.current) return
      await say(`Perdona, no me ha llegado bien. ${err.message || ''}`)
    }
  }, [centerId, navigate, say, hangUp, setPhase])

  // Lo que va entrando por el micrófono
  const onSpeech = useCallback((all, latest) => {
    const p = phaseRef.current
    let text = all
    if (p === 'muted' || p === 'thinking' || !text) return
    if (p === 'speaking') {
      if (isOwnEcho(latest, spoken.current)) return
      // La persona la ha interrumpido: se queda solo con lo que acaba de decir
      turn.current++
      stopSpeaking()
      mic.current?.reset(true)
      text = latest
      setPhase('listening')
    }
    buffer.current = text
    setHeard(text)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => { if (phaseRef.current === 'listening') send(buffer.current) }, SILENCE_MS)
  }, [send, setPhase])

  const micError = (m) => { setError(m); setPhase('muted'); mic.current = null }

  useEffect(() => {
    alive.current = true
    unlockSpeech()
    mic.current = openMic({ onSpeech, onError: micError })
    const first = staff?.full_name?.split(' ')[0]
    say(first ? `Hola, ${first}. Dime.` : 'Hola. Dime.')
    return () => { alive.current = false; clearTimeout(timer.current); mic.current?.stop(); stopSpeaking() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function toggleMute() {
    if (phase === 'muted') {
      setError('')
      if (!mic.current) mic.current = openMic({ onSpeech, onError: micError })
      mic.current?.reset()
      buffer.current = ''
      setHeard('')
      setPhase('listening')
    } else {
      clearTimeout(timer.current)
      stopSpeaking()
      setPhase('muted')
    }
  }

  // Tocar a Alba mientras habla la corta
  function tapOrb() {
    if (phase === 'speaking') { turn.current++; stopSpeaking(); mic.current?.reset(); buffer.current = ''; setHeard(''); setPhase('listening') }
    else if (phase === 'muted') toggleMute()
  }

  const label = { starting: 'Conectando…', listening: heard ? 'Te escucho…' : 'Te escucho', thinking: 'Alba está en ello…', speaking: 'Alba habla · háblale para cortarla', muted: 'Micrófono en pausa' }[phase]
  const caption = error || (phase === 'speaking' ? said : heard)

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(76px+env(safe-area-inset-bottom))] z-40 flex justify-center px-3 md:bottom-6 md:pl-64" role="region" aria-label="Conversación con Alba">
      <div className="pointer-events-auto flex w-full max-w-[560px] items-center gap-3 rounded-[22px] bg-night p-2.5 pr-3 text-white shadow-2xl shadow-black/30 ring-1 ring-white/10">
        <button onClick={tapOrb} className="relative grid h-12 w-12 shrink-0 place-items-center" aria-label={phase === 'speaking' ? 'Cortar a Alba' : 'Alba'}>
          <Orb phase={phase} />
        </button>
        <div className="min-w-0 flex-1" aria-live="polite">
          <p className={`text-[12px] font-medium ${error ? 'text-red-300' : 'text-sand'}`}>{error ? 'No te oigo' : label}</p>
          <p className="line-clamp-2 text-[14px] leading-snug text-white/90">{caption || (phase === 'listening' ? 'Habla con normalidad, como por teléfono.' : '')}</p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button onClick={toggleMute} className={`grid h-10 w-10 place-items-center rounded-full ${phase === 'muted' ? 'bg-white text-night' : 'bg-white/10 hover:bg-white/20'}`} aria-label={phase === 'muted' ? 'Activar micrófono' : 'Pausar micrófono'} title={phase === 'muted' ? 'Activar micrófono' : 'Pausar micrófono'}>
            {phase === 'muted' ? <MicOff size={18} /> : <Mic size={18} />}
          </button>
          <button onClick={onOpenChat} className="grid h-10 w-10 place-items-center rounded-full bg-white/10 hover:bg-white/20 max-sm:hidden" aria-label="Ver la conversación escrita" title="Ver la conversación escrita"><MessageSquareText size={18} /></button>
          <button onClick={hangUp} className="grid h-10 w-10 place-items-center rounded-full bg-red-500 hover:bg-red-600" aria-label="Terminar la conversación" title="Terminar"><PhoneOff size={18} /></button>
        </div>
      </div>
    </div>
  )
}

/** El círculo de Alba: respira cuando escucha, gira cuando piensa y vibra cuando habla */
function Orb({ phase }) {
  return (
    <span className="relative grid h-12 w-12 place-items-center">
      {phase === 'listening' && <span className="absolute inset-0 animate-ping rounded-full bg-sand/25 [animation-duration:2s]" />}
      {phase === 'thinking' && <span className="absolute inset-0 animate-spin rounded-full border-2 border-sand/20 border-t-sand [animation-duration:900ms]" />}
      <span className={`relative grid h-10 w-10 place-items-center rounded-full transition ${phase === 'muted' ? 'bg-white/15' : 'bg-gradient-to-br from-[#e9d6bb] to-[#b98d5f]'}`}>
        {phase === 'speaking'
          ? <span className="flex h-4 items-center gap-[3px]">{[0, 1, 2, 3].map((i) => <span key={i} className="w-[3px] animate-[alba-bar_0.9s_ease-in-out_infinite] rounded-full bg-night" style={{ animationDelay: `${i * 0.12}s` }} />)}</span>
          : <span className={`h-2.5 w-2.5 rounded-full ${phase === 'muted' ? 'bg-white/50' : 'bg-night'}`} />}
      </span>
    </span>
  )
}
