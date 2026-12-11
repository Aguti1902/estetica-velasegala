import { ChevronDown, Copy, Gift, MessageCircle, Minus, PenLine, Plus, Printer, Search, Ticket, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import ClientPicker from './ClientPicker'
import PaymentRows from './PaymentRows'
import { usePrint } from './Printable'
import TicketReceipt, { GiftCardFace } from './TicketReceipt'
import { ErrorBox, Field, Modal } from './ui'
import { createTicket, loadTicket, setAppointmentStatus } from '../lib/data'
import { friendlyError } from '../lib/errors'
import { fmtMoney } from '../lib/format'
import { waLink } from '../lib/messages'
import { useSettings } from '../lib/settings'
import { AREAS, amountInput, giftCardMessage, lineTotal, paymentsError, paymentsPayload, ticketSummary } from '../lib/tickets'

let seq = 0
const key = () => `l${++seq}`

/**
 * Ticket de la ficha: se añaden tratamientos de Medicina estética, de Estética,
 * productos de venta y tarjetas regalo; se cobra (o se deja pendiente) y queda guardado.
 *  · client: la clienta (si no hay, se puede elegir o dejar sin clienta)
 *  · appointment: si se cobra una cita, la trae ya puesta
 *  · startWith: 'tarjeta_regalo' para abrir directamente con una tarjeta regalo
 */
export default function TicketModal({ client: initialClient, appointment, startWith, onClose, onSaved, onUseBono }) {
  const s = useSettings()
  const [client, setClient] = useState(initialClient || appointment?.client || null)
  const [lines, setLines] = useState(() => initialLines(s, appointment, startWith))
  const [notes, setNotes] = useState('')
  const [payRows, setPayRows] = useState([{ method: 'tarjeta', amount: '', touched: false }])
  const [later, setLater] = useState(false)
  const [markDone, setMarkDone] = useState(appointment ? appointment.status !== 'completed' : false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(null) // ticket guardado

  const sum = ticketSummary(lines)
  // La primera forma de pago sigue al total mientras no se toque
  const rows = useMemo(() => {
    const others = payRows.slice(1).reduce((t, r) => t + (Number(String(r.amount || '').replace(',', '.')) || 0), 0)
    return payRows.map((r, i) => (i === 0 && !r.touched && r.method !== 'tarjeta_regalo'
      ? { ...r, amount: amountInput(Math.max(0, sum.total - others)) }
      : r))
  }, [payRows, sum.total])
  const paying = later ? 0 : ticketSummary([], rows).paying
  const pending = Math.round((sum.total - paying) * 100) / 100
  const sellsGift = lines.some((l) => l.kind === 'tarjeta_regalo')

  const add = (line) => setLines((ls) => [...ls, { key: key(), qty: 1, discount_pct: 0, ...line }])
  const update = (k, patch) => setLines((ls) => ls.map((l) => (l.key === k ? { ...l, ...patch } : l)))
  const remove = (k) => setLines((ls) => ls.filter((l) => l.key !== k))

  async function submit() {
    setError('')
    if (!lines.length) return setError('Añade al menos un tratamiento, producto o tarjeta regalo.')
    for (const l of lines) {
      if (l.kind === 'otro' && !l.description?.trim()) return setError('Escribe el concepto de la línea «Otro».')
      if (l.kind === 'tarjeta_regalo' && !(lineTotal(l) > 0)) return setError('Pon el importe de la tarjeta regalo.')
    }
    if (!later) {
      if (sellsGift && rows.some((r) => r.method === 'tarjeta_regalo' && Number(r.amount))) return setError('Una tarjeta regalo no se puede pagar con otra tarjeta regalo.')
      const err = paymentsError(rows, sum.total)
      if (err) return setError(err)
    }
    setBusy(true)
    try {
      const id = await createTicket({
        center_id: appointment?.center_id || s.center.id,
        client_id: client?.id || null,
        appointment_id: appointment?.id || null,
        notes: notes.trim() || null,
        lines: lines.map((l) => ({
          kind: l.kind, service_id: l.service_id || null, product_id: l.product_id || null,
          description: l.kind === 'otro' || l.kind === 'tarjeta_regalo' ? (l.description || '').trim() || null : null,
          qty: Number(String(l.qty).replace(',', '.')) || 1,
          unit_price: Number(String(l.unit_price).replace(',', '.')) || 0,
          discount_pct: Number(String(l.discount_pct || 0).replace(',', '.')) || 0,
          staff_id: l.staff_id || null,
          gift: l.kind === 'tarjeta_regalo' ? { beneficiary_name: l.beneficiary_name, beneficiary_phone: l.beneficiary_phone, message: l.message } : undefined,
        })),
        payments: later ? [] : paymentsPayload(rows, s.brand.giftPrefix),
      })
      if (appointment && markDone && appointment.status !== 'completed') {
        try { await setAppointmentStatus(appointment.id, 'completed') } catch { /* el ticket ya está guardado */ }
      }
      onSaved?.(id)
      setSaved(await loadTicket(id))
    } catch (err) { setError(friendlyError(err)) }
    setBusy(false)
  }

  if (saved) return <TicketDone ticket={saved} client={client} onClose={onClose} />

  const title = appointment ? `Cobrar · ${appointment.client?.full_name || client?.full_name || ''}` : client ? `Nuevo ticket · ${client.full_name}` : 'Nuevo ticket'
  return (
    <Modal
      wide="xl"
      title={title}
      subtitle="Añade lo que se ha hecho y lo que se lleva. Queda guardado en la ficha."
      onClose={onClose}
      footer={(
        <>
          {appointment && onUseBono && <button type="button" className="btn-ghost mr-auto" onClick={onUseBono}><Ticket size={15} />Pagar con un bono de sesiones</button>}
          <button type="button" className="btn-ghost" onClick={onClose}>Cancelar</button>
          <button type="button" className="btn-primary min-w-44" onClick={submit} disabled={busy || !lines.length}>
            {busy ? 'Guardando…' : later || paying === 0 ? 'Guardar ticket' : `Guardar y cobrar ${fmtMoney(paying)}`}
          </button>
        </>
      )}
    >
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0">
          {!initialClient && !appointment && (
            <Field label="Clienta" className="mb-4" hint="Puedes dejarlo sin clienta (por ejemplo, una tarjeta regalo para alguien de fuera)."><ClientPicker value={client} onChange={setClient} /></Field>
          )}

          <div className="flex flex-wrap gap-2">
            <AddMenu kind="medicina" items={serviceItems(s, 'medicina')} onPick={add} empty="No hay tratamientos de Medicina estética. Ponles el área en Ajustes › Tratamientos." />
            <AddMenu kind="estetica" items={serviceItems(s, 'estetica')} onPick={add} empty="No hay tratamientos de Estética." />
            <AddMenu kind="producto" items={productItems(s)} onPick={add} empty="No hay productos de venta. Márcalos como «Se vende» en Inventario." />
            <button type="button" className="btn-ghost" onClick={() => add({ kind: 'tarjeta_regalo', unit_price: '', description: 'Tarjeta regalo' })}><Gift size={15} className="text-[#b5838d]" />Tarjeta regalo</button>
            <button type="button" className="btn-ghost" onClick={() => add({ kind: 'otro', unit_price: '', description: '' })}><PenLine size={15} className="text-muted" />Otro concepto</button>
          </div>

          <div className="mt-4 overflow-hidden rounded-[14px] border border-line">
            {lines.length === 0 ? (
              <p className="px-5 py-12 text-center text-sm text-muted">Abre un desplegable y elige lo que se ha hecho o lo que se lleva.</p>
            ) : (
              <ul className="divide-y divide-line">
                {lines.map((l) => <LineRow key={l.key} line={l} onChange={(p) => update(l.key, p)} onRemove={() => remove(l.key)} />)}
              </ul>
            )}
          </div>

          <Field label="Anotaciones del ticket" className="mt-4" hint="Quedan guardadas en la ficha junto al ticket.">
            <textarea className="input min-h-20" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Ej.: 1 ml en labios, revisión en 15 días. Le ha gustado mucho la higiene." />
          </Field>
        </div>

        <aside className="space-y-4">
          <div className="rounded-[14px] bg-night p-5 text-white">
            {Object.entries(sum.byArea).map(([k, v]) => (
              <div key={k} className="flex justify-between text-sm text-night-text"><span className="flex items-center gap-2"><span className={`h-2 w-2 rounded-full ${AREAS[k].dot}`} />{AREAS[k].label}</span><span className="tabular">{fmtMoney(v)}</span></div>
            ))}
            {sum.discount > 0 && <div className="mt-1 flex justify-between text-sm text-night-text"><span>Descuentos</span><span className="tabular">− {fmtMoney(sum.discount)}</span></div>}
            <div className="mt-3 flex items-end justify-between border-t border-night-line pt-3">
              <span className="text-sm text-night-text">Total</span>
              <span className="tabular text-[34px] leading-none font-semibold tracking-tight">{fmtMoney(sum.total)}</span>
            </div>
          </div>

          <div>
            <div className="mb-2 flex items-center justify-between">
              <span className="label mb-0">Cobro</span>
              <label className="flex items-center gap-2 text-[13px] text-muted"><input type="checkbox" checked={later} onChange={(e) => setLater(e.target.checked)} />Cobrar más tarde</label>
            </div>
            {later ? (
              <p className="rounded-xl border border-dashed border-line bg-white px-4 py-3 text-sm text-muted">El ticket se guarda con {fmtMoney(sum.total)} pendientes. Se cobran desde la ficha, en Tickets.</p>
            ) : (
              <PaymentRows rows={rows} onChange={(fn) => setPayRows((prev) => fn(prev.map((r, i) => (i === 0 && !r.touched ? rows[0] : r))))} pending={pending} allowGift={!sellsGift} />
            )}
            {!later && pending > 0.004 && sum.total > 0 && (
              <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">Quedarán <b className="tabular">{fmtMoney(pending)}</b> pendientes de cobro.</p>
            )}
          </div>

          {appointment && appointment.status !== 'completed' && (
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={markDone} onChange={(e) => setMarkDone(e.target.checked)} />Marcar la cita como realizada</label>
          )}
          <ErrorBox error={error} />
        </aside>
      </div>
    </Modal>
  )
}

function initialLines(s, appointment, startWith) {
  if (startWith === 'tarjeta_regalo') return [{ key: key(), kind: 'tarjeta_regalo', qty: 1, discount_pct: 0, unit_price: '', description: 'Tarjeta regalo' }]
  if (!appointment?.service_id) return []
  const svc = s.servicesById[appointment.service_id]
  if (!svc) return []
  return [{
    key: key(), kind: svc.area || 'estetica', service_id: svc.id, name: svc.name, category: svc.category,
    qty: 1, discount_pct: 0, unit_price: appointment.price ?? svc.price ?? 0, staff_id: appointment.staff_id || '',
  }]
}

const serviceItems = (s, area) =>
  s.activeServices.filter((x) => (x.area || 'estetica') === area).map((x) => ({
    id: x.id, group: x.category, name: x.name, price: x.price,
    line: { kind: area, service_id: x.id, name: x.name, category: x.category, unit_price: x.price ?? 0 },
  }))

const productItems = (s) =>
  (s.products || []).filter((p) => p.active && p.for_sale).map((p) => ({
    id: p.id, group: p.category, name: p.name, price: p.sale_price, extra: `stock ${Number(p.stock)}`, low: Number(p.stock) <= 0,
    line: { kind: 'producto', product_id: p.id, name: p.name, category: p.category, unit_price: p.sale_price ?? 0 },
  }))

/** Desplegable con buscador, agrupado por categoría */
function AddMenu({ kind, items, onPick, empty }) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const ref = useRef(null)
  useEffect(() => {
    if (!open) return undefined
    const onDown = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false) }
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false) } }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey, true)
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey, true) }
  }, [open])

  const groups = useMemo(() => {
    const term = q.trim().toLowerCase()
    const list = term ? items.filter((i) => `${i.name} ${i.group}`.toLowerCase().includes(term)) : items
    const m = new Map()
    for (const i of list) { if (!m.has(i.group)) m.set(i.group, []); m.get(i.group).push(i) }
    return [...m.entries()]
  }, [items, q])

  const pick = (i) => { onPick(i.line); setOpen(false); setQ('') }
  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        className={`btn h-10 border px-4 ${open ? 'border-night bg-night text-white' : 'border-line bg-white hover:bg-subtle'}`}
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        <span className={`h-2.5 w-2.5 rounded-full ${AREAS[kind].dot}`} />
        {AREAS[kind].label}
        <span className={`tabular rounded-full px-1.5 text-xs ${open ? 'bg-white/15' : 'bg-subtle text-muted'}`}>{items.length}</span>
        <ChevronDown size={15} className={`transition ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && (
        <div className="absolute top-full left-0 z-30 mt-2 w-[min(380px,85vw)] overflow-hidden rounded-[14px] border border-line bg-white shadow-2xl shadow-black/15">
          <div className="border-b border-line p-2">
            <div className="relative">
              <Search size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
              <input
                autoFocus
                className="input border-0 pl-9 focus:ring-0"
                placeholder={`Buscar en ${AREAS[kind].label.toLowerCase()}…`}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); const first = groups[0]?.[1][0]; if (first) pick(first) } }}
              />
            </div>
          </div>
          <div className="max-h-80 overflow-y-auto p-1.5">
            {items.length === 0 ? <p className="px-3 py-6 text-center text-sm text-muted">{empty}</p>
              : groups.length === 0 ? <p className="px-3 py-6 text-center text-sm text-muted">Nada con «{q}»</p>
                : groups.map(([g, list]) => (
                  <div key={g} className="mb-1">
                    <p className="px-3 pt-2 pb-1 text-xs font-medium text-muted">{g}</p>
                    {list.map((i) => (
                      <button key={i.id} type="button" onClick={() => pick(i)} className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm hover:bg-subtle">
                        <span className="min-w-0">
                          <span className="block truncate font-medium">{i.name}</span>
                          {i.extra && <span className={`text-xs ${i.low ? 'text-red-600' : 'text-muted'}`}>{i.extra}</span>}
                        </span>
                        <span className="tabular shrink-0 text-muted">{i.price != null ? fmtMoney(i.price) : '—'}</span>
                      </button>
                    ))}
                  </div>
                ))}
          </div>
        </div>
      )}
    </div>
  )
}

function LineRow({ line: l, onChange, onRemove }) {
  const s = useSettings()
  const isService = l.kind === 'medicina' || l.kind === 'estetica'
  const total = lineTotal(l)
  const staff = s.activeStaff.filter((x) => x.role !== 'recepcion')
  return (
    <li className="bg-white px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${AREAS[l.kind].dot}`} title={AREAS[l.kind].label} />
        <div className="min-w-40 flex-1">
          {l.kind === 'otro' ? (
            <input className="input h-9" placeholder="Concepto" value={l.description} onChange={(e) => onChange({ description: e.target.value })} autoFocus />
          ) : (
            <>
              <p className="leading-tight font-medium">{l.kind === 'tarjeta_regalo' ? 'Tarjeta regalo' : l.name}</p>
              <p className="text-xs text-muted">{AREAS[l.kind].label}{l.category ? ` · ${l.category}` : ''}</p>
            </>
          )}
        </div>

        {l.kind !== 'tarjeta_regalo' && (
          <div className="flex items-center rounded-[9px] border border-line" aria-label="Unidades">
            <button type="button" className="px-2 py-1.5 text-muted hover:text-ink disabled:opacity-30" onClick={() => onChange({ qty: Math.max(1, Number(l.qty) - 1) })} disabled={Number(l.qty) <= 1} aria-label="Una menos"><Minus size={14} /></button>
            <span className="tabular w-7 text-center text-sm">{l.qty}</span>
            <button type="button" className="px-2 py-1.5 text-muted hover:text-ink" onClick={() => onChange({ qty: Number(l.qty) + 1 })} aria-label="Una más"><Plus size={14} /></button>
          </div>
        )}
        <MoneyInput label="Precio" value={l.unit_price} onChange={(v) => onChange({ unit_price: v })} autoFocus={l.kind === 'tarjeta_regalo'} />
        {l.kind !== 'tarjeta_regalo' && (
          <div className="relative w-[70px]">
            <input className="input tabular h-9 pr-6 text-right" inputMode="decimal" value={l.discount_pct || ''} placeholder="0" onChange={(e) => onChange({ discount_pct: e.target.value })} aria-label="Descuento en %" title="Descuento" />
            <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-xs text-muted">%</span>
          </div>
        )}
        <span className="tabular w-20 text-right font-semibold">{fmtMoney(total)}</span>
        <button type="button" className="rounded-lg p-1.5 text-muted hover:bg-red-50 hover:text-red-600" onClick={onRemove} aria-label="Quitar"><Trash2 size={15} /></button>
      </div>

      {isService && staff.length > 0 && (
        <div className="mt-2 pl-5.5">
          <select className="input h-8 w-auto py-0 text-[13px]" value={l.staff_id || ''} onChange={(e) => onChange({ staff_id: e.target.value })} aria-label="Quién lo ha hecho">
            <option value="">¿Quién lo ha hecho?</option>
            {staff.map((x) => <option key={x.id} value={x.id}>{x.full_name}</option>)}
          </select>
        </div>
      )}
      {l.kind === 'tarjeta_regalo' && (
        <div className="mt-3 grid gap-2 pl-5.5 sm:grid-cols-2">
          <div className="flex flex-wrap gap-1.5 sm:col-span-2">
            {[50, 100, 150, 200].map((v) => (
              <button key={v} type="button" onClick={() => onChange({ unit_price: v })} className={`rounded-full border px-3 py-1 text-xs font-medium ${Number(l.unit_price) === v ? 'border-night bg-night text-white' : 'border-line hover:bg-subtle'}`}>{v} €</button>
            ))}
          </div>
          <input className="input h-9" placeholder="Para quién (nombre)" value={l.beneficiary_name || ''} onChange={(e) => onChange({ beneficiary_name: e.target.value })} />
          <input className="input h-9" placeholder="Su teléfono (para mandársela)" value={l.beneficiary_phone || ''} onChange={(e) => onChange({ beneficiary_phone: e.target.value })} />
          <input className="input h-9 sm:col-span-2" placeholder="Dedicatoria (opcional)" value={l.message || ''} onChange={(e) => onChange({ message: e.target.value })} />
        </div>
      )}
    </li>
  )
}

