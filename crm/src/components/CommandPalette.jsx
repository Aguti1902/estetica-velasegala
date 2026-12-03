import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { BarChart3, Boxes, CalendarDays, CalendarPlus, CornerDownLeft, LayoutDashboard, MessageCircle, Search, User, Wallet } from 'lucide-react'
import { searchClients } from '../lib/data'
import { useAuth } from '../lib/auth'

const ACTIONS = [
  { label: 'Nueva cita', to: '/agenda?nueva=1', icon: CalendarPlus },
  { label: 'Ir a la agenda', to: '/agenda', icon: CalendarDays },
  { label: 'Ir al inicio', to: '/inicio', icon: LayoutDashboard },
  { label: 'Abrir la caja', to: '/caja', icon: Wallet },
  { label: 'Recordatorios de WhatsApp', to: '/mensajes', icon: MessageCircle },
  { label: 'Inventario', to: '/inventario', icon: Boxes },
  { label: 'Informes', to: '/informes', icon: BarChart3, admin: true },
]

/** Buscador rápido (⌘K): clientas por nombre o teléfono y accesos directos */
export default function CommandPalette({ onClose }) {
  const nav = useNavigate()
  const { isAdmin } = useAuth()
  const [q, setQ] = useState('')
  const [clients, setClients] = useState([])
  const [index, setIndex] = useState(0)
  const inputRef = useRef(null)

  useEffect(() => { inputRef.current?.focus() }, [])
  useEffect(() => {
    if (q.trim().length < 2) return
    let cancelled = false
    const t = setTimeout(() => {
      searchClients(q, { limit: 6 }).then((r) => { if (!cancelled) setClients(r) }).catch(() => {})
    }, 150)
    return () => { cancelled = true; clearTimeout(t) }
  }, [q])

  const results = useMemo(() => {
    const term = q.trim().toLowerCase()
    const acts = ACTIONS.filter((a) => (!a.admin || isAdmin) && (!term || a.label.toLowerCase().includes(term)))
      .map((a) => ({ key: a.to, label: a.label, icon: a.icon, go: a.to, kind: 'Acción' }))
    const cl = term.length >= 2 ? clients.map((c) => ({ key: c.id, label: c.full_name, hint: c.phone, icon: User, go: `/clientas/${c.id}`, kind: 'Clienta' })) : []
    return [...cl, ...acts]
  }, [q, clients, isAdmin])

  function go(r) { nav(r.go); onClose() }

  function onKey(e) {
    if (e.key === 'Escape') onClose()
    else if (e.key === 'ArrowDown') { e.preventDefault(); setIndex((i) => Math.min(results.length - 1, i + 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setIndex((i) => Math.max(0, i - 1)) }
    else if (e.key === 'Enter' && results[index]) go(results[index])
  }

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-[#0b0d14]/40 p-4 pt-[12vh] backdrop-blur-sm" onMouseDown={onClose}>
      <div className="w-full max-w-xl overflow-hidden rounded-2xl border border-line bg-white shadow-2xl shadow-black/20" onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label="Buscar">
        <div className="flex items-center gap-3 border-b border-line px-4">
          <Search size={18} className="text-muted" />
          <input
            ref={inputRef}
            className="h-14 flex-1 bg-transparent text-[15px] outline-none placeholder:text-muted focus-visible:outline-none"
            placeholder="Busca una clienta o escribe qué quieres hacer"
            value={q}
            onChange={(e) => { setQ(e.target.value); setIndex(0) }}
            onKeyDown={onKey}
          />
          <kbd className="rounded border border-line px-1.5 font-mono text-[11px] text-muted">Esc</kbd>
        </div>
        <ul className="max-h-[50vh] overflow-y-auto p-2">
          {results.length === 0 && <li className="px-3 py-6 text-center text-sm text-muted">No hay resultados para «{q}».</li>}
          {results.map((r, i) => (
            <li key={`${r.kind}-${r.key}`}>
              <button
                onMouseEnter={() => setIndex(i)}
                onClick={() => go(r)}
                className={`flex w-full items-center gap-3 rounded-[10px] px-3 py-2.5 text-left text-sm ${i === index ? 'bg-accent-soft text-ink' : 'text-ink/85'}`}
              >
                <span className={`flex h-8 w-8 items-center justify-center rounded-lg ${i === index ? 'bg-white text-accent' : 'bg-subtle text-muted'}`}><r.icon size={16} /></span>
                <span className="flex-1">{r.label}{r.hint && <span className="ml-2 text-muted">{r.hint}</span>}</span>
                <span className="text-xs text-muted">{r.kind}</span>
                {i === index && <CornerDownLeft size={14} className="text-muted" />}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
