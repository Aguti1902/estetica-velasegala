import { Ban, FileText, MoreHorizontal, Pin, PinOff, Printer, Receipt, StickyNote, Trash2, Wallet } from 'lucide-react'
import { useEffect, useState } from 'react'
import PaymentRows from './PaymentRows'
import { usePrint } from './Printable'
import TicketReceipt from './TicketReceipt'
import InvoiceModal from './InvoiceModal'
import { liveInvoice } from '../lib/invoices'
import { Empty, ErrorBox, Field, Modal } from './ui'
import { useAuth } from '../lib/auth'
import { deleteNote, loadNotes, payTicket, saveNote, voidTicket } from '../lib/data'
import { friendlyError } from '../lib/errors'
import { METHODS, fmtDateTime, fmtMoney } from '../lib/format'
import { useSettings } from '../lib/settings'
import { AREAS, amountInput, paymentsError, paymentsPayload, ticketNumber } from '../lib/tickets'

/** Pestaña «Tickets» de la ficha: todo lo que se ha hecho y llevado, con lo pendiente */
export function TicketsTab({ tickets, onNew, onChanged }) {
  const [paying, setPaying] = useState(null)
  const [voiding, setVoiding] = useState(null)
  const [invoicing, setInvoicing] = useState(null)
  const valid = tickets.filter((t) => t.status === 'valido')
  const byArea = {}
  for (const t of valid) for (const l of t.lines || []) byArea[l.kind] = (byArea[l.kind] || 0) + Number(l.total)
  const pending = valid.reduce((x, t) => x + Math.max(0, Number(t.total) - Number(t.paid)), 0)

  if (!tickets.length) {
    return <Empty icon={Receipt} title="Todavía no tiene tickets" action={<button className="btn-primary" onClick={onNew}>Nuevo ticket</button>}>Cada vez que se le haga un tratamiento o se lleve un producto, añádelo aquí y quedará en su historial.</Empty>
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {['medicina', 'estetica', 'producto', 'tarjeta_regalo'].filter((k) => byArea[k]).map((k) => (
          <span key={k} className="inline-flex items-center gap-2 rounded-full border border-line bg-white px-3 py-1.5 text-sm">
            <span className={`h-2 w-2 rounded-full ${AREAS[k].dot}`} />{AREAS[k].label}<b className="tabular">{fmtMoney(byArea[k])}</b>
          </span>
        ))}
        {pending > 0.004 && <span className="inline-flex items-center gap-2 rounded-full border border-red-200 bg-red-50 px-3 py-1.5 text-sm text-red-700">Pendiente de cobro <b className="tabular">{fmtMoney(pending)}</b></span>}
      </div>
      {tickets.map((t) => <TicketCard key={t.id} ticket={t} onPay={() => setPaying(t)} onVoid={() => setVoiding(t)} onInvoice={() => setInvoicing(t)} />)}
      {invoicing && <InvoiceModal ticketId={invoicing.id} clientId={invoicing.client_id} onClose={() => setInvoicing(null)} onChanged={onChanged} />}
      {paying && <PayPendingModal ticket={paying} onClose={() => setPaying(null)} onDone={() => { setPaying(null); onChanged() }} />}
      {voiding && <VoidModal ticket={voiding} onClose={() => setVoiding(null)} onDone={() => { setVoiding(null); onChanged() }} />}
    </div>
  )
}

