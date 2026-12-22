import { Gift, Hourglass, Plus, Search, Wallet } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { GiftCardBlock } from '../components/TicketModal'
import TicketModal from '../components/TicketModal'
import { Empty, ErrorBox, Field, Kpi, Modal, PageHeader, Spinner, Tabs } from '../components/ui'
import { useAuth } from '../lib/auth'
import { loadGiftCardMoves, loadGiftCards, updateGiftCard } from '../lib/data'
import { friendlyError } from '../lib/errors'
import { fmtDate, fmtDateTime, fmtMoney, toDateKey } from '../lib/format'
import { GIFT_STATES, giftCardState, ticketNumber } from '../lib/tickets'

const FILTERS = [['activa', 'Activas'], ['gastada', 'Gastadas'], ['caducada', 'Caducadas'], ['anulada', 'Anuladas'], ['todas', 'Todas']]

export default function GiftCardsPage() {
  const [status, setStatus] = useState('activa')
  const [q, setQ] = useState('')
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  const [selling, setSelling] = useState(false)
  const [open, setOpen] = useState(null)
  const [version, setVersion] = useState(0)
  const today = toDateKey(new Date())

  useEffect(() => {
    let cancelled = false
    const t = setTimeout(() => {
      loadGiftCards({ q, status }).then((r) => { if (!cancelled) { setRows(r); setError('') } }).catch((e) => { if (!cancelled) setError(friendlyError(e)) })
    }, q ? 250 : 0)
    return () => { cancelled = true; clearTimeout(t) }
  }, [q, status, version])

  const kpis = useMemo(() => {
    const list = (rows || []).filter((c) => giftCardState(c, today) === 'activa')
    const soon = new Date(); soon.setDate(soon.getDate() + 30)
    return {
      count: list.length,
      balance: list.reduce((t, c) => t + Number(c.balance), 0),
      expiring: list.filter((c) => c.expires_at && c.expires_at <= toDateKey(soon)).length,
    }
  }, [rows, today])

  return (
    <div>
      <PageHeader
        icon={Gift}
        title="Tarjetas regalo"
        subtitle="Cada tarjeta tiene un código y un saldo que se puede gastar en una o varias visitas."
        actions={<button className="btn-primary" onClick={() => setSelling(true)}><Plus size={16} />Vender tarjeta regalo</button>}
      />
      {status === 'activa' && !q && rows && (
        <div className="mb-6 grid gap-3 sm:grid-cols-3">
          <Kpi label="Tarjetas activas" value={kpis.count} icon={Gift} />
          <Kpi label="Saldo por gastar" value={fmtMoney(kpis.balance)} icon={Wallet} tone="green" hint="Dinero ya cobrado que las clientas aún pueden usar" />
          <Kpi label="Caducan en 30 días" value={kpis.expiring} icon={Hourglass} tone="amber" hint="Buen momento para avisarlas" />
        </div>
      )}
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Tabs tabs={FILTERS} value={status} onChange={setStatus} className="mb-0" />
        <div className="relative min-w-60 flex-1 sm:max-w-sm">
          <Search size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
          <input className="input pl-9" placeholder="Buscar por código o por nombre" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>
      <ErrorBox error={error} />
      {!rows ? <Spinner /> : rows.length === 0 ? (
        <Empty icon={Gift} title={q ? 'No hay tarjetas con esa búsqueda' : 'No hay tarjetas aquí'} action={!q && <button className="btn-primary" onClick={() => setSelling(true)}>Vender tarjeta regalo</button>}>
          Al venderla se genera un código único. Se paga con él desde cualquier ticket, eligiendo «Tarjeta regalo».
        </Empty>
      ) : (
        <div className="card overflow-x-auto">
          <table className="rtable w-full text-sm">
            <thead className="bg-subtle text-left text-xs text-muted">
              <tr><th className="px-4 py-3">Código</th><th className="px-4 py-3">Para</th><th className="px-4 py-3">La compró</th><th className="px-4 py-3">Saldo</th><th className="px-4 py-3">Válida hasta</th><th className="px-4 py-3">Estado</th></tr>
            </thead>
            <tbody>
              {rows.map((c) => {
                const st = giftCardState(c, today)
                const pct = Math.round((Number(c.balance) / Number(c.initial_amount)) * 100)
                return (
                  <tr key={c.id} className="cursor-pointer border-t border-line hover:bg-subtle/50" onClick={() => setOpen(c)}>
                    <td className="px-4 py-3 font-mono tracking-wide">{c.code}</td>
                    <td className="px-4 py-3">{c.beneficiary_name || '—'}</td>
                    <td className="px-4 py-3">{c.buyer?.full_name || '—'}</td>
                    <td className="px-4 py-3">
                      <span className="tabular font-semibold">{fmtMoney(c.balance)}</span><span className="tabular text-muted"> de {fmtMoney(c.initial_amount)}</span>
                      <span className="mt-1 block h-1.5 w-28 overflow-hidden rounded-full bg-subtle"><span className="block h-full rounded-full bg-sand" style={{ width: `${pct}%` }} /></span>
                    </td>
                    <td className="px-4 py-3">{c.expires_at ? fmtDate(c.expires_at) : 'Sin caducidad'}</td>
                    <td className="px-4 py-3"><span className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${GIFT_STATES[st].cls}`}>{GIFT_STATES[st].label}</span></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {selling && <TicketModal startWith="tarjeta_regalo" onClose={() => { setSelling(false); setVersion((v) => v + 1) }} onSaved={() => setVersion((v) => v + 1)} />}
      {open && <GiftCardModal card={open} onClose={() => setOpen(null)} onChanged={(c) => { setOpen(c); setVersion((v) => v + 1) }} />}
    </div>
  )
}

const MOVE_LABEL = { alta: 'Venta de la tarjeta', gasto: 'Gastado', devolucion: 'Devuelto a la tarjeta', anulacion: 'Tarjeta anulada', ajuste: 'Ajuste' }

function GiftCardModal({ card, onClose, onChanged }) {
  const { isAdmin } = useAuth()
  const [moves, setMoves] = useState(null)
  const [edit, setEdit] = useState(false)
  const [form, setForm] = useState({ beneficiary_name: card.beneficiary_name || '', beneficiary_phone: card.beneficiary_phone || '', expires_at: card.expires_at || '', notes: card.notes || '' })
  const [error, setError] = useState('')
  const st = giftCardState(card, toDateKey(new Date()))

  useEffect(() => {
    let cancelled = false
    loadGiftCardMoves(card.id).then((r) => { if (!cancelled) setMoves(r) }).catch(() => { if (!cancelled) setMoves([]) })
    return () => { cancelled = true }
  }, [card.id])

  async function save() {
    setError('')
    try {
      onChanged(await updateGiftCard(card.id, {
        beneficiary_name: form.beneficiary_name.trim() || null, beneficiary_phone: form.beneficiary_phone.trim() || null,
        expires_at: form.expires_at || null, notes: form.notes.trim() || null,
      }))
      setEdit(false)
    } catch (e) { setError(friendlyError(e)) }
  }

  return (
    <Modal wide title={`Tarjeta regalo ${card.code}`} subtitle={`${GIFT_STATES[st].label} · saldo ${fmtMoney(card.balance)} de ${fmtMoney(card.initial_amount)}`} onClose={onClose}
      footer={isAdmin && (edit
        ? <><button className="btn-ghost" onClick={() => setEdit(false)}>Cancelar</button><button className="btn-primary" onClick={save}>Guardar</button></>
        : <button className="btn-ghost" onClick={() => setEdit(true)}>Cambiar datos o caducidad</button>)}
    >
      <div className="grid gap-6 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <div>
          <GiftCardBlock card={card} />
          {card.buyer && <p className="mt-4 text-center text-sm text-muted">La compró <Link className="font-medium text-accent hover:underline" to={`/clientas/${card.buyer.id}`}>{card.buyer.full_name}</Link> el {fmtDate(card.issued_at)}</p>}
        </div>
        <div>
          {edit ? (
            <div className="grid gap-3">
              <Field label="Para quién"><input className="input" value={form.beneficiary_name} onChange={(e) => setForm({ ...form, beneficiary_name: e.target.value })} /></Field>
              <Field label="Su teléfono"><input className="input" value={form.beneficiary_phone} onChange={(e) => setForm({ ...form, beneficiary_phone: e.target.value })} /></Field>
              <Field label="Válida hasta"><input type="date" className="input" value={form.expires_at} onChange={(e) => setForm({ ...form, expires_at: e.target.value })} /></Field>
              <Field label="Nota interna"><textarea className="input min-h-16" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></Field>
              <ErrorBox error={error} />
            </div>
          ) : (
            <>
              <h3 className="mb-2 text-sm font-semibold">Movimientos</h3>
              {!moves ? <Spinner /> : (
                <ul className="divide-y divide-line rounded-xl border border-line">
                  {moves.map((m) => (
                    <li key={m.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                      <span>{MOVE_LABEL[m.kind]}{m.ticket?.number ? <span className="text-muted"> · ticket {ticketNumber(m.ticket.number)}</span> : null}<span className="block text-xs text-muted">{fmtDateTime(m.created_at)}</span></span>
                      <span className={`tabular font-semibold ${Number(m.amount) < 0 ? 'text-ink' : 'text-emerald-700'}`}>{Number(m.amount) > 0 ? '+' : ''}{fmtMoney(m.amount)}</span>
                    </li>
                  ))}
                </ul>
              )}
              {card.notes && <p className="mt-3 rounded-lg bg-subtle px-3 py-2 text-sm">{card.notes}</p>}
            </>
          )}
        </div>
      </div>
    </Modal>
  )
}
