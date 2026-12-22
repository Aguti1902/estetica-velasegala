import { ArrowUp, AudioLines, Check, Mic, MicOff, RotateCcw, Sparkles, Volume2, VolumeX, X } from 'lucide-react'
import { Fragment, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { callApi, ttsHeaders } from '../lib/supabase'

setVoiceAuth(ttsHeaders)
import { useSettings } from '../lib/settings'
import { useAuth } from '../lib/auth'
import { canListen, canSpeak, listen, setVoiceAuth, speak, stopSpeaking, unlockSpeech } from '../lib/voice'

const SUGGESTIONS = [
  '¿Qué tenemos hoy en la agenda?',
  '¿Cuánto hemos facturado este mes?',
  'Clientas que no vienen desde hace 3 meses',
  'Cumpleaños de esta semana',
  'Busca a Laura y dime su próxima cita',
  '¿Qué productos se están acabando?',
]

const storeKey = (centerId) => `crm.asistente.${centerId}`
const VOICE_KEY = 'crm.alba.voz'

/** Negritas, enlaces internos y listas, lo justo para leer bien las respuestas */
function Inline({ text, onNavigate }) {
  const parts = String(text).split(/(\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/g)
  return parts.map((p, i) => {
    const b = p.match(/^\*\*([^*]+)\*\*$/)
    if (b) return <b key={i}>{b[1]}</b>
    const l = p.match(/^\[([^\]]+)\]\(([^)]+)\)$/)
    if (l) return l[2].startsWith('/') ? <Link key={i} to={l[2]} onClick={onNavigate} className="font-medium text-accent underline-offset-2 hover:underline">{l[1]}</Link> : <Fragment key={i}>{l[1]}</Fragment>
    return <Fragment key={i}>{p}</Fragment>
  })
}

