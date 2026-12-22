import { ChevronLeft, ChevronRight, Download, HandCoins, Percent } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '../lib/auth'
import { useSettings } from '../lib/settings'
import { loadCommissions, loadSettlements, settleCommissions } from '../lib/data'
import { friendlyError } from '../lib/errors'
import { fmtDate, fmtDateTime, fmtMoney, toDateKey } from '../lib/format'
import { downloadCsv } from '../lib/csv'
import { Avatar, Empty, ErrorBox, PageHeader, Spinner } from '../components/ui'

function monthRange(offset = 0) {
  const n = new Date()
  return [new Date(n.getFullYear(), n.getMonth() + offset, 1), new Date(n.getFullYear(), n.getMonth() + offset + 1, 1)]
}

export default function ComisionesPage() {
  const s = useSettings()
  const { isAdmin, staff: me } = useAuth()
  const [[from, to], setRange] = useState(() => monthRange(0))
  const [staffId, setStaffId] = useState(isAdmin ? '' : me.id)
  const [rows, setRows] = useState(null)
  const [settlements, setSettlements] = useState([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let cancelled = false
    Promise.all([loadCommissions({ from, to, staffId: staffId || undefined }), loadSettlements()])
      .then(([c, st]) => { if (!cancelled) { setRows(c); setSettlements(st) } })
      .catch((e) => { if (!cancelled) setError(friendlyError(e)) })
    return () => { cancelled = true }
  }, [from, to, staffId, version])

  const byStaff = useMemo(() => {
    const m = {}
    for (const r of rows || []) {
      const x = (m[r.staff_id] ||= { staffId: r.staff_id, total: 0, pending: 0, paid: 0, count: 0, pendingIds: [] })
      x.total += Number(r.amount); x.count++
      if (r.settlement_id) x.paid += Number(r.amount)
      else { x.pending += Number(r.amount); x.pendingIds.push(r.id) }
    }
    return Object.values(m).sort((a, b) => b.total - a.total)
  }, [rows])

  async function settle(x) {
    const name = s.staffById[x.staffId]?.full_name
    if (!confirm(`¿Liquidar ${fmtMoney(x.pending)} a ${name}? Quedará anotado como pagado.`)) return
    setBusy(true)
    try {
      await settleCommissions({ staffId: x.staffId, entryIds: x.pendingIds, amount: Math.round(x.pending * 100) / 100, from: toDateKey(from), to: toDateKey(new Date(to.getTime() - 86400e3)) })
      setVersion((v) => v + 1)
    } catch (e) { setError(friendlyError(e)) }
    setBusy(false)
  }

  function exportCsv() {
    downloadCsv(`comisiones-${toDateKey(from)}`, [
      { label: 'Fecha', value: (r) => fmtDate(r.earned_at) },
      { label: 'Profesional', value: (r) => s.staffById[r.staff_id]?.full_name || '' },
      { label: 'Clienta', value: (r) => r.appointment?.client?.full_name || '' },
      { label: 'Tratamiento', value: (r) => r.appointment?.service?.name || '' },
      { label: 'Importe cita', value: (r) => Number(r.base_amount) },
      { label: '%', value: (r) => Number(r.pct) },
      { label: 'Comisión', value: (r) => Number(r.amount) },
      { label: 'Estado', value: (r) => (r.settlement_id ? 'Liquidada' : 'Pendiente') },
    ], rows || [])
  }

  const monthLabel = new Intl.DateTimeFormat('es-ES', { month: 'long', year: 'numeric' }).format(from)
  return (
    <div>
      <PageHeader
        icon={Percent}
        title="Comisiones"
        subtitle={`Comisiones de las citas realizadas · ${monthLabel}`}
        actions={
          <>
            <button className="btn-ghost" onClick={() => setRange(([f]) => [new Date(f.getFullYear(), f.getMonth() - 1, 1), new Date(f.getFullYear(), f.getMonth(), 1)])}><ChevronLeft size={16} />Mes anterior</button>
            <button className="btn-ghost" onClick={() => setRange(([f]) => [new Date(f.getFullYear(), f.getMonth() + 1, 1), new Date(f.getFullYear(), f.getMonth() + 2, 1)])}>Mes siguiente<ChevronRight size={16} /></button>
            {isAdmin && (
              <select className="input w-auto" value={staffId} onChange={(e) => setStaffId(e.target.value)}>
                <option value="">Todo el equipo</option>
                {s.activeStaff.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
              </select>
            )}
            {rows?.length > 0 && <button className="btn-ghost" onClick={exportCsv}><Download size={15} />Exportar a Excel</button>}
          </>
        }
      />
      <ErrorBox error={error} />
      <p className="mb-4 text-sm text-muted">El porcentaje se configura en cada tratamiento (Ajustes → Tratamientos) o, si no tiene, en cada persona del equipo.</p>
      {!rows ? <Spinner /> : rows.length === 0 ? <Empty icon={Percent} title="No hay comisiones este mes" /> : (
        <>
          <div className="mb-6 grid gap-3 md:grid-cols-3">
            {byStaff.map((x) => (
              <div key={x.staffId} className="card p-5">
                <div className="flex items-center gap-3"><Avatar name={s.staffById[x.staffId]?.full_name} color={s.staffById[x.staffId]?.color} size={32} /><p className="font-semibold">{s.staffById[x.staffId]?.full_name}</p></div>
                <p className="text-[13px] text-muted">{x.count} {x.count === 1 ? "cita" : "citas"}</p>
                <p className="mt-2 font-display text-2xl font-semibold">{fmtMoney(x.total)}</p>
                <p className="text-sm">Pendiente: <b className={x.pending > 0 ? 'text-amber-700' : ''}>{fmtMoney(x.pending)}</b> · Pagado: {fmtMoney(x.paid)}</p>
                {isAdmin && x.pending > 0 && <button className="btn-primary mt-3" disabled={busy} onClick={() => settle(x)}><HandCoins size={16} />Liquidar pendiente</button>}
              </div>
            ))}
          </div>
          <div className="card overflow-x-auto">
            <table className="rtable w-full text-sm">
              <thead className="bg-subtle text-left text-xs text-muted">
                <tr><th className="px-4 py-3">Fecha</th><th className="px-4 py-3">Profesional</th><th className="px-4 py-3">Clienta · tratamiento</th><th className="px-4 py-3 text-right">Cita</th><th className="px-4 py-3 text-right">%</th><th className="px-4 py-3 text-right">Comisión</th><th className="px-4 py-3">Estado</th></tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="border-t border-line">
                    <td className="px-4 py-2.5">{fmtDate(r.earned_at)}</td>
                    <td className="px-4 py-2.5">{s.staffById[r.staff_id]?.full_name}</td>
                    <td className="px-4 py-2.5">{r.appointment?.client?.full_name} · {r.appointment?.service?.name || '—'}</td>
                    <td className="px-4 py-2.5 text-right">{fmtMoney(r.base_amount)}</td>
                    <td className="px-4 py-2.5 text-right">{Number(r.pct)} %</td>
                    <td className="px-4 py-2.5 text-right font-semibold">{fmtMoney(r.amount)}</td>
                    <td className="px-4 py-2.5">{r.settlement_id ? <span className="text-emerald-700">Liquidada</span> : <span className="text-amber-700">Pendiente</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {settlements.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-3 font-display text-xl font-semibold">Liquidaciones hechas</h2>
          <div className="card divide-y divide-line">
            {settlements.map((x) => (
              <div key={x.id} className="flex flex-wrap justify-between gap-2 px-5 py-3 text-sm">
                <span><b>{s.staffById[x.staff_id]?.full_name}</b> · {x.period_from ? `${fmtDate(x.period_from)} – ${fmtDate(x.period_to)}` : ''}</span>
                <span>{fmtMoney(x.amount)} · pagado {fmtDateTime(x.paid_at)}</span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
