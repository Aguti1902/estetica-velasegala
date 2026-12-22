import { ClipboardList, FileSignature, CalendarClock, CalendarPlus, CalendarX2, CheckCircle2, ChevronLeft, Euro, FilePlus2, HeartPulse, History, Images, Mail, MessageCircle, Phone, Plus, Receipt, ReceiptText, StickyNote, Ticket, UserRound } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useUrlTab } from '../lib/urlTab'
import InvoiceModal from '../components/InvoiceModal'
import { ConsentsTab } from '../components/Consents'
import { QuotesTab } from '../components/Quotes'
import { useAuth } from '../lib/auth'
import { useSettings } from '../lib/settings'
import {
  deletePhoto, loadClient, loadClientAppointments, loadClientTickets, loadClientPackages, loadHealth, loadMessages, loadPayments,
  loadPhotos, loadRecords, saveClient, saveHealth, saveRow, sellPackage, undoPackageUse,
} from '../lib/data'
import { friendlyError } from '../lib/errors'
import { METHODS, SOURCES, fmtDate, fmtDateTime, fmtMoney, normalizePhone } from '../lib/format'
import { waLink } from '../lib/messages'
import AppointmentModal from '../components/AppointmentModal'
import PaymentModal from '../components/PaymentModal'
import TicketModal from '../components/TicketModal'
import { NotesTab, TicketsTab } from '../components/ClientTickets'
import RecordModal from '../components/RecordModal'
import CategoryBadge from '../components/CategoryBadge'
import { Avatar, Empty, ErrorBox, Field, Kpi, Modal, Spinner, StatusBadge, Tabs } from '../components/ui'
import WaText from '../components/WaText'

