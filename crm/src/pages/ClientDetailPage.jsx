import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { loadClient, loadClientAppointments, loadHealth, loadMessages, saveClient, saveHealth } from '../lib/data'
import { friendlyError } from '../lib/errors'
import { SOURCES, fmtDate, fmtDateTime, fmtMoney, normalizePhone } from '../lib/format'
import AppointmentModal from '../components/AppointmentModal'
import { Empty, ErrorBox, Field, PageHeader, Spinner, StatusBadge } from '../components/ui'

export default function ClientDetailPage() {
  const { id } = useParams()
  const { canSeeHealth, isAdmin } = useAuth()
  const [client, setClient] = useState(null)
  const [appts, setAppts] = useState([])
  const [messages, setMessages] = useState([])
  const [error, setError] = useState('')
  const [booking, setBooking] = useState(null)

  const [version, setVersion] = useState(0)
  const reload = useCallback(() => setVersion((v) => v + 1), [])

  useEffect(() => {
    let cancelled = false
    Promise.all([loadClient(id), loadClientAppointments(id), loadMessages(id)])
      .then(([c, a, m]) => { if (!cancelled) { setClient(c); setAppts(a); setMessages(m) } })
      .catch((e) => { if (!cancelled) setError(friendlyError(e)) })
    return () => { cancelled = true }
  }, [id, version])

  if (error && !client) return <ErrorBox error={error} />
  if (!client) return <Spinner />

  const done = appts.filter((a) => a.status === 'completed')
  const noShows = appts.filter((a) => a.status === 'no_show').length
  const spent = done.reduce((t, a) => t + Number(a.price || 0), 0)
  const upcoming = appts.filter((a) => new Date(a.starts_at) > new Date() && ['confirmed', 'pending'].includes(a.status)).reverse()

  return (
    <div>
      <Link to="/clientas" className="text-sm font-semibold text-gold-dark hover:underline">← Clientas</Link>
      <PageHeader
        title={client.full_name}
        subtitle={`${client.phone || 'Sin teléfono'}${client.email ? ` · ${client.email}` : ''} · Clienta desde ${fmtDate(client.created_at)}`}
        actions={<button className="btn-primary" onClick={() => setBooking({ starts_at: new Date().toISOString(), client })}>+ Nueva cita</button>}
      />
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Visitas realizadas" value={done.length} />
        <Stat label="Próximas citas" value={upcoming.length} />
        <Stat label="No vino" value={noShows} />
        <Stat label="Gastado" value={fmtMoney(spent)} />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_1fr]">
        <div className="space-y-6">
          <ClientForm client={client} onSaved={setClient} isAdmin={isAdmin} />
          {canSeeHealth ? <HealthForm clientId={client.id} /> : (
            <div className="card p-5 text-sm text-muted">Los datos de salud solo los ven administración y las profesionales.</div>
          )}
        </div>

        <div className="space-y-6">
          <section className="card p-5">
            <h2 className="mb-3 font-display text-lg font-semibold">Citas</h2>
            {appts.length === 0 ? <Empty title="Sin citas todavía" /> : (
              <ul className="divide-y divide-line">
                {appts.map((a) => (
                  <li key={a.id}>
                    <button className="flex w-full items-center justify-between gap-3 py-2.5 text-left text-sm hover:bg-cream/50" onClick={() => setBooking({ ...a, client })}>
                      <span>
                        <b>{fmtDateTime(a.starts_at)}</b>
                        <span className="block text-muted">{a.service?.name || 'Sin tratamiento'}{a.staff?.full_name ? ` · ${a.staff.full_name}` : ''}</span>
                      </span>
                      <StatusBadge status={a.status} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="card p-5">
            <h2 className="mb-3 font-display text-lg font-semibold">WhatsApp</h2>
            {messages.length === 0 ? <p className="text-sm text-muted">No hay mensajes.</p> : (
              <ul className="space-y-2">
                {messages.map((m) => (
                  <li key={m.id} className={`max-w-[85%] rounded-xl px-3 py-2 text-sm ${m.direction === 'out' ? 'ml-auto bg-emerald-50' : 'bg-cream'}`}>
                    <p className="whitespace-pre-line">{m.body}</p>
                    <p className="mt-1 text-[11px] text-muted">{fmtDateTime(m.created_at)} · {MSG_STATUS[m.status] || m.status}{m.error ? ` · ${m.error}` : ''}</p>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>

      {booking && (
        <AppointmentModal
          initial={booking}
          onClose={() => setBooking(null)}
          onSaved={(_s, opts) => { setBooking(null); if (opts?.warning) setError(opts.warning); reload() }}
        />
      )}
    </div>
  )
}

const MSG_STATUS = { queued: 'En cola', sent: 'Enviado', delivered: 'Entregado', read: 'Leído', failed: 'Error', received: 'Recibido' }

function Stat({ label, value }) {
  return (
    <div className="card p-4">
      <p className="text-xs tracking-wide text-muted uppercase">{label}</p>
      <p className="mt-1 font-display text-2xl font-semibold">{value}</p>
    </div>
  )
}

function ClientForm({ client, onSaved, isAdmin }) {
  const [form, setForm] = useState(() => ({
    full_name: client.full_name, phone: client.phone || '', email: client.email || '',
    birth_date: client.birth_date || '', source: client.source, notes: client.notes || '',
    whatsapp_opt_in: client.whatsapp_opt_in, marketing_opt_in: client.marketing_opt_in,
    privacy: Boolean(client.privacy_accepted_at), archived: client.archived,
  }))
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [error, setError] = useState('')
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }))

  async function save(e) {
    e.preventDefault()
    const phone = normalizePhone(form.phone)
    if (form.phone && !phone) return setError('El teléfono no parece correcto.')
    setBusy(true); setError(''); setMsg('')
    try {
      const saved = await saveClient({
        id: client.id,
        full_name: form.full_name.trim(),
        phone,
        email: form.email.trim() || null,
        birth_date: form.birth_date || null,
        source: form.source,
        notes: form.notes || null,
        whatsapp_opt_in: form.whatsapp_opt_in,
        marketing_opt_in: form.marketing_opt_in,
        privacy_accepted_at: form.privacy ? client.privacy_accepted_at || new Date().toISOString() : null,
        archived: form.archived,
      })
      onSaved(saved); setMsg('Guardado.')
    } catch (err) { setError(friendlyError(err)) }
    setBusy(false)
  }

  return (
    <form onSubmit={save} className="card grid gap-4 p-5 sm:grid-cols-2">
      <h2 className="font-display text-lg font-semibold sm:col-span-2">Datos</h2>
      <Field label="Nombre y apellidos" className="sm:col-span-2"><input className="input" required value={form.full_name} onChange={set('full_name')} /></Field>
      <Field label="Teléfono"><input className="input" inputMode="tel" value={form.phone} onChange={set('phone')} /></Field>
      <Field label="Email"><input className="input" type="email" value={form.email} onChange={set('email')} /></Field>
      <Field label="Fecha de nacimiento"><input className="input" type="date" value={form.birth_date} onChange={set('birth_date')} /></Field>
      <Field label="Cómo nos ha conocido">
        <select className="input" value={form.source} onChange={set('source')}>
          {Object.entries(SOURCES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </Field>
      <Field label="Notas" className="sm:col-span-2"><textarea className="input min-h-20" value={form.notes} onChange={set('notes')} /></Field>
      <div className="space-y-2 text-sm sm:col-span-2">
        <label className="flex items-center gap-2"><input type="checkbox" checked={form.whatsapp_opt_in} onChange={set('whatsapp_opt_in')} /> Recibe avisos de sus citas por WhatsApp</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={form.marketing_opt_in} onChange={set('marketing_opt_in')} /> Acepta recibir promociones</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={form.privacy} onChange={set('privacy')} /> Ha aceptado la política de privacidad{client.privacy_accepted_at && <span className="text-muted">({fmtDate(client.privacy_accepted_at)})</span>}</label>
        {isAdmin && <label className="flex items-center gap-2"><input type="checkbox" checked={form.archived} onChange={set('archived')} /> Archivada (no aparece en las búsquedas)</label>}
      </div>
      <div className="flex items-center gap-3 sm:col-span-2">
        <button className="btn-primary" disabled={busy}>{busy ? 'Guardando…' : 'Guardar'}</button>
        {msg && <span className="text-sm text-emerald-700">{msg}</span>}
        <span className="ml-auto text-xs text-muted">Origen: {SOURCES[client.source]}</span>
      </div>
      <div className="sm:col-span-2"><ErrorBox error={error} /></div>
    </form>
  )
}

function HealthForm({ clientId }) {
  const [form, setForm] = useState(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    loadHealth(clientId)
      .then((h) => setForm({
        allergies: h?.allergies || '', medication: h?.medication || '', conditions: h?.conditions || '',
        contraindications: h?.contraindications || '', pregnant_or_lactating: h?.pregnant_or_lactating ?? false,
        updated_at: h?.updated_at,
      }))
      .catch((e) => setError(friendlyError(e)))
  }, [clientId])

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }))

  async function save(e) {
    e.preventDefault()
    setBusy(true); setError(''); setMsg('')
    try {
      const saved = await saveHealth({
        client_id: clientId,
        allergies: form.allergies || null,
        medication: form.medication || null,
        conditions: form.conditions || null,
        contraindications: form.contraindications || null,
        pregnant_or_lactating: form.pregnant_or_lactating,
      })
      setForm((f) => ({ ...f, updated_at: saved.updated_at })); setMsg('Guardado.')
    } catch (err) { setError(friendlyError(err)) }
    setBusy(false)
  }

  if (!form) return error ? <ErrorBox error={error} /> : <Spinner />

  return (
    <form onSubmit={save} className="card grid gap-4 border-amber-200 p-5">
      <div>
        <h2 className="font-display text-lg font-semibold">Salud y contraindicaciones</h2>
        <p className="text-xs text-muted">Datos protegidos: solo los ven administración y profesionales. {form.updated_at && `Última actualización: ${fmtDateTime(form.updated_at)}.`}</p>
      </div>
      <Field label="Alergias"><textarea className="input min-h-16" value={form.allergies} onChange={set('allergies')} /></Field>
      <Field label="Medicación"><textarea className="input min-h-16" value={form.medication} onChange={set('medication')} /></Field>
      <Field label="Enfermedades o condiciones"><textarea className="input min-h-16" value={form.conditions} onChange={set('conditions')} /></Field>
      <Field label="Contraindicaciones para tratamientos"><textarea className="input min-h-16" value={form.contraindications} onChange={set('contraindications')} /></Field>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.pregnant_or_lactating} onChange={set('pregnant_or_lactating')} /> Embarazada o en lactancia</label>
      <div className="flex items-center gap-3">
        <button className="btn-primary" disabled={busy}>{busy ? 'Guardando…' : 'Guardar salud'}</button>
        {msg && <span className="text-sm text-emerald-700">{msg}</span>}
      </div>
      <ErrorBox error={error} />
    </form>
  )
}
