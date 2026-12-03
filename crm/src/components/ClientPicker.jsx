import { useEffect, useRef, useState } from 'react'
import { saveClient, searchClients } from '../lib/data'
import { friendlyError } from '../lib/errors'
import { normalizePhone } from '../lib/format'

/** Busca una clienta por nombre o teléfono, o crea una nueva sin salir de la cita */
export default function ClientPicker({ value, onChange, disabled }) {
  const [q, setQ] = useState('')
  const [results, setResults] = useState([])
  const [open, setOpen] = useState(false)
  const [creating, setCreating] = useState(false)
  const [newName, setNewName] = useState('')
  const [newPhone, setNewPhone] = useState('')
  const [error, setError] = useState('')
  const timer = useRef()

  useEffect(() => {
    if (!open) return
    clearTimeout(timer.current)
    timer.current = setTimeout(async () => {
      try { setResults(await searchClients(q, { limit: 8 })) } catch (e) { setError(friendlyError(e)) }
    }, 200)
    return () => clearTimeout(timer.current)
  }, [q, open])

  async function create() {
    setError('')
    if (!newName.trim()) return setError('Escribe el nombre.')
    const phone = normalizePhone(newPhone)
    if (newPhone && !phone) return setError('El teléfono no parece correcto.')
    try {
      const c = await saveClient({ full_name: newName.trim(), phone })
      onChange(c)
      setCreating(false); setOpen(false); setNewName(''); setNewPhone('')
    } catch (e) {
      setError(friendlyError(e))
    }
  }

  if (value) {
    return (
      <div className="flex items-center justify-between rounded-xl border border-stone-300 bg-cream px-3.5 py-2.5 text-sm">
        <span><b>{value.full_name}</b>{value.phone && <span className="text-muted"> · {value.phone}</span>}</span>
        {!disabled && <button type="button" className="text-xs font-semibold text-gold-dark hover:underline" onClick={() => onChange(null)}>Cambiar</button>}
      </div>
    )
  }

  if (creating) {
    return (
      <div className="space-y-2 rounded-xl border border-stone-300 bg-cream p-3">
        <input className="input" placeholder="Nombre y apellidos" value={newName} onChange={(e) => setNewName(e.target.value)} autoFocus />
        <input className="input" placeholder="Teléfono (WhatsApp)" inputMode="tel" value={newPhone} onChange={(e) => setNewPhone(e.target.value)} />
        {error && <p className="text-xs text-red-700">{error}</p>}
        <div className="flex gap-2">
          <button type="button" className="btn-primary" onClick={create}>Crear clienta</button>
          <button type="button" className="btn-ghost" onClick={() => setCreating(false)}>Volver</button>
        </div>
      </div>
    )
  }

  return (
    <div className="relative">
      <input
        className="input"
        placeholder="Buscar por nombre o teléfono…"
        value={q}
        onChange={(e) => { setQ(e.target.value); setOpen(true) }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
      />
      {open && (
        <div className="absolute z-10 mt-1 w-full overflow-hidden rounded-xl border border-line bg-white shadow-lg">
          {results.map((c) => (
            <button type="button" key={c.id} className="block w-full px-3.5 py-2 text-left text-sm hover:bg-cream" onMouseDown={() => onChange(c)}>
              <b>{c.full_name}</b>{c.phone && <span className="text-muted"> · {c.phone}</span>}
            </button>
          ))}
          {results.length === 0 && <p className="px-3.5 py-2 text-sm text-muted">No hay resultados.</p>}
          <button
            type="button"
            className="block w-full border-t border-line px-3.5 py-2 text-left text-sm font-semibold text-gold-dark hover:bg-cream"
            onMouseDown={() => { setCreating(true); setNewName(/\d/.test(q) ? '' : q); setNewPhone(/\d/.test(q) ? q : '') }}
          >
            + Nueva clienta
          </button>
        </div>
      )}
      {error && <p className="mt-1 text-xs text-red-700">{error}</p>}
    </div>
  )
}
