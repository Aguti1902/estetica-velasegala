import { CalendarClock, Check, ClipboardList, FileSignature, Plus, Printer, ReceiptText, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import BrandMark from './BrandMark'
import SignaturePad from './SignaturePad'
import TicketModal, { AddMenu, LineRow } from './TicketModal'
import { usePrint } from './Printable'
import { Empty, ErrorBox, Field, Modal, Spinner } from './ui'
import { friendlyError } from '../lib/errors'
import { fmtDate, fmtMoney, toDateKey } from '../lib/format'
import { acceptQuote, deleteQuote, loadQuotes, saveQuote, splitInstallments } from '../lib/quotes'
import { useSettings } from '../lib/settings'
import { AREAS, lineTotal, productItems, serviceItems, ticketSummary } from '../lib/tickets'

const STATUS = {
  pendiente: ['Pendiente', 'border-amber-200 bg-amber-50 text-amber-800'],
  aceptado: ['Aceptado', 'border-emerald-200 bg-emerald-50 text-emerald-800'],
  convertido: ['Hecho', 'border-line bg-subtle text-muted'],
  rechazado: ['Rechazado', 'border-red-200 bg-red-50 text-red-700'],
}
const expired = (q) => q.status === 'pendiente' && q.valid_until && q.valid_until < toDateKey(new Date())

/** El presupuesto tal y como se imprime o se guarda en PDF */
export function QuoteDocument({ quote: q, client }) {
  const s = useSettings()
  return (
    <article className="mx-auto max-w-[740px] bg-white p-2 text-[13.5px] leading-relaxed text-ink">
      <header className="flex items-start justify-between gap-4 border-b border-ink pb-4">
        <div>
          <BrandMark variant="black" height={32} />
          <p className="mt-2 text-xs text-muted">{[s.center?.name, s.center?.address, s.center?.phone].filter(Boolean).join(' · ')}</p>
        </div>
        <div className="text-right">
          <p className="text-lg font-semibold">Presupuesto</p>
          <p className="tabular">Nº {String(q.number).padStart(5, '0')}</p>
          <p className="text-muted">{fmtDate(q.created_at)}{q.valid_until ? ` · válido hasta el ${fmtDate(q.valid_until)}` : ''}</p>
        </div>
      </header>
      <p className="mt-4"><span className="text-muted">Para:</span> <b>{client?.full_name}</b></p>
      {q.title && q.title !== 'Presupuesto' && <p className="mt-1 font-semibold">{q.title}</p>}
      <table className="mt-4 w-full">
        <thead><tr className="border-b border-ink text-left text-xs text-muted"><th className="py-2 font-medium">Tratamiento o producto</th><th className="py-2 text-right font-medium">Uds.</th><th className="py-2 text-right font-medium">Precio</th><th className="py-2 text-right font-medium">Dto.</th><th className="py-2 text-right font-medium">Importe</th></tr></thead>
        <tbody>
          {q.lines.map((l, i) => (
            <tr key={i} className="border-b border-line">
              <td className="py-2">{l.name || l.description}</td>
              <td className="py-2 text-right tabular">{Number(l.qty)}</td>
              <td className="py-2 text-right tabular">{fmtMoney(l.unit_price)}</td>
              <td className="py-2 text-right tabular">{Number(l.discount_pct) ? `${Number(l.discount_pct)} %` : ''}</td>
              <td className="py-2 text-right tabular">{fmtMoney(l.total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-3 text-right text-lg font-semibold">Total {fmtMoney(q.total)} <span className="text-xs font-normal text-muted">IVA incluido</span></p>
      {q.installments?.length > 1 && (
        <div className="mt-4 rounded-lg border border-line p-3">
          <p className="text-xs font-semibold text-muted">Pago en {q.installments.length} plazos, sin intereses</p>
          <ul className="mt-1 grid gap-0.5 sm:grid-cols-2">{q.installments.map((p, i) => <li key={i} className="flex justify-between gap-3 pr-4"><span>{i + 1}.º · {fmtDate(p.due)}</span><span className="tabular">{fmtMoney(p.amount)}</span></li>)}</ul>
        </div>
      )}
      {q.notes && <p className="mt-4 whitespace-pre-line">{q.notes}</p>}
      {q.signature && (
        <div className="mt-6 border-t border-line pt-4">
          <img src={q.signature} alt={`Firma de ${q.accepted_name}`} className="h-20 w-auto" />
          <p className="text-sm">Aceptado por <b>{q.accepted_name}</b> el {fmtDate(q.accepted_at)}</p>
        </div>
      )}
    </article>
  )
}

/** Pestaña «Presupuestos» de la ficha */
export function QuotesTab({ client, onChanged }) {
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(null)
  const [accepting, setAccepting] = useState(null)
  const [ticketFor, setTicketFor] = useState(null)
  const [version, setVersion] = useState(0)
  const reload = () => setVersion((v) => v + 1)
  useEffect(() => {
    let off = false
    loadQuotes(client.id).then((r) => !off && setRows(r)).catch((e) => !off && setError(friendlyError(e)))
    return () => { off = true }
  }, [client.id, version])

  if (!rows) return error ? <ErrorBox error={error} /> : <Spinner />
  return (
    <div className="space-y-4">
      <button className="btn-primary" onClick={() => setEditing({})}><Plus size={16} />Nuevo presupuesto</button>
      {rows.length === 0 ? <Empty icon={ClipboardList} title="Sin presupuestos">Prepárale un presupuesto con los tratamientos, el descuento y, si quiere, el pago a plazos. Lo acepta firmando en la pantalla.</Empty> : (
        <div className="space-y-3">{rows.map((q) => (
          <QuoteCard key={q.id} quote={q} client={client} onEdit={() => setEditing(q)} onAccept={() => setAccepting(q)} onTicket={() => setTicketFor(q)}
            onChanged={reload} />
        ))}</div>
      )}
      {editing && <QuoteModal client={client} row={editing.id ? editing : null} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload() }} />}
      {accepting && <AcceptModal quote={accepting} client={client} onClose={() => setAccepting(null)} onDone={() => { setAccepting(null); reload() }} />}
      {ticketFor && (
        <TicketModal client={client} quoteId={ticketFor.id}
          presetLines={ticketFor.lines.map((l) => ({ kind: l.kind, service_id: l.service_id, product_id: l.product_id, name: l.name, category: l.category, description: l.description, qty: l.qty, unit_price: l.unit_price, discount_pct: l.discount_pct }))}
          onClose={() => setTicketFor(null)} onSaved={() => { reload(); onChanged?.() }} />
      )}
    </div>
  )
}

function QuoteCard({ quote: q, client, onEdit, onAccept, onTicket, onChanged }) {
  const [print, portal] = usePrint(<QuoteDocument quote={q} client={client} />)
  const [error, setError] = useState('')
  const [label, tone] = expired(q) ? ['Caducado', 'border-line bg-subtle text-muted'] : STATUS[q.status]
  async function reject() {
    if (!confirm('¿Marcar este presupuesto como rechazado?')) return
    try { await saveQuote({ id: q.id, status: 'rechazado' }); onChanged() } catch (e) { setError(friendlyError(e)) }
  }
  async function remove() {
    if (!confirm('¿Borrar este presupuesto?')) return
    try { await deleteQuote(q.id); onChanged() } catch (e) { setError(friendlyError(e)) }
  }
  return (
    <article className="card overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-subtle/50 px-5 py-3">
        <div>
          <p className="text-sm font-semibold">{q.title || 'Presupuesto'} · Nº {String(q.number).padStart(5, '0')}</p>
          <p className="text-xs text-muted">{fmtDate(q.created_at)}{q.valid_until ? ` · válido hasta el ${fmtDate(q.valid_until)}` : ''}{q.installments?.length > 1 ? ` · ${q.installments.length} plazos` : ''}</p>
        </div>
        <div className="flex items-center gap-3">
          <span className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${tone}`}>{label}</span>
          <span className="tabular text-lg font-semibold">{fmtMoney(q.total)}</span>
        </div>
      </header>
      <ul className="divide-y divide-line/70 px-5 text-sm">
        {q.lines.map((l, i) => (
          <li key={i} className="flex justify-between gap-3 py-2"><span className="flex items-center gap-2"><span className={`h-2 w-2 rounded-full ${AREAS[l.kind]?.dot}`} />{Number(l.qty) !== 1 ? `${Number(l.qty)} × ` : ''}{l.name || l.description}{Number(l.discount_pct) ? <span className="text-xs text-muted">dto. {Number(l.discount_pct)} %</span> : null}</span><span className="tabular">{fmtMoney(l.total)}</span></li>
        ))}
      </ul>
      <footer className="flex flex-wrap items-center gap-2 border-t border-line px-5 py-3">
        <button className="btn-ghost h-8" onClick={print}><Printer size={14} />Imprimir o PDF</button>
        {q.status === 'pendiente' && !expired(q) && <button className="btn-primary h-8" onClick={onAccept}><FileSignature size={14} />Aceptar con firma</button>}
        {(q.status === 'aceptado' || (q.status === 'pendiente' && !expired(q))) && <button className="btn-ghost h-8" onClick={onTicket}><ReceiptText size={14} />Hacer ticket</button>}
        {q.status === 'pendiente' && <button className="btn-ghost h-8" onClick={onEdit}>Editar</button>}
        {q.status === 'pendiente' && <button className="ml-auto text-xs font-semibold text-red-700 hover:underline" onClick={reject}>Rechazado</button>}
        {q.status === 'pendiente' && <button className="text-xs font-semibold text-muted hover:underline" onClick={remove}>Borrar</button>}
        {q.accepted_at && <span className="ml-auto inline-flex items-center gap-1 text-xs text-emerald-700"><Check size={13} />Firmado por {q.accepted_name} el {fmtDate(q.accepted_at)}</span>}
      </footer>
      {error && <div className="px-5 pb-3"><ErrorBox error={error} /></div>}
      {portal}
    </article>
  )
}

function QuoteModal({ client, row, onClose, onSaved }) {
  const s = useSettings()
  const [lines, setLines] = useState(() => (row?.lines || []).map((l, i) => ({ ...l, key: `q${i}` })))
  const [title, setTitle] = useState(row?.title || 'Presupuesto')
  const [days, setDays] = useState(row?.valid_until ? '' : '30')
  const [validUntil, setValidUntil] = useState(row?.valid_until || '')
  const [plazos, setPlazos] = useState(String(row?.installments?.length || 1))
  const [firstDue, setFirstDue] = useState(row?.installments?.[0]?.due || toDateKey(new Date()))
  const [notes, setNotes] = useState(row?.notes || '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  let n = 0
  const add = (line) => setLines((ls) => [...ls, { key: `n${Date.now()}${n++}`, qty: 1, discount_pct: 0, ...line }])
  const update = (k, patch) => setLines((ls) => ls.map((l) => (l.key === k ? { ...l, ...patch } : l)))
  const remove = (k) => setLines((ls) => ls.filter((l) => l.key !== k))
  const total = ticketSummary(lines).total
  const installments = useMemo(() => splitInstallments(total, Number(plazos) || 1, firstDue), [total, plazos, firstDue])

  async function save() {
    if (!lines.length) return setError('Añade al menos un tratamiento o producto.')
    setBusy(true); setError('')
    const until = validUntil || (days ? toDateKey(new Date(Date.now() + Number(days) * 86400e3)) : null)
    try {
      await saveQuote({
        ...(row ? { id: row.id } : { client_id: client.id, center_id: s.center.id }),
        title: title.trim() || 'Presupuesto', notes: notes.trim() || null, valid_until: until,
        lines: lines.map((l) => ({
          kind: l.kind, service_id: l.service_id || null, product_id: l.product_id || null, name: l.name || null, category: l.category || null,
          description: l.description || null, qty: Number(l.qty) || 1, unit_price: Number(String(l.unit_price).replace(',', '.')) || 0,
          discount_pct: Number(String(l.discount_pct || 0).replace(',', '.')) || 0, total: lineTotal(l),
        })),
        total, installments: installments.length > 1 ? installments : [],
      })
      onSaved()
    } catch (err) { setError(friendlyError(err)) }
    setBusy(false)
  }

  return (
    <Modal title={row ? 'Editar presupuesto' : 'Nuevo presupuesto'} subtitle={client.full_name} onClose={onClose} wide
      footer={<><button className="btn-ghost" onClick={onClose}>Cancelar</button><button className="btn-primary" onClick={save} disabled={busy || !lines.length}>{busy ? 'Guardando…' : `Guardar · ${fmtMoney(total)}`}</button></>}>
      <div className="space-y-4">
        <Field label="Título"><input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Plan de rejuvenecimiento facial" /></Field>
        <div className="flex flex-wrap gap-2">
          <AddMenu kind="medicina" items={serviceItems(s, 'medicina')} onPick={add} empty="No hay tratamientos de medicina estética." />
          <AddMenu kind="estetica" items={serviceItems(s, 'estetica')} onPick={add} empty="No hay tratamientos de estética." />
          <AddMenu kind="producto" items={productItems(s)} onPick={add} empty="No hay productos a la venta." />
        </div>
        {lines.length > 0 && <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line">{lines.map((l) => <LineRow key={l.key} line={l} noStaff onChange={(p) => update(l.key, p)} onRemove={() => remove(l.key)} />)}</ul>}
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Válido" hint={validUntil ? undefined : 'Días desde hoy'}>
            {row ? <input type="date" className="input" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
              : <select className="input" value={days} onChange={(e) => setDays(e.target.value)}><option value="15">15 días</option><option value="30">30 días</option><option value="60">60 días</option><option value="90">90 días</option><option value="">Sin caducidad</option></select>}
          </Field>
          <Field label="Pago"><select className="input" value={plazos} onChange={(e) => setPlazos(e.target.value)}>{[1, 2, 3, 4, 6, 10, 12].map((p) => <option key={p} value={p}>{p === 1 ? 'De una vez' : `${p} plazos sin intereses`}</option>)}</select></Field>
          {Number(plazos) > 1 && <Field label="Primer plazo"><input type="date" className="input" value={firstDue} onChange={(e) => setFirstDue(e.target.value)} /></Field>}
        </div>
        {installments.length > 1 && (
          <p className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl bg-subtle/60 px-4 py-2.5 text-sm"><CalendarClock size={15} className="text-accent" />{installments.map((p, i) => <span key={i} className="tabular">{fmtDate(p.due)}: <b>{fmtMoney(p.amount)}</b></span>)}</p>
        )}
        <Field label="Notas para la clienta"><textarea className="input min-h-[70px]" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Qué incluye, cada cuánto son las sesiones, revisiones…" /></Field>
        {error && <ErrorBox error={error} />}
      </div>
    </Modal>
  )
}

function AcceptModal({ quote, client, onClose, onDone }) {
  const [name, setName] = useState(client.full_name || '')
  const [signature, setSignature] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function accept() {
    setBusy(true); setError('')
    try { await acceptQuote(quote.id, signature, name); onDone() } catch (err) { setError(friendlyError(err)) }
    setBusy(false)
  }
  return (
    <Modal title="Aceptar presupuesto" subtitle={`${client.full_name} · ${fmtMoney(quote.total)}`} onClose={onClose} wide
      footer={<><button className="btn-ghost" onClick={onClose}><X size={15} />Cerrar</button><button className="btn-primary" disabled={busy || !signature || !name.trim()} onClick={accept}><FileSignature size={15} />{busy ? 'Guardando…' : 'Acepto el presupuesto'}</button></>}>
      <div className="space-y-4">
        <div className="max-h-[40vh] overflow-y-auto rounded-xl border border-line p-3"><QuoteDocument quote={quote} client={client} /></div>
        <Field label="Nombre de quien acepta"><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <SignaturePad onChange={setSignature} height={160} />
        {error && <ErrorBox error={error} />}
      </div>
    </Modal>
  )
}
