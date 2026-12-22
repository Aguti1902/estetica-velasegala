import { ArrowUp, Check, RotateCcw, Sparkles, X } from 'lucide-react'
import { Fragment, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { callApi } from '../lib/supabase'
import { useSettings } from '../lib/settings'
import { useAuth } from '../lib/auth'

const SUGGESTIONS = [
  '¿Qué tenemos hoy en la agenda?',
  '¿Cuánto hemos facturado este mes?',
  'Clientas que no vienen desde hace 3 meses',
  'Cumpleaños de esta semana',
  'Busca a Laura y dime su próxima cita',
  '¿Qué productos se están acabando?',
]

const storeKey = (centerId) => `crm.asistente.${centerId}`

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
export default function AssistantPanel({ onClose }) {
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

  useEffect(() => { try { sessionStorage.setItem(storeKey(centerId), JSON.stringify(msgs.slice(-40))) } catch { /* sin espacio */ } }, [msgs, centerId])
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [msgs, busy])
  useEffect(() => { input.current?.focus() }, [])
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  async function ask(q) {
    const body = String(q || '').trim()
    if (!body || busy) return
    const next = [...msgs, { role: 'user', content: body }]
    setMsgs(next); setText(''); setBusy(true); setError('')
    try {
      const r = await callApi('/api/assistant', { body: { centerId, messages: next.map(({ role, content }) => ({ role, content })) } })
      setMsgs([...next, { role: 'assistant', content: r.reply, actions: r.actions || [] }])
      if (r.changed) window.dispatchEvent(new Event('crm:changed'))
    } catch (err) { setError(err.message) }
    setBusy(false)
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-label="Asistente">
      <div className="absolute inset-0 bg-black/30" onClick={onClose} />
      <section className="relative flex h-full w-full max-w-[460px] flex-col bg-surface shadow-2xl">
        <header className="flex items-center gap-3 border-b border-line px-5 py-4">
          <span className="grid h-9 w-9 place-items-center rounded-[10px] bg-night text-sand"><Sparkles size={17} /></span>
          <div className="flex-1">
            <p className="font-semibold">Asistente</p>
            <p className="text-xs text-muted">Pregunta o pide lo que necesites de {settings.center?.name}. Trabaja con tus permisos.</p>
          </div>
          {msgs.length > 0 && <button className="rounded-lg p-2 text-muted hover:bg-subtle" title="Empezar de nuevo" onClick={() => { setMsgs([]); setError('') }}><RotateCcw size={16} /></button>}
          <button className="rounded-lg p-2 text-muted hover:bg-subtle" onClick={onClose} aria-label="Cerrar"><X size={18} /></button>
        </header>

        <div className="flex-1 overflow-y-auto px-5 py-4 text-sm">
          {msgs.length === 0 && (
            <div className="space-y-4">
              <p className="text-muted">Hola, {staff?.full_name?.split(' ')[0]}. Puedo buscar clientas y su historial, mirar la agenda y los huecos, crear, mover o cancelar citas, apuntar notas y sacar cifras y listas. Antes de cambiar nada, te lo pregunto.</p>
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
            {busy && <li className="flex items-center gap-2 text-muted"><span className="h-2 w-2 animate-pulse rounded-full bg-accent" />Pensando…</li>}
          </ul>
          {error && <p className="mt-3 rounded-[10px] border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-800">{error}</p>}
          <div ref={end} />
        </div>

        <form onSubmit={(e) => { e.preventDefault(); ask(text) }} className="border-t border-line p-3">
          <div className="flex items-end gap-2 rounded-[12px] border border-line bg-white p-2 focus-within:border-accent">
            <textarea
              ref={input} rows={1} value={text} onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask(text) } }}
              placeholder="Pregunta o pide algo…" className="max-h-40 min-h-[36px] flex-1 resize-none bg-transparent px-2 py-1.5 text-sm outline-none"
            />
            <button className="grid h-9 w-9 place-items-center rounded-[9px] bg-night text-white disabled:opacity-40" disabled={busy || !text.trim()} aria-label="Enviar"><ArrowUp size={17} /></button>
          </div>
        </form>
      </section>
    </div>
  )
}