function Rich({ text, onNavigate }) {
  const blocks = []
  for (const line of String(text || '').split('\n')) {
    const item = line.match(/^\s*(?:[-•*]|\d+\.)\s+(.*)$/)
    if (item) {
      const last = blocks[blocks.length - 1]
      if (last?.type === 'list') last.items.push(item[1])
      else blocks.push({ type: 'list', items: [item[1]] })
    } else if (line.trim()) blocks.push({ type: 'p', text: line.replace(/^#+\s*/, '') })
  }
  return blocks.map((b, i) => (b.type === 'list'
    ? <ul key={i} className="my-1 list-disc space-y-0.5 pl-5">{b.items.map((t, j) => <li key={j}><Inline text={t} onNavigate={onNavigate} /></li>)}</ul>
    : <p key={i} className="my-1"><Inline text={b.text} onNavigate={onNavigate} /></p>))
}

/** El asistente del CRM: se le pregunta o se le pide algo y lo hace con tus permisos */
export default function AssistantPanel({ onClose, onStartCall }) {
  const settings = useSettings()
  const { staff } = useAuth()
  const centerId = settings.center?.id
  const [msgs, setMsgs] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem(storeKey(centerId)) || '[]') } catch { return [] }
  })
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const end = useRef(null)
  const input = useRef(null)
  // Voz: «talk» lee las respuestas en voz alta; «handsFree» vuelve a escuchar después de hablar
  const [voiceOn, setVoiceOn] = useState(() => { try { return localStorage.getItem(VOICE_KEY) === '1' } catch { return false } })
  const [handsFree, setHandsFree] = useState(false)
  const [listening, setListening] = useState(false)
  const rec = useRef(null)
  const handsFreeRef = useRef(false)
  handsFreeRef.current = handsFree

  useEffect(() => { try { sessionStorage.setItem(storeKey(centerId), JSON.stringify(msgs.slice(-40))) } catch { /* sin espacio */ } }, [msgs, centerId])
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [msgs, busy])
  useEffect(() => { input.current?.focus() }, [])
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('keydown', onKey); rec.current?.abort(); stopSpeaking() }
  }, [onClose])
  useEffect(() => { try { localStorage.setItem(VOICE_KEY, voiceOn ? '1' : '0') } catch { /* nada */ } }, [voiceOn])

  function startListening() {
    if (busy) return
    unlockSpeech()
    stopSpeaking()
    setError('')
    setListening(true)
    rec.current = listen({
      onText: (t) => setText(t),
      onError: (m) => { setError(m); setHandsFree(false) },
      onEnd: (t) => {
        setListening(false)
        rec.current = null
        if (t) ask(t, { spoken: true })
        else if (handsFreeRef.current) setHandsFree(false) // silencio: se acaba el modo manos libres
      },
    })
    if (!rec.current) setListening(false)
  }
  function stopListening() { rec.current?.stop() }
  function toggleHandsFree() {
    if (handsFree) { setHandsFree(false); rec.current?.abort(); stopSpeaking(); return }
    setHandsFree(true); setVoiceOn(true); startListening()
  }

  async function ask(q, { spoken = false } = {}) {
    const body = String(q || '').trim()
    if (!body || busy) return
    if (voiceOn) unlockSpeech()
    const next = [...msgs, { role: 'user', content: body }]
    setMsgs(next); setText(''); setBusy(true); setError('')
    try {
      const r = await callApi('/api/assistant', { body: { centerId, messages: next.map(({ role, content }) => ({ role, content })) } })
      setMsgs([...next, { role: 'assistant', content: r.reply, actions: r.actions || [] }])
      if (r.changed) window.dispatchEvent(new Event('crm:changed'))
      setBusy(false)
      if (voiceOn || spoken) {
        await speak(r.reply)
        if (handsFreeRef.current) startListening()
      }
      return
    } catch (err) { setError(err.message); setHandsFree(false) }
    setBusy(false)
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-label="Asistente">
      <div className="absolute inset-0 bg-black/30" onClick={onClose} />
      <section className="relative flex h-full w-full max-w-[460px] flex-col bg-surface shadow-2xl">
        <header className="flex items-center gap-3 border-b border-line px-5 py-4">
          <span className="grid h-9 w-9 place-items-center rounded-[10px] bg-night text-sand"><Sparkles size={17} /></span>
          <div className="flex-1">
            <p className="font-semibold">Alba</p>
            <p className="text-xs text-muted">Tu asistente de {settings.center?.name}. Escríbele o háblale; trabaja con tus permisos.</p>
          </div>
          {canSpeak && (
            <button className={`rounded-lg p-2 hover:bg-subtle ${voiceOn ? 'text-accent' : 'text-muted'}`} title={voiceOn ? 'Alba lee sus respuestas en voz alta' : 'Alba no habla'} aria-pressed={voiceOn}
              onClick={() => { if (voiceOn) stopSpeaking(); setVoiceOn(!voiceOn) }}>{voiceOn ? <Volume2 size={17} /> : <VolumeX size={17} />}</button>
          )}
          {msgs.length > 0 && <button className="rounded-lg p-2 text-muted hover:bg-subtle" title="Empezar de nuevo" onClick={() => { setMsgs([]); setError('') }}><RotateCcw size={16} /></button>}
          <button className="rounded-lg p-2 text-muted hover:bg-subtle" onClick={onClose} aria-label="Cerrar"><X size={18} /></button>
        </header>

        <div className="flex-1 overflow-y-auto px-5 py-4 text-sm">
          {msgs.length === 0 && (
            <div className="space-y-4">
              <p className="text-muted">Hola, {staff?.full_name?.split(' ')[0]}, soy Alba. Puedo buscar clientas y su historial, mirar la agenda y los huecos, crear, mover o cancelar citas, apuntar notas y sacar cifras y listas. Antes de cambiar nada, te lo pregunto.</p>
              {canListen && (
                <button onClick={() => (onStartCall ? onStartCall() : toggleHandsFree())} className="flex w-full items-center gap-3 rounded-[12px] border border-line p-3 text-left hover:border-accent hover:bg-accent-soft">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-night text-sand"><AudioLines size={18} /></span>
                  <span><b className="block text-sm">Hablar con Alba</b><span className="text-[13px] text-muted">Una conversación normal, como por teléfono: le hablas sin pulsar nada, te contesta y va abriendo las pantallas. Puedes cortarla hablando.</span></span>
                </button>
              )}
              <div className="flex flex-wrap gap-2">
                {SUGGESTIONS.map((s) => <button key={s} onClick={() => ask(s)} className="rounded-full border border-line px-3 py-1.5 text-left text-[13px] hover:border-accent hover:bg-accent-soft">{s}</button>)}
              </div>
            </div>
          )}
          <ul className="space-y-3">
            {msgs.map((m, i) => (
              <li key={i} className={m.role === 'user' ? 'ml-auto max-w-[85%] rounded-xl bg-night px-3 py-2 text-white' : 'max-w-[95%] leading-relaxed'}>
                {m.role === 'user' ? <p className="whitespace-pre-line">{m.content}</p> : <Rich text={m.content} onNavigate={() => {}} />}
                {m.actions?.length > 0 && (
                  <ul className="mt-2 space-y-1 rounded-[10px] border border-emerald-200 bg-emerald-50 px-3 py-2 text-[13px] text-emerald-900">
                    {m.actions.map((a, j) => <li key={j} className="flex gap-2"><Check size={14} className="mt-0.5 shrink-0" />{a}</li>)}
                  </ul>
                )}
              </li>
            ))}
            {busy && <li className="flex items-center gap-2 text-muted"><span className="h-2 w-2 animate-pulse rounded-full bg-accent" />Alba está pensando…</li>}
            {listening && <li className="flex items-center gap-2 text-accent"><span className="h-2 w-2 animate-ping rounded-full bg-accent" />Te escucho…</li>}
          </ul>
          {error && <p className="mt-3 rounded-[10px] border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-800">{error}</p>}
          <div ref={end} />
        </div>

        {handsFree && (
          <div className="flex items-center justify-between gap-2 border-t border-line bg-accent-soft px-4 py-2 text-[13px] text-accent">
            <span className="flex items-center gap-2"><AudioLines size={15} />Manos libres: Alba te escucha y te contesta en voz alta</span>
            <button className="font-medium underline-offset-2 hover:underline" onClick={toggleHandsFree}>Parar</button>
          </div>
        )}
        <form onSubmit={(e) => { e.preventDefault(); ask(text) }} className="border-t border-line p-3 pb-[max(12px,env(safe-area-inset-bottom))]">
          <div className="flex items-end gap-2 rounded-[12px] border border-line bg-white p-2 focus-within:border-accent">
            <textarea
              ref={input} rows={1} value={text} onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(text) } }}
              placeholder={listening ? 'Te escucho…' : 'Escribe o pulsa el micrófono…'} className="max-h-40 min-h-[36px] flex-1 resize-none bg-transparent px-2 py-1.5 text-sm outline-none"
            />
            {canListen && (
              <button type="button" onClick={listening ? stopListening : startListening} disabled={busy}
                className={`grid h-9 w-9 place-items-center rounded-[9px] disabled:opacity-40 ${listening ? 'animate-pulse bg-accent text-white' : 'border border-line text-ink hover:bg-subtle'}`}
                aria-label={listening ? 'Dejar de escuchar' : 'Hablar'}>{listening ? <MicOff size={17} /> : <Mic size={17} />}</button>
            )}
            <button className="grid h-9 w-9 place-items-center rounded-[9px] bg-night text-white disabled:opacity-40" disabled={busy || !text.trim()} aria-label="Enviar"><ArrowUp size={17} /></button>
          </div>
        </form>
      </section>
    </div>
  )
}