function MoneyInput({ value, onChange, label, autoFocus }) {
  return (
    <div className="relative w-24">
      <input className="input tabular h-9 pr-6 text-right" inputMode="decimal" value={value} placeholder="0" onChange={(e) => onChange(e.target.value)} aria-label={label} autoFocus={autoFocus} />
      <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-xs text-muted">€</span>
    </div>
  )
}

/** Después de guardar: el ticket, imprimir y, si hay tarjetas regalo, imprimirlas o mandarlas */
export function TicketDone({ ticket, client, onClose }) {
  const s = useSettings()
  const cards = (ticket.lines || []).filter((l) => l.gift_card_id)
  const [print, portal] = usePrint(<TicketReceipt ticket={ticket} centerName={s.center?.name} />)
  return (
    <Modal
      title="Ticket guardado"
      subtitle="Ya está en la ficha. Puedes imprimirlo o cerrar."
      onClose={onClose}
      footer={<><button className="btn-ghost" onClick={print}><Printer size={15} />Imprimir ticket</button><button className="btn-primary" onClick={onClose}>Hecho</button></>}
    >
      <div className="rounded-[14px] border border-line p-5"><TicketReceipt ticket={ticket} compact /></div>
      {cards.length > 0 && <GiftCardsIssued ticketLines={cards} buyerPhone={client?.phone} />}
      {portal}
    </Modal>
  )
}

function GiftCardsIssued({ ticketLines, buyerPhone }) {
  return (
    <div className="mt-5 space-y-5">
      {ticketLines.filter((l) => l.gift_card).map((l) => <GiftCardBlock key={l.id} card={l.gift_card} fallbackPhone={buyerPhone} />)}
    </div>
  )
}

export function GiftCardBlock({ card, fallbackPhone }) {
  const s = useSettings()
  const [print, portal] = usePrint(<div className="pt-10"><GiftCardFace card={card} /></div>)
  const phone = card.beneficiary_phone || fallbackPhone
  return (
    <div>
      <GiftCardFace card={card} />
      <div className="mt-3 flex flex-wrap justify-center gap-2">
        <button type="button" className="btn-ghost" onClick={print}><Printer size={15} />Imprimir tarjeta</button>
        {phone && <a className="btn-ghost" href={waLink(phone, giftCardMessage(card, s.brand.name))} target="_blank" rel="noreferrer"><MessageCircle size={15} />Mandar por WhatsApp</a>}
        <button type="button" className="btn-ghost" onClick={() => navigator.clipboard?.writeText(card.code)}><Copy size={15} />Copiar código</button>
      </div>
      {portal}
    </div>
  )
}