function TicketCard({ ticket: t, onPay, onVoid, onInvoice }) {
  const { isAdmin } = useAuth()
  const s = useSettings()
  const [menu, setMenu] = useState(false)
  const [print, portal] = usePrint(<TicketReceipt ticket={t} centerName={s.center?.name} />)
  const pending = Math.round((Number(t.total) - Number(t.paid)) * 100) / 100
  const voided = t.status === 'anulado'
  const lines = [...(t.lines || [])].sort((a, b) => a.position - b.position)
  const invoice = liveInvoice(t.invoices || [])
  return (
    <article className={`card overflow-hidden ${voided ? 'opacity-60' : ''}`}>
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-subtle/50 px-5 py-3">
        <div className="flex items-center gap-3">
          <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-line bg-white text-accent"><Receipt size={16} /></span>
          <div>
            <p className="text-sm font-semibold">{fmtDateTime(t.created_at)}</p>
            <p className="text-xs text-muted">Ticket {ticketNumber(t.number)}{t.author?.full_name ? ` · ${t.author.full_name}` : ''}
              {invoice && <> · <button className="font-medium text-accent hover:underline" onClick={onInvoice}>Factura {invoice.code}</button></>}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {voided ? <span className="rounded-full border border-red-200 bg-red-50 px-2.5 py-0.5 text-xs font-medium text-red-700">Anulado</span>
            : pending > 0.004 ? <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800">Pendiente {fmtMoney(pending)}</span>
              : <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-800">Pagado</span>}
          <span className="tabular ml-2 text-lg font-semibold">{fmtMoney(t.total)}</span>
          <div className="relative">
            <button className="rounded-lg p-1.5 text-muted hover:bg-white hover:text-ink" onClick={() => setMenu((v) => !v)} aria-label="Más opciones" aria-expanded={menu}><MoreHorizontal size={18} /></button>
            {menu && (
              <div className="absolute right-0 z-20 mt-1 w-48 rounded-xl border border-line bg-white p-1 shadow-xl" onMouseLeave={() => setMenu(false)}>
                <MenuItem icon={Printer} onClick={() => { setMenu(false); print() }}>Imprimir ticket</MenuItem>
                <MenuItem icon={FileText} onClick={() => { setMenu(false); onInvoice() }}>{invoice ? 'Ver factura' : 'Factura'}</MenuItem>
                {!voided && pending > 0.004 && <MenuItem icon={Wallet} onClick={() => { setMenu(false); onPay() }}>Cobrar lo pendiente</MenuItem>}
                {!voided && isAdmin && <MenuItem icon={Ban} danger onClick={() => { setMenu(false); onVoid() }}>Anular ticket</MenuItem>}
              </div>
            )}
          </div>
        </div>
      </header>
      <ul className="divide-y divide-line/70 px-5">
        {lines.map((l) => (
          <li key={l.id} className="flex items-center justify-between gap-4 py-2.5 text-sm">
            <span className="flex min-w-0 items-center gap-2.5">
              <span className={`h-2 w-2 shrink-0 rounded-full ${AREAS[l.kind]?.dot}`} title={AREAS[l.kind]?.label} />
              <span className="min-w-0">
                <span className="font-medium">{Number(l.qty) !== 1 ? `${Number(l.qty)} × ` : ''}{l.description}</span>
                <span className="block text-xs text-muted">
                  {AREAS[l.kind]?.label}{l.staff?.full_name ? ` · ${l.staff.full_name}` : ''}{Number(l.discount_pct) > 0 ? ` · dto. ${Number(l.discount_pct)} %` : ''}
                </span>
              </span>
            </span>
            <span className="tabular shrink-0">{fmtMoney(l.total)}</span>
          </li>
        ))}
      </ul>
      {(t.notes || (t.payments || []).length > 0 || voided) && (
        <footer className="space-y-2 border-t border-line px-5 py-3 text-sm">
          {(t.payments || []).length > 0 && (
            <p className="text-muted">Cobrado: {t.payments.map((p) => `${fmtMoney(p.amount)} ${p.method === 'tarjeta_regalo' ? `con tarjeta regalo ${p.gift_card?.code || ''}` : `en ${(METHODS[p.method] || p.method).toLowerCase()}`}`).join(' · ')}</p>
          )}
          {voided && <p className="text-red-700">Motivo de la anulación: {t.void_reason}</p>}
          {t.notes && <p className="rounded-lg bg-accent-soft/60 px-3 py-2 whitespace-pre-line text-[#5e4529]">{t.notes}</p>}
        </footer>
      )}
      {portal}
    </article>
  )
}

function MenuItem({ icon: Icon, children, onClick, danger }) {
  return (
    <button onClick={onClick} className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm ${danger ? 'text-red-600 hover:bg-red-50' : 'hover:bg-subtle'}`}>
      <Icon size={15} />{children}
    </button>
  )
}

function PayPendingModal({ ticket, onClose, onDone }) {
  const s = useSettings()
  const pending = Math.round((Number(ticket.total) - Number(ticket.paid)) * 100) / 100
  const sellsGift = (ticket.lines || []).some((l) => l.kind === 'tarjeta_regalo')
  const [rows, setRows] = useState([{ method: 'tarjeta', amount: amountInput(pending), touched: true }])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit() {
    const err = paymentsError(rows, pending)
    if (err) return setError(err)
    setBusy(true); setError('')
    try {
      for (const p of paymentsPayload(rows, s.brand.giftPrefix)) await payTicket(ticket.id, p)
      onDone()
    } catch (e) { setError(friendlyError(e)) }
    setBusy(false)
  }
  return (
    <Modal title={`Cobrar lo pendiente · ${ticketNumber(ticket.number)}`} subtitle={`Quedan ${fmtMoney(pending)} de ${fmtMoney(ticket.total)}`} onClose={onClose}
      footer={<><button className="btn-ghost" onClick={onClose}>Cancelar</button><button className="btn-primary" onClick={submit} disabled={busy}>{busy ? 'Cobrando…' : 'Cobrar'}</button></>}>
      <PaymentRows rows={rows} onChange={setRows} pending={pending} allowGift={!sellsGift} />
      <div className="mt-4"><ErrorBox error={error} /></div>
    </Modal>
  )
}

function VoidModal({ ticket, onClose, onDone }) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit() {
    if (!reason.trim()) return setError('Escribe el motivo.')
    setBusy(true); setError('')
    try { await voidTicket(ticket.id, reason); onDone() } catch (e) { setError(friendlyError(e)) }
    setBusy(false)
  }
  return (
    <Modal title={`Anular el ticket ${ticketNumber(ticket.number)}`} onClose={onClose}
      footer={<><button className="btn-ghost" onClick={onClose}>No anular</button><button className="btn-danger" onClick={submit} disabled={busy}>{busy ? 'Anulando…' : 'Anular ticket'}</button></>}>
      <p className="mb-4 text-sm text-muted">Se quitan sus cobros de la caja, los productos vuelven al stock y, si se pagó con tarjeta regalo, el saldo vuelve a la tarjeta. Si la caja de ese día ya está cerrada, no se puede anular.</p>
      <Field label="Motivo"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} autoFocus placeholder="Ej.: se cobró dos veces" /></Field>
      <div className="mt-4"><ErrorBox error={error} /></div>
    </Modal>
  )
}

/** Pestaña «Anotaciones» de la ficha */
export function NotesTab({ clientId }) {
  const { staff, isAdmin } = useAuth()
  const [notes, setNotes] = useState(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let cancelled = false
    loadNotes(clientId).then((r) => { if (!cancelled) setNotes(r) }).catch((e) => { if (!cancelled) setError(friendlyError(e)) })
    return () => { cancelled = true }
  }, [clientId, version])

  const reload = () => setVersion((v) => v + 1)
  async function add(e) {
    e.preventDefault()
    if (!text.trim()) return
    setBusy(true); setError('')
    try { await saveNote({ client_id: clientId, body: text.trim() }); setText(''); reload() } catch (err) { setError(friendlyError(err)) }
    setBusy(false)
  }
  async function act(fn) { setError(''); try { await fn(); reload() } catch (err) { setError(friendlyError(err)) } }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
      <form onSubmit={add} className="card h-fit p-5">
        <Field label="Nueva anotación">
          <textarea className="input min-h-28" value={text} onChange={(e) => setText(e.target.value)} placeholder="Ej.: Prefiere cita por la tarde. Piel sensible, usar producto sin perfume." />
        </Field>
        <button className="btn-primary mt-3" disabled={busy || !text.trim()}><StickyNote size={15} />Guardar anotación</button>
        <div className="mt-3"><ErrorBox error={error} /></div>
      </form>
      <div className="space-y-3">
        {notes === null ? null : notes.length === 0 ? <Empty icon={StickyNote} title="Sin anotaciones">Lo que apuntéis aquí lo verá todo el equipo al abrir la ficha.</Empty> : notes.map((n) => {
          const mine = n.author_id === staff.id || isAdmin
          return (
            <div key={n.id} className={`card p-4 ${n.pinned ? 'border-sand bg-accent-soft/40' : ''}`}>
              <p className="text-sm whitespace-pre-line">{n.body}</p>
              <div className="mt-2 flex items-center justify-between gap-3 text-xs text-muted">
                <span>{n.author?.full_name || 'Equipo'} · {fmtDateTime(n.created_at)}{n.pinned ? ' · fijada' : ''}</span>
                {mine && (
                  <span className="flex gap-1">
                    <button className="rounded-md p-1 hover:bg-subtle hover:text-ink" onClick={() => act(() => saveNote({ id: n.id, pinned: !n.pinned }))} aria-label={n.pinned ? 'Quitar de arriba' : 'Fijar arriba'} title={n.pinned ? 'Quitar de arriba' : 'Fijar arriba'}>{n.pinned ? <PinOff size={14} /> : <Pin size={14} />}</button>
                    <button className="rounded-md p-1 hover:bg-red-50 hover:text-red-600" onClick={() => { if (window.confirm('¿Borrar esta anotación?')) act(() => deleteNote(n.id)) }} aria-label="Borrar anotación" title="Borrar"><Trash2 size={14} /></button>
                  </span>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
