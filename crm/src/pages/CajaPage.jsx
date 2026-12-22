import { Banknote, ChevronLeft, ChevronRight, CreditCard, Download, Euro, Gift, Landmark, LockKeyhole, Plus, Receipt, Smartphone, Wallet, CircleDollarSign } from 'lucide-react'
const METHOD_ICONS = { tarjeta: CreditCard, efectivo: Banknote, bizum: Smartphone, transferencia: Landmark, tarjeta_regalo: Gift, otro: CircleDollarSign }
import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '../lib/auth'
import { useSettings } from '../lib/settings'
import { closeCash, deleteRow, loadClosing, loadPayments } from '../lib/data'
import { friendlyError } from '../lib/errors'
import { METHODS, addMinutes, fmtDateTime, fmtMoney, fmtTime, startOfDay, toDateKey } from '../lib/format'
import { downloadCsv } from '../lib/csv'
import PaymentModal from '../components/PaymentModal'
import TicketModal from '../components/TicketModal'
import { Empty, ErrorBox, Field, Kpi, Modal, Notice, PageHeader, Spinner } from '../components/ui'

export default function CajaPage() {
  const s = useSettings()
  const { isAdmin } = useAuth()
  const [day, setDay] = useState(() => startOfDay(new Date()))
  const [rows, setRows] = useState(null)
  const [closing, setClosing] = useState(null)
  const [error, setError] = useState('')
  const [charging, setCharging] = useState(false)
  const [ticketOpen, setTicketOpen] = useState(false)
  const [closingOpen, setClosingOpen] = useState(false)
  const [version, setVersion] = useState(0)
  const reload = () => setVersion((v) => v + 1)

  useEffect(() => {
    if (!s.center) return
    let cancelled = false
    Promise.all([
      loadPayments({ centerId: s.center.id, from: day, to: addMinutes(day, 24 * 60) }),
      loadClosing(s.center.id, toDateKey(day)),
    ]).then(([p, c]) => { if (!cancelled) { setRows(p); setClosing(c); setError('') } })
      .catch((e) => { if (!cancelled) setError(friendlyError(e)) })
    return () => { cancelled = true }
  }, [s.center, day, version])

  const totals = useMemo(() => {
    const t = { total: 0 }
    for (const r of rows || []) {
      if (r.method !== 'tarjeta_regalo') t.total += Number(r.amount)
      t[r.method] = (t[r.method] || 0) + Number(r.amount)
    }
    return t
  }, [rows])

  async function remove(r) {
    if (!confirm(`¿Borrar el cobro «${r.concept}» de ${fmtMoney(r.amount)}?`)) return
    try { await deleteRow('payments', r.id); reload() } catch (e) { setError(friendlyError(e)) }
  }

  function exportCsv() {
    downloadCsv(`caja-${toDateKey(day)}`, [
      { label: 'Hora', value: (r) => fmtTime(r.paid_at) },
      { label: 'Clienta', value: (r) => r.client?.full_name || '' },
      { label: 'Concepto', value: (r) => r.concept },
      { label: 'Forma de pago', value: (r) => METHODS[r.method] },
      { label: 'Importe', value: (r) => Number(r.amount) },
      { label: 'Cobrado por', value: (r) => r.staff?.full_name || '' },
    ], rows)
  }

  const isToday = toDateKey(day) === toDateKey(new Date())
  return (
    <div>
      <PageHeader
        icon={Wallet}
        title="Caja"
        subtitle={new Intl.DateTimeFormat('es-ES', { dateStyle: 'full' }).format(day)}
        actions={
          <>
            <button className="btn-ghost w-9 px-0" aria-label="Día anterior" onClick={() => setDay((d) => startOfDay(addMinutes(d, -22 * 60)))}><ChevronLeft size={17} /></button>
            <input type="date" className="input h-9 w-auto py-0" value={toDateKey(day)} onChange={(e) => e.target.value && setDay(startOfDay(new Date(`${e.target.value}T12:00`)))} />
            <button className="btn-ghost w-9 px-0" aria-label="Día siguiente" onClick={() => setDay((d) => startOfDay(addMinutes(d, 26 * 60)))}><ChevronRight size={17} /></button>
            {rows?.length > 0 && <button className="btn-ghost" onClick={exportCsv}><Download size={15} />Exportar</button>}
            {!closing && <button className="btn-ghost" onClick={() => setClosingOpen(true)}><LockKeyhole size={15} />Cerrar caja</button>}
            {!closing && isToday && <button className="btn-ghost" onClick={() => setCharging(true)}><Plus size={16} />Cobro suelto</button>}
            {!closing && isToday && <button className="btn-primary" onClick={() => setTicketOpen(true)}><Plus size={16} />Nuevo ticket</button>}
          </>
        }
      />
      <ErrorBox error={error} />
      {closing && (
        <div className="mb-4"><Notice tone="ok" icon={LockKeyhole}>
          Caja cerrada por {closing.closer?.full_name || '—'} el {fmtDateTime(closing.closed_at)}. Efectivo esperado {fmtMoney(closing.expected_cash)}, contado {fmtMoney(closing.counted_cash)}
          {closing.counted_cash != null && Number(closing.counted_cash) !== Number(closing.expected_cash) && <b> · descuadre {fmtMoney(Number(closing.counted_cash) - Number(closing.expected_cash))}</b>}.
          {closing.notes ? ` Nota: ${closing.notes}` : ''}
        </Notice></div>
      )}

      <div className="mb-6 grid grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-6">
        <div className="col-span-2"><Kpi label="Total del día" value={fmtMoney(totals.total)} icon={Euro} tone="green" hint={`${rows?.length || 0} cobros${totals.tarjeta_regalo ? ' · sin contar lo pagado con tarjeta regalo' : ''}`} /></div>
        {Object.entries(METHODS).filter(([k]) => totals[k]).map(([k, v]) => (
          <Kpi key={k} label={v} value={fmtMoney(totals[k])} icon={METHOD_ICONS[k]} tone="slate" />
        ))}
      </div>

      {!rows ? <Spinner /> : rows.length === 0 ? <Empty icon={Receipt} title="Sin cobros este día" /> : (
        <div className="card overflow-x-auto">
          <table className="rtable w-full text-sm">
            <thead className="bg-subtle text-left text-xs text-muted">
              <tr><th className="px-4 py-3">Hora</th><th className="px-4 py-3">Clienta</th><th className="px-4 py-3">Concepto</th><th className="px-4 py-3">Forma</th><th className="px-4 py-3">Cobró</th><th className="px-4 py-3 text-right">Importe</th>{isAdmin && !closing && <th />}</tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-line">
                  <td className="px-4 py-2.5">{fmtTime(r.paid_at)}</td>
                  <td className="px-4 py-2.5">{r.client?.full_name || '—'}</td>
                  <td className="px-4 py-2.5">{r.concept}{r.notes ? <span className="block text-xs text-muted">{r.notes}</span> : null}</td>
                  <td className="px-4 py-2.5">{METHODS[r.method]}</td>
                  <td className="px-4 py-2.5">{r.staff?.full_name || '—'}</td>
                  <td className={`px-4 py-2.5 text-right font-semibold ${r.amount < 0 ? 'text-red-700' : ''}`}>{fmtMoney(r.amount)}</td>
                  {isAdmin && !closing && <td className="px-4 py-2.5 text-right"><button className="text-xs font-semibold text-red-700 hover:underline" onClick={() => remove(r)}>Borrar</button></td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {ticketOpen && <TicketModal onClose={() => setTicketOpen(false)} onSaved={reload} />}
      {charging && <PaymentModal onClose={() => setCharging(false)} onDone={() => { setCharging(false); reload() }} />}
      {closingOpen && <CloseModal day={day} totals={totals} onClose={() => setClosingOpen(false)} onDone={() => { setClosingOpen(false); reload() }} />}
    </div>
  )
}

function CloseModal({ day, totals, onClose, onDone }) {
  const s = useSettings()
  const expected = Number(totals.efectivo || 0)
  const [counted, setCounted] = useState(expected)
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const diff = Number(String(counted).replace(',', '.')) - expected

  async function submit(e) {
    e.preventDefault()
    setBusy(true); setError('')
    try {
      const t = { ...totals }
      await closeCash({ center_id: s.center.id, day: toDateKey(day), totals: t, expected_cash: expected, counted_cash: Number(String(counted).replace(',', '.')), notes: notes || null })
      onDone()
    } catch (err) { setError(friendlyError(err)) }
    setBusy(false)
  }

  return (
    <Modal title="Cerrar caja" onClose={onClose} footer={<><button className="btn-ghost" onClick={onClose}>Cancelar</button><button form="close-form" className="btn-primary" disabled={busy}>Cerrar caja</button></>}>
      <form id="close-form" onSubmit={submit} className="grid gap-4">
        <p className="text-sm">Total cobrado: <b>{fmtMoney(totals.total)}</b>. En efectivo debería haber <b>{fmtMoney(expected)}</b>.</p>
        <Field label="Efectivo contado (€)"><input className="input" inputMode="decimal" value={counted} onChange={(e) => setCounted(e.target.value)} /></Field>
        {Number.isFinite(diff) && diff !== 0 && <p className={`text-sm font-semibold ${diff < 0 ? 'text-red-700' : 'text-amber-700'}`}>Descuadre: {fmtMoney(diff)}</p>}
        <Field label="Nota"><input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
        <p className="text-[13px] text-muted">Después de cerrar, los cobros de este día ya no se pueden cambiar.</p>
        <ErrorBox error={error} />
      </form>
    </Modal>
  )
}
