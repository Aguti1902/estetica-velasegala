import { FileUp, Search, UserPlus, Users } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { saveClient, searchClients } from '../lib/data'
import { friendlyError } from '../lib/errors'
import { SOURCES, fmtDate, normalizePhone } from '../lib/format'
import { Avatar, Empty, ErrorBox, Field, Modal, PageHeader, Spinner } from '../components/ui'
import CategoryBadge from '../components/CategoryBadge'
import { useSettings } from '../lib/settings'
import { useAuth } from '../lib/auth'
import ImportClients from '../components/ImportClients'

export default function ClientsPage() {
  const s = useSettings()
  const [categoryId, setCategoryId] = useState('')
  const [q, setQ] = useState('')
  const [archived, setArchived] = useState(false)
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  const [creating, setCreating] = useState(false)
  const [importing, setImporting] = useState(false)
  const [version, setVersion] = useState(0)
  const { isAdmin } = useAuth()

  useEffect(() => {
    const t = setTimeout(async () => {
      try { setRows(await searchClients(q, { limit: 200, archived })); setError('') } catch (e) { setError(friendlyError(e)) }
    }, 200)
    return () => clearTimeout(t)
  }, [q, archived, version])

  return (
    <div>
      <PageHeader
        icon={Users}
        title="Clientas"
        subtitle="Busca por nombre, teléfono o email"
        actions={<>{isAdmin && <button className="btn-ghost" onClick={() => setImporting(true)}><FileUp size={16} />Importar de Gesden</button>}<button className="btn-primary" onClick={() => setCreating(true)}><UserPlus size={16} />Nueva clienta</button></>}
      />
      <div className="mb-4 flex flex-wrap items-center gap-4">
        <div className="relative w-full max-w-md"><Search size={16} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" /><input className="input pl-9" placeholder="Buscar clienta…" value={q} onChange={(e) => setQ(e.target.value)} autoFocus /></div>
        {s.categories.length > 0 && (
          <select className="input w-auto" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">Todas las categorías</option>
            {s.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        )}
        <label className="inline-flex items-center gap-2 text-sm text-muted">
          <input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} /> Ver archivadas
        </label>
      </div>
      <ErrorBox error={error} />
      {!rows ? <Spinner /> : rows.length === 0 ? (
        <Empty icon={Users} title={q ? 'No hay clientas con esa búsqueda' : 'Todavía no hay clientas'} />
      ) : (
        <div className="card overflow-hidden">
          <table className="w-full text-sm">
            <thead className="bg-subtle text-left text-xs text-muted">
              <tr><th className="px-4 py-3">Nombre</th><th className="px-4 py-3">Teléfono</th><th className="hidden px-4 py-3 md:table-cell">Email</th><th className="hidden px-4 py-3 md:table-cell">Origen</th><th className="hidden px-4 py-3 lg:table-cell">Última visita</th></tr>
            </thead>
            <tbody>
              {rows.filter((c) => !categoryId || c.category_id === categoryId).map((c) => (
                <tr key={c.id} className="border-t border-line hover:bg-subtle/60">
                  <td className="px-4 py-3"><span className="flex flex-wrap items-center gap-3"><Avatar name={c.full_name} color={s.categoriesById[c.category_id]?.color || '#a9a299'} size={30} /><Link to={`/clientas/${c.id}`} className="font-semibold hover:underline">{c.full_name}</Link><CategoryBadge small category={s.categoriesById[c.category_id]} /></span></td>
                  <td className="px-4 py-3">{c.phone || '—'}</td>
                  <td className="hidden px-4 py-3 md:table-cell">{c.email || '—'}</td>
                  <td className="hidden px-4 py-3 md:table-cell">{SOURCES[c.source]}</td>
                  <td className="hidden px-4 py-3 lg:table-cell">{c.last_visit_at ? fmtDate(c.last_visit_at) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {creating && <NewClientModal onClose={() => setCreating(false)} />}
      {importing && <ImportClients onClose={() => setImporting(false)} onDone={() => setVersion((v) => v + 1)} />}
    </div>
  )
}

function NewClientModal({ onClose }) {
  const nav = useNavigate()
  const [form, setForm] = useState({ full_name: '', phone: '', email: '', source: 'recepcion', privacy: false })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }))

  async function save(e) {
    e.preventDefault()
    const phone = normalizePhone(form.phone)
    if (form.phone && !phone) return setError('El teléfono no parece correcto.')
    setBusy(true); setError('')
    try {
      const c = await saveClient({
        full_name: form.full_name.trim(),
        phone,
        email: form.email.trim() || null,
        source: form.source,
        privacy_accepted_at: form.privacy ? new Date().toISOString() : null,
      })
      nav(`/clientas/${c.id}`)
    } catch (err) { setError(friendlyError(err)); setBusy(false) }
  }

  return (
    <Modal title="Nueva clienta" onClose={onClose} footer={<><button className="btn-ghost" onClick={onClose}>Cancelar</button><button form="new-client" className="btn-primary" disabled={busy}>Crear</button></>}>
      <form id="new-client" onSubmit={save} className="grid gap-4">
        <Field label="Nombre y apellidos"><input className="input" required value={form.full_name} onChange={set('full_name')} autoFocus /></Field>
        <Field label="Teléfono (WhatsApp)"><input className="input" inputMode="tel" value={form.phone} onChange={set('phone')} /></Field>
        <Field label="Email"><input className="input" type="email" value={form.email} onChange={set('email')} /></Field>
        <Field label="Cómo nos ha conocido">
          <select className="input" value={form.source} onChange={set('source')}>
            {Object.entries(SOURCES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={form.privacy} onChange={set('privacy')} /> Ha aceptado la política de privacidad</label>
        <ErrorBox error={error} />
      </form>
    </Modal>
  )
}