export default function ClientDetailPage() {
  const { id } = useParams()
  const { canSeeHealth } = useAuth()
  const s = useSettings()
  const [tab, setTab] = useUrlTab('tickets')
  const [client, setClient] = useState(null)
  const [appts, setAppts] = useState([])
  const [tickets, setTickets] = useState([])
  const [ticketFor, setTicketFor] = useState(null)
  const [error, setError] = useState('')
  const [booking, setBooking] = useState(null)
  const [charging, setCharging] = useState(null)
  const [recording, setRecording] = useState(null)
  const [version, setVersion] = useState(0)
  const reload = useCallback(() => setVersion((v) => v + 1), [])

  useEffect(() => {
    let cancelled = false
    Promise.all([loadClient(id), loadClientAppointments(id), loadClientTickets(id)])
      .then(([c, a, t]) => { if (!cancelled) { setClient(c); setAppts(a); setTickets(t) } })
      .catch((e) => { if (!cancelled) setError(friendlyError(e)) })
    return () => { cancelled = true }
  }, [id, version])

  const stats = useMemo(() => {
    const done = appts.filter((a) => a.status === 'completed')
    return {
      done: done.length,
      noShows: appts.filter((a) => a.status === 'no_show').length,
      spent: tickets.filter((t) => t.status === 'valido').reduce((x, t) => x + Number(t.total), 0),
      upcoming: appts.filter((a) => new Date(a.starts_at) > new Date() && ['confirmed', 'pending'].includes(a.status)).reverse(),
    }
  }, [appts, tickets])

  if (error && !client) return <ErrorBox error={error} />
  if (!client) return <Spinner />

  const TABS = [
    ['tickets', `Tickets${tickets.length ? ` (${tickets.length})` : ''}`, ReceiptText],
    ['notas', 'Anotaciones', StickyNote],
    ['resumen', 'Datos y citas', UserRound],
    ...(canSeeHealth ? [['expediente', 'Expediente y fotos', Images], ['salud', 'Salud', HeartPulse]] : []),
    ['presupuestos', 'Presupuestos', ClipboardList],
    ['consentimientos', 'Consentimientos', FileSignature],
    ['bonos', 'Bonos', Ticket],
    ['pagos', 'Pagos', Receipt],
    ['whatsapp', 'WhatsApp', MessageCircle],
  ]
  const category = client.category_id ? s.categoriesById[client.category_id] : null

  return (
    <div>
      <Link to="/clientas" className="mb-4 inline-flex items-center gap-1 text-sm font-medium text-muted hover:text-ink"><ChevronLeft size={16} />Clientas</Link>
      <div className="card mb-5 flex flex-wrap items-center gap-5 p-5">
        <Avatar name={client.full_name} color={category?.color || '#8b6a48'} size={60} />
        <div className="min-w-0 flex-1">
          <h1 className="flex flex-wrap items-center gap-3 text-[24px] leading-tight font-semibold">{client.full_name}<CategoryBadge category={category} /></h1>
          <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
            {client.phone && <span className="inline-flex items-center gap-1.5"><Phone size={14} />{client.phone}</span>}
            {client.email && <span className="inline-flex items-center gap-1.5"><Mail size={14} />{client.email}</span>}
            <span className="inline-flex items-center gap-1.5"><CalendarPlus size={14} />Clienta desde {fmtDate(client.created_at)}</span>
            {client.last_visit_at && <span className="inline-flex items-center gap-1.5"><History size={14} />Última visita {fmtDate(client.last_visit_at)}</span>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {client.phone && <a className="btn-ghost" href={waLink(client.phone, '')} target="_blank" rel="noreferrer"><MessageCircle size={16} />WhatsApp</a>}
          <button className="btn-ghost" onClick={() => setBooking({ starts_at: new Date().toISOString(), client })}><CalendarPlus size={16} />Nueva cita</button>
          <button className="btn-primary" onClick={() => setTicketFor({})}><Plus size={16} />Nuevo ticket</button>
        </div>
      </div>
      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Kpi label="Visitas realizadas" value={stats.done} icon={CheckCircle2} />
        <Kpi label="Próximas citas" value={stats.upcoming.length} icon={CalendarClock} tone="sky" />
        <Kpi label="No vino" value={stats.noShows} icon={CalendarX2} tone="amber" />
        <Kpi label="Gastado en total" value={fmtMoney(stats.spent)} icon={Euro} tone="green" />
      </div>

      <Tabs tabs={TABS} value={tab} onChange={setTab} />
      <ErrorBox error={error} />

      {tab === 'tickets' && <TicketsTab tickets={tickets} onNew={() => setTicketFor({})} onChanged={reload} />}
      {tab === 'notas' && <NotesTab clientId={client.id} />}
      {tab === 'resumen' && (
        <div className="grid gap-6 lg:grid-cols-2">
          <ClientForm client={client} onSaved={setClient} />
          <section className="card p-5">
            <h2 className="mb-3 font-display text-lg font-semibold">Citas</h2>
            {appts.length === 0 ? <Empty title="Sin citas todavía" /> : (
              <ul className="divide-y divide-line">
                {appts.map((a) => (
                  <li key={a.id}>
                    <button className="flex w-full items-center justify-between gap-3 py-2.5 text-left text-sm hover:bg-subtle/50" onClick={() => setBooking({ ...a, client })}>
                      <span>
                        <b>{fmtDateTime(a.starts_at)}</b>
                        <span className="block text-muted">{a.service?.name || 'Sin tratamiento'}{a.staff?.full_name ? ` · ${a.staff.full_name}` : ''}{a.price != null ? ` · ${fmtMoney(a.price)}` : ''}</span>
                      </span>
                      <StatusBadge status={a.status} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
      {tab === 'expediente' && canSeeHealth && <RecordsTab client={client} onNew={() => setRecording({ clientId: client.id })} onOpen={(r) => setRecording({ record: r })} version={version} />}
      {tab === 'salud' && canSeeHealth && <HealthForm clientId={client.id} />}
      {tab === 'presupuestos' && <QuotesTab client={client} onChanged={reload} />}
      {tab === 'consentimientos' && <ConsentsTab client={client} />}
      {tab === 'bonos' && <PackagesTab client={client} version={version} onChanged={reload} />}
      {tab === 'pagos' && <PaymentsTab clientId={client.id} version={version} />}
      {tab === 'whatsapp' && <MessagesTab clientId={client.id} />}

      {booking && (
        <AppointmentModal
          initial={booking}
          onClose={() => setBooking(null)}
          onSaved={(_s, opts) => { setBooking(null); if (opts?.warning) setError(opts.warning); reload() }}
          onCharge={(a) => { setBooking(null); setTicketFor({ appointment: { ...a, client } }) }}
          onRecord={(a) => { setBooking(null); setRecording({ appointment: { ...a, client } }) }}
        />
      )}
      {ticketFor && (
        <TicketModal
          client={client}
          appointment={ticketFor.appointment}
          onClose={() => setTicketFor(null)}
          onSaved={() => { reload(); setTab('tickets') }}
          onUseBono={ticketFor.appointment ? () => { setCharging({ appointment: ticketFor.appointment }); setTicketFor(null) } : undefined}
        />
      )}
      {charging && (
        <PaymentModal appointment={charging.appointment} initialMode={charging.appointment ? 'bono' : undefined} client={client} onClose={() => setCharging(null)} onDone={() => { setCharging(null); reload() }} />
      )}
      {recording && (
        <RecordModal
          record={recording.record}
          appointment={recording.appointment}
          clientId={recording.clientId}
          onClose={() => setRecording(null)}
          onSaved={() => { setRecording(null); reload() }}
        />
      )}
    </div>
  )
}


// ── Datos ───────────────────────────────────
function ClientForm({ client, onSaved }) {
  const { isAdmin } = useAuth()
  const s = useSettings()
  const [form, setForm] = useState(() => ({
    full_name: client.full_name, phone: client.phone || '', email: client.email || '',
    birth_date: client.birth_date || '', source: client.source, notes: client.notes || '', category_id: client.category_id || '',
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
        id: client.id, full_name: form.full_name.trim(), phone, email: form.email.trim() || null,
        birth_date: form.birth_date || null, source: form.source, notes: form.notes || null, category_id: form.category_id || null,
        whatsapp_opt_in: form.whatsapp_opt_in, marketing_opt_in: form.marketing_opt_in,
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
      <Field label="Categoría">
        <select className="input" value={form.category_id} onChange={set('category_id')}>
          <option value="">— Sin categoría —</option>
          {s.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </Field>
      <Field label="Cómo nos ha conocido">
        <select className="input" value={form.source} onChange={set('source')}>
          {Object.entries(SOURCES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </Field>
      <Field label="Notas internas" className="sm:col-span-2"><textarea className="input min-h-20" value={form.notes} onChange={set('notes')} /></Field>
      <div className="space-y-2 text-sm sm:col-span-2">
        <label className="flex items-center gap-2"><input type="checkbox" checked={form.whatsapp_opt_in} onChange={set('whatsapp_opt_in')} /> Recibe avisos de sus citas por WhatsApp</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={form.marketing_opt_in} onChange={set('marketing_opt_in')} /> Acepta recibir promociones</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={form.privacy} onChange={set('privacy')} /> Ha aceptado la política de privacidad{client.privacy_accepted_at && <span className="text-muted">({fmtDate(client.privacy_accepted_at)})</span>}</label>
        {isAdmin && <label className="flex items-center gap-2"><input type="checkbox" checked={form.archived} onChange={set('archived')} /> Archivada (no aparece en las búsquedas)</label>}
      </div>
      <div className="flex items-center gap-3 sm:col-span-2">
        <button className="btn-primary" disabled={busy}>{busy ? 'Guardando…' : 'Guardar'}</button>
        {msg && <span className="text-sm text-emerald-700">{msg}</span>}
      </div>
      <div className="sm:col-span-2"><ErrorBox error={error} /></div>
    </form>
  )
}

// ── Expediente y fotos ───────────────────────
function RecordsTab({ client, onNew, onOpen, version }) {
  const { isAdmin } = useAuth()
  const [records, setRecords] = useState(null)
  const [photos, setPhotos] = useState([])
  const [zoom, setZoom] = useState(null)
  const [error, setError] = useState('')
  const [local, setLocal] = useState(0)

  useEffect(() => {
    let cancelled = false
    Promise.all([loadRecords(client.id), loadPhotos(client.id)])
      .then(([r, p]) => { if (!cancelled) { setRecords(r); setPhotos(p) } })
      .catch((e) => { if (!cancelled) setError(friendlyError(e)) })
    return () => { cancelled = true }
  }, [client.id, version, local])

  async function removePhoto(p) {
    if (!confirm('¿Borrar esta foto? No se puede deshacer.')) return
    try { await deletePhoto(p); setZoom(null); setLocal((v) => v + 1) } catch (e) { setError(friendlyError(e)) }
  }

  if (!records) return error ? <ErrorBox error={error} /> : <Spinner />
  const photosOf = (rid) => photos.filter((p) => p.record_id === rid)
  const loose = photos.filter((p) => !p.record_id || !records.find((r) => r.id === p.record_id))

  return (
    <div className="space-y-4">
      <ErrorBox error={error} />
      <button className="btn-primary" onClick={onNew}><FilePlus2 size={16} />Nueva ficha de visita</button>
      {records.length === 0 && loose.length === 0 && <Empty title="Sin visitas registradas">Abre una cita de la agenda y pulsa «Ficha de la visita».</Empty>}
      {records.map((r) => (
        <article key={r.id} className="card p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="font-semibold">{fmtDateTime(r.performed_at)} · {r.service?.name || 'Visita'}</p>
              <p className="text-sm text-muted">{r.staff?.full_name || ''}{r.zone ? ` · ${r.zone}` : ''}</p>
            </div>
            <button className="btn-ghost" onClick={() => onOpen(r)}>Editar</button>
          </div>
          <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
            {r.parameters && <div><dt className="label">Parámetros</dt><dd>{r.parameters}</dd></div>}
            {r.products_used && <div><dt className="label">Productos</dt><dd>{r.products_used}</dd></div>}
            {r.notes && <div className="sm:col-span-2"><dt className="label">Evolución</dt><dd className="whitespace-pre-line">{r.notes}</dd></div>}
            {r.aftercare && <div className="sm:col-span-2"><dt className="label">Indicaciones</dt><dd className="whitespace-pre-line">{r.aftercare}</dd></div>}
          </dl>
          <PhotoStrip photos={photosOf(r.id)} onZoom={setZoom} />
        </article>
      ))}
      {loose.length > 0 && <article className="card p-5"><p className="font-semibold">Otras fotos</p><PhotoStrip photos={loose} onZoom={setZoom} /></article>}
      {zoom && (
        <Modal title={`${zoom.kind === 'despues' ? 'Después' : zoom.kind === 'antes' ? 'Antes' : 'Foto'} · ${fmtDateTime(zoom.taken_at)}`} onClose={() => setZoom(null)} wide
          footer={isAdmin ? <button className="btn-danger mr-auto" onClick={() => removePhoto(zoom)}>Borrar foto</button> : null}>
          <img src={zoom.url} alt="" className="max-h-[70vh] w-full rounded-xl object-contain" />
        </Modal>
      )}
    </div>
  )
}

function PhotoStrip({ photos, onZoom }) {
  if (!photos.length) return null
  return (
    <div className="mt-4 flex flex-wrap gap-3">
      {photos.map((p) => (
        <button key={p.id} onClick={() => onZoom(p)} className="group relative overflow-hidden rounded-xl ring-1 ring-line">
          <img src={p.url} alt={p.kind} className="h-28 w-28 object-cover transition group-hover:scale-105" loading="lazy" />
          <span className={`absolute bottom-1 left-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${p.kind === 'despues' ? 'bg-emerald-600 text-white' : 'bg-white/90 text-ink'}`}>
            {p.kind === 'despues' ? 'Después' : p.kind === 'antes' ? 'Antes' : 'Foto'}
          </span>
        </button>
      ))}
    </div>
  )
}

// ── Salud ───────────────────────────────────
function HealthForm({ clientId }) {
  const [form, setForm] = useState(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    loadHealth(clientId)
      .then((h) => setForm({
        allergies: h?.allergies || '', medication: h?.medication || '', conditions: h?.conditions || '',
        contraindications: h?.contraindications || '', pregnant_or_lactating: h?.pregnant_or_lactating ?? false, updated_at: h?.updated_at,
      }))
      .catch((e) => setError(friendlyError(e)))
  }, [clientId])

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }))

  async function save(e) {
    e.preventDefault()
    setBusy(true); setError(''); setMsg('')
    try {
      const saved = await saveHealth({
        client_id: clientId, allergies: form.allergies || null, medication: form.medication || null,
        conditions: form.conditions || null, contraindications: form.contraindications || null, pregnant_or_lactating: form.pregnant_or_lactating,
      })
      setForm((f) => ({ ...f, updated_at: saved.updated_at })); setMsg('Guardado.')
    } catch (err) { setError(friendlyError(err)) }
    setBusy(false)
  }

  if (!form) return error ? <ErrorBox error={error} /> : <Spinner />
  return (
    <form onSubmit={save} className="card grid max-w-3xl gap-4 p-5">
      <div>
        <h2 className="font-display text-lg font-semibold">Salud y contraindicaciones</h2>
        <p className="text-[13px] text-muted">Datos protegidos: solo los ven administración y profesionales. {form.updated_at && `Última actualización: ${fmtDateTime(form.updated_at)}.`}</p>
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

// ── Bonos ───────────────────────────────────
function PackagesTab({ client, version, onChanged }) {
  const s = useSettings()
  const [rows, setRows] = useState(null)
  const [selling, setSelling] = useState(false)
  const [invoicing, setInvoicing] = useState(null)
  const [error, setError] = useState('')
  const [local, setLocal] = useState(0)

  useEffect(() => {
    let cancelled = false
    loadClientPackages(client.id).then((r) => { if (!cancelled) setRows(r) }).catch((e) => { if (!cancelled) setError(friendlyError(e)) })
    return () => { cancelled = true }
  }, [client.id, version, local])

  async function undo(useId) {
    if (!confirm('¿Devolver esta sesión al bono?')) return
    try { await undoPackageUse(useId); setLocal((v) => v + 1) } catch (e) { setError(friendlyError(e)) }
  }

  async function cancelPkg(p) {
    if (!confirm('¿Cancelar este bono? Las sesiones que quedan dejarán de poder usarse.')) return
    try { await saveRow('client_packages', { id: p.id, status: 'cancelled' }); setLocal((v) => v + 1) } catch (e) { setError(friendlyError(e)) }
  }

  if (!rows) return error ? <ErrorBox error={error} /> : <Spinner />
  const hasTypes = s.packageTypes.some((t) => t.active)
  return (
    <div className="space-y-4">
      <ErrorBox error={error} />
      <button className="btn-primary" onClick={() => setSelling(true)} disabled={!hasTypes}><Ticket size={16} />Vender bono</button>
      {!hasTypes && <p className="text-sm text-muted">Crea primero los tipos de bono en Ajustes → Bonos.</p>}
      {rows.length === 0 ? <Empty title="Sin bonos" /> : (
        <div className="grid gap-4 md:grid-cols-2">
          {rows.map((p) => {
            const left = p.sessions_total - p.sessions_used
            const expired = p.expires_at && p.expires_at < new Date().toISOString().slice(0, 10)
            return (
              <article key={p.id} className="card p-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold">{p.name}</p>
                    <p className="text-sm text-muted">Comprado {fmtDate(p.purchased_at)} · {fmtMoney(p.price)}{p.expires_at ? ` · caduca ${fmtDate(p.expires_at)}` : ''}</p>
                  </div>
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${p.status === 'active' && !expired ? 'bg-emerald-50 text-emerald-800' : 'bg-stone-100 text-stone-600'}`}>
                    {p.status === 'cancelled' ? 'Cancelado' : p.status === 'finished' ? 'Terminado' : expired ? 'Caducado' : `Quedan ${left}`}
                  </span>
                </div>
                <div className="mt-3 flex gap-1">
                  {Array.from({ length: p.sessions_total }, (_, i) => (
                    <span key={i} className={`h-1.5 flex-1 rounded-full ${i < p.sessions_used ? 'bg-gradient-to-r from-sand to-accent' : 'bg-subtle'}`} />
                  ))}
                </div>
                {p.uses?.length > 0 && (
                  <ul className="mt-3 space-y-1 text-sm">
                    {[...p.uses].sort((a, b) => new Date(a.used_at) - new Date(b.used_at)).map((u, i) => (
                      <li key={u.id} className="flex justify-between"><span>Sesión {i + 1} · {fmtDateTime(u.used_at)}</span><button className="text-xs text-accent hover:underline" onClick={() => undo(u.id)}>Deshacer</button></li>
                    ))}
                  </ul>
                )}
                <div className="mt-3 flex gap-4">
                  {Number(p.price) > 0 && <button className="text-xs font-semibold text-accent hover:underline" onClick={() => setInvoicing(p)}>Factura</button>}
                  {p.status === 'active' && <button className="text-xs font-semibold text-red-700 hover:underline" onClick={() => cancelPkg(p)}>Cancelar bono</button>}
                </div>
              </article>
            )
          })}
        </div>
      )}
      {invoicing && <InvoiceModal packageId={invoicing.id} clientId={client.id} onClose={() => setInvoicing(null)} />}
      {selling && <SellPackageModal client={client} onClose={() => setSelling(false)} onDone={() => { setSelling(false); setLocal((v) => v + 1); onChanged() }} />}
    </div>
  )
}

function SellPackageModal({ client, onClose, onDone }) {
  const s = useSettings()
  const types = s.packageTypes.filter((t) => t.active)
  const [typeId, setTypeId] = useState(types[0]?.id || '')
  const type = types.find((t) => t.id === typeId)
  const [price, setPrice] = useState(types[0]?.price ?? '')
  const [method, setMethod] = useState('tarjeta')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(e) {
    e.preventDefault()
    if (!type) return setError('Elige un bono.')
    setBusy(true); setError('')
    try { await sellPackage({ client, type, centerId: s.center.id, method, price: Number(String(price).replace(',', '.')) || 0 }); onDone() } catch (err) { setError(friendlyError(err)) }
    setBusy(false)
  }

  return (
    <Modal title={`Vender bono a ${client.full_name}`} onClose={onClose} footer={<><button className="btn-ghost" onClick={onClose}>Cancelar</button><button form="sell-form" className="btn-primary" disabled={busy}>Vender y cobrar</button></>}>
      <form id="sell-form" onSubmit={submit} className="grid gap-4">
        <Field label="Bono">
          <select className="input" value={typeId} onChange={(e) => { setTypeId(e.target.value); setPrice(types.find((t) => t.id === e.target.value)?.price ?? '') }}>
            {types.map((t) => <option key={t.id} value={t.id}>{t.name} · {t.sessions} sesiones</option>)}
          </select>
        </Field>
        <Field label="Precio (€)" hint="Pon 0 si ya está pagado o es un regalo."><input className="input" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} /></Field>
        <Field label="Forma de pago">
          <select className="input" value={method} onChange={(e) => setMethod(e.target.value)}>
            {Object.entries(METHODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <ErrorBox error={error} />
      </form>
    </Modal>
  )
}

// ── Pagos ───────────────────────────────────
function PaymentsTab({ clientId, version }) {
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let cancelled = false
    loadPayments({ clientId }).then((r) => { if (!cancelled) setRows(r) }).catch((e) => { if (!cancelled) setError(friendlyError(e)) })
    return () => { cancelled = true }
  }, [clientId, version])
  if (!rows) return error ? <ErrorBox error={error} /> : <Spinner />
  const total = rows.reduce((t, r) => t + Number(r.amount), 0)
  return rows.length === 0 ? <Empty title="Sin pagos" /> : (
    <div className="card overflow-hidden">
      <table className="rtable w-full text-sm">
        <thead className="bg-subtle text-left text-xs text-muted"><tr><th className="px-4 py-3">Fecha</th><th className="px-4 py-3">Concepto</th><th className="px-4 py-3">Forma</th><th className="px-4 py-3 text-right">Importe</th></tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-t border-line"><td className="px-4 py-2.5">{fmtDateTime(r.paid_at)}</td><td className="px-4 py-2.5">{r.concept}</td><td className="px-4 py-2.5">{METHODS[r.method]}</td><td className={`px-4 py-2.5 text-right font-semibold ${r.amount < 0 ? 'text-red-700' : ''}`}>{fmtMoney(r.amount)}</td></tr>
          ))}
        </tbody>
        <tfoot><tr className="border-t border-line bg-subtle"><td colSpan={3} className="px-4 py-2.5 font-semibold">Total</td><td className="px-4 py-2.5 text-right font-semibold">{fmtMoney(total)}</td></tr></tfoot>
      </table>
    </div>
  )
}

// ── WhatsApp ────────────────────────────────
const MSG_STATUS = { queued: 'En cola', sent: 'Enviado', delivered: 'Entregado', read: 'Leído', failed: 'Error', received: 'Recibido' }
function MessagesTab({ clientId }) {
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let cancelled = false
    loadMessages(clientId).then((r) => { if (!cancelled) setRows(r) }).catch((e) => { if (!cancelled) setError(friendlyError(e)) })
    return () => { cancelled = true }
  }, [clientId])
  if (!rows) return error ? <ErrorBox error={error} /> : <Spinner />
  return rows.length === 0 ? <Empty title="No hay mensajes" /> : (
    <ul className="card max-w-3xl space-y-2 p-5">
      {rows.map((m) => (
        <li key={m.id} className={`max-w-[85%] rounded-xl px-3 py-2 text-sm ${m.direction === 'out' ? (m.by_ai ? 'ml-auto bg-sky-50' : 'ml-auto bg-emerald-50') : 'bg-subtle'}`}>
          <p className="whitespace-pre-line"><WaText text={m.body} /></p>
          <p className="mt-1 text-[11px] text-muted">{m.by_ai && <span className="font-medium text-sky-800">IA · </span>}{fmtDateTime(m.created_at)} · {MSG_STATUS[m.status] || m.status}{m.channel === 'manual' ? ' · a mano' : ''}{m.error ? ` · ${m.error}` : ''}</p>
        </li>
      ))}
    </ul>
  )
}
