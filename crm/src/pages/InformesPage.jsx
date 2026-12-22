import { BarChart3, CalendarCheck2, CalendarX2, Clock3, Euro, FileSpreadsheet, Gauge, Receipt, TrendingUp, UserPlus, UserX } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { useSettings } from '../lib/settings'
import { loadFutureClientIds, loadInactiveClients, loadPayments, loadStats, searchClients } from '../lib/data'
import { friendlyError } from '../lib/errors'
import { METHODS, SOURCES, fmtDate, fmtDateTime, fmtMoney, toDateKey } from '../lib/format'
import { downloadCsv } from '../lib/csv'
import { occupancy, openMinutes, pct, presetRange } from '../lib/stats'
import { ErrorBox, Kpi, PageHeader, Spinner } from '../components/ui'

const PRESETS = { mes: 'Este mes', mes_pasado: 'Mes pasado', '30': 'Últimos 30 días', '90': 'Últimos 90 días', trimestre: 'Este trimestre', anio: 'Este año' }

export default function InformesPage() {
  const s = useSettings()
  const { isAdmin } = useAuth()
  const [preset, setPreset] = useState('mes')
  const [[from, to], setRange] = useState(() => presetRange('mes'))
  const [stats, setStats] = useState(null)
  const [error, setError] = useState('')
  const [exporting, setExporting] = useState('')

  useEffect(() => {
    if (!s.center || !isAdmin) return
    let cancelled = false
    loadStats({ from, to, centerId: s.center.id }).then((r) => { if (!cancelled) { setStats(r); setError('') } }).catch((e) => { if (!cancelled) setError(friendlyError(e)) })
    return () => { cancelled = true }
  }, [from, to, s.center, isAdmin])

  const derived = useMemo(() => {
    if (!stats || !s.center) return null
    const open = openMinutes(s.center.opening_hours, from, to)
    const rooms = s.centerRooms.length
    return {
      occupancy: occupancy(Number(stats.booked_minutes), open, rooms),
      noShowRate: pct(stats.no_show, stats.appointments),
      cancelRate: pct(stats.cancelled, stats.appointments + stats.cancelled),
      ticket: stats.payments > 0 ? Number(stats.revenue) / stats.payments : 0,
      open,
      roomOcc: s.centerRooms.map((r) => ({ label: r.name, value: occupancy(Number(stats.by_room?.[r.id] || 0), open, 1) })),
    }
  }, [stats, s.center, s.centerRooms, from, to])

  if (!isAdmin) return <Navigate to="/inicio" replace />

  async function exportReport(kind) {
    setExporting(kind); setError('')
    try {
      const tag = `${toDateKey(from)}_${toDateKey(new Date(to.getTime() - 1))}`
      if (kind === 'clientas') {
        const rows = await searchClients('', { limit: 10000 })
        downloadCsv('clientas', [
          { label: 'Nombre', value: (c) => c.full_name }, { label: 'Teléfono', value: (c) => c.phone || '' }, { label: 'Email', value: (c) => c.email || '' },
          { label: 'Categoría', value: (c) => s.categoriesById[c.category_id]?.name || '' }, { label: 'Origen', value: (c) => SOURCES[c.source] },
          { label: 'Alta', value: (c) => fmtDate(c.created_at) }, { label: 'Última visita', value: (c) => (c.last_visit_at ? fmtDate(c.last_visit_at) : '') },
          { label: 'Acepta promociones', value: (c) => (c.marketing_opt_in ? 'Sí' : 'No') },
        ], rows)
      } else if (kind === 'inactivas') {
        const [rows, future] = await Promise.all([loadInactiveClients(s.crmSettings.inactive_days), loadFutureClientIds()])
        downloadCsv('clientas-inactivas', [
          { label: 'Nombre', value: (c) => c.full_name }, { label: 'Teléfono', value: (c) => c.phone || '' },
          { label: 'Última visita', value: (c) => fmtDate(c.last_visit_at) }, { label: 'Tiene cita futura', value: (c) => (future.has(c.id) ? 'Sí' : 'No') },
          { label: 'Acepta promociones', value: (c) => (c.marketing_opt_in ? 'Sí' : 'No') },
        ], rows)
      } else if (kind === 'tratamientos') {
        downloadCsv(`tratamientos-${tag}`, [
          { label: 'Tratamiento', value: (r) => r.name }, { label: 'Citas', value: (r) => r.n }, { label: 'Facturado (realizadas)', value: (r) => Number(r.revenue) },
        ], stats.by_service)
      } else if (kind === 'profesionales') {
        downloadCsv(`profesionales-${tag}`, [
          { label: 'Profesional', value: (r) => r.name }, { label: 'Citas', value: (r) => r.n }, { label: 'No vino', value: (r) => r.no_show }, { label: 'Facturado (realizadas)', value: (r) => Number(r.revenue) },
        ], stats.by_staff)
      } else if (kind === 'cobros') {
        const rows = await loadPayments({ centerId: s.center.id, from, to })
        downloadCsv(`cobros-${tag}`, [
          { label: 'Fecha', value: (r) => fmtDateTime(r.paid_at) }, { label: 'Clienta', value: (r) => r.client?.full_name || '' },
          { label: 'Concepto', value: (r) => r.concept }, { label: 'Forma de pago', value: (r) => METHODS[r.method] },
          { label: 'Importe', value: (r) => Number(r.amount) }, { label: 'Cobrado por', value: (r) => r.staff?.full_name || '' },
        ], rows)
      }
    } catch (e) { setError(friendlyError(e)) }
    setExporting('')
  }

  return (
    <div>
      <PageHeader
        icon={BarChart3}
        title="Informes"
        subtitle={`${s.center?.name || ''} · ${fmtDate(from)} – ${fmtDate(new Date(to.getTime() - 1))}`}
        actions={
          <>
            <select className="input w-auto" value={preset} onChange={(e) => { setPreset(e.target.value); setRange(presetRange(e.target.value)) }}>
              {Object.entries(PRESETS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              <option value="custom">Personalizado</option>
            </select>
            {preset === 'custom' && (
              <>
                <input type="date" className="input w-auto" value={toDateKey(from)} onChange={(e) => e.target.value && setRange([new Date(`${e.target.value}T00:00`), to])} />
                <input type="date" className="input w-auto" value={toDateKey(new Date(to.getTime() - 1))} onChange={(e) => e.target.value && setRange([from, new Date(new Date(`${e.target.value}T00:00`).getTime() + 86400e3)])} />
              </>
            )}
          </>
        }
      />
      <ErrorBox error={error} />
      {!stats || !derived ? <Spinner /> : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi label="Ingresos cobrados" value={fmtMoney(stats.revenue)} hint={`Ticket medio ${fmtMoney(derived.ticket)}`} icon={Euro} tone="green" />
            <Kpi label="Citas" value={stats.appointments} hint={`${stats.completed} realizadas`} icon={CalendarCheck2} />
            <Kpi label="Ocupación de cabinas" value={`${derived.occupancy} %`} hint={`${Math.round(stats.booked_minutes / 60)} h reservadas`} icon={Gauge} tone="sky" />
            <Kpi label="Clientas nuevas" value={stats.new_clients} icon={UserPlus} tone="rose" />
            <Kpi label="No vinieron" value={`${derived.noShowRate} %`} hint={`${stats.no_show} citas`} warn={derived.noShowRate > 10} icon={UserX} tone="amber" />
            <Kpi label="Canceladas" value={`${derived.cancelRate} %`} hint={`${stats.cancelled} citas`} icon={CalendarX2} tone="slate" />
            <Kpi label="Cobros" value={stats.payments} icon={Receipt} tone="slate" />
            <Kpi label="Horas de apertura" value={`${Math.round(derived.open / 60)} h`} hint={`${s.centerRooms.length} cabinas`} icon={Clock3} tone="slate" />
          </div>

          <section className="card p-5">
            <h2 className="mb-4 flex items-center gap-2 font-semibold"><TrendingUp size={16} className="text-muted" />Ingresos por día</h2>
            <DayBars data={stats.by_day} />
          </section>

          <div className="grid gap-6 lg:grid-cols-2">
            <section className="card p-5">
              <h2 className="mb-4 font-semibold">De dónde vienen las citas</h2>
              <HBars rows={Object.entries(stats.by_source).map(([k, v]) => ({ label: SOURCES[k] || k, value: v }))} format={(v) => `${v} citas`} />
            </section>
            <section className="card p-5">
              <h2 className="mb-4 font-semibold">Formas de pago</h2>
              <HBars rows={Object.entries(stats.by_method).map(([k, v]) => ({ label: METHODS[k] || k, value: Number(v) }))} format={fmtMoney} />
            </section>
            <section className="card p-5">
              <div className="mb-4 flex items-center justify-between"><h2 className="font-semibold">Tratamientos</h2><button className="text-xs font-semibold text-accent hover:underline" onClick={() => exportReport('tratamientos')}>Exportar</button></div>
              <Table rows={stats.by_service} cols={[['Tratamiento', (r) => r.name], ['Citas', (r) => r.n, true], ['Facturado', (r) => fmtMoney(r.revenue), true]]} />
            </section>
            <section className="card p-5">
              <div className="mb-4 flex items-center justify-between"><h2 className="font-semibold">Profesionales</h2><button className="text-xs font-semibold text-accent hover:underline" onClick={() => exportReport('profesionales')}>Exportar</button></div>
              <Table rows={stats.by_staff} cols={[['Profesional', (r) => r.name], ['Citas', (r) => r.n, true], ['No vino', (r) => r.no_show, true], ['Facturado', (r) => fmtMoney(r.revenue), true]]} />
            </section>
            <section className="card p-5">
              <h2 className="mb-4 font-semibold">Ocupación por cabina</h2>
              <HBars rows={derived.roomOcc} format={(v) => `${v} %`} max={100} />
            </section>
            <section className="card p-5">
              <h2 className="mb-3 font-semibold">Exportar a Excel</h2>
              <div className="flex flex-wrap gap-2">
                {[['clientas', 'Clientas'], ['inactivas', 'Inactivas'], ['cobros', 'Cobros del periodo'], ['tratamientos', 'Tratamientos'], ['profesionales', 'Profesionales']].map(([k, label]) => (
                  <button key={k} className="btn-ghost" disabled={Boolean(exporting)} onClick={() => exportReport(k)}><FileSpreadsheet size={15} />{exporting === k ? 'Preparando…' : label}</button>
                ))}
              </div>
              <p className="mt-3 text-xs text-muted">Las comisiones se exportan desde la pantalla de Comisiones.</p>
            </section>
          </div>
        </div>
      )}
    </div>
  )
}


function HBars({ rows, format, max }) {
  if (!rows.length) return <p className="text-sm text-muted">Sin datos.</p>
  const top = max || Math.max(...rows.map((r) => Math.abs(r.value)), 1)
  return (
    <ul className="space-y-2.5">
      {[...rows].sort((a, b) => b.value - a.value).map((r) => (
        <li key={r.label} className="grid grid-cols-[120px_1fr_auto] items-center gap-3 text-sm">
          <span className="truncate">{r.label}</span>
          <span className="h-2 rounded-full bg-subtle"><span className="block h-2 rounded-full bg-gradient-to-r from-sand to-accent" style={{ width: `${Math.max(2, (Math.abs(r.value) / top) * 100)}%` }} /></span>
          <span className="text-right font-semibold">{format(r.value)}</span>
        </li>
      ))}
    </ul>
  )
}

function DayBars({ data }) {
  if (!data.length) return <p className="text-sm text-muted">Sin cobros en este periodo.</p>
  const max = Math.max(...data.map((d) => Number(d.revenue)), 1)
  return (
    <div className="flex h-48 items-end gap-1 overflow-x-auto pb-6">
      {data.map((d) => (
        <div key={d.day} className="group relative flex h-full min-w-4 flex-1 flex-col justify-end" title={`${fmtDate(d.day)}: ${fmtMoney(d.revenue)}`}>
          <div className="rounded-t-[5px] bg-gradient-to-t from-accent to-[#c9a882] opacity-85 transition group-hover:opacity-100" style={{ height: `${Math.max(2, (Number(d.revenue) / max) * 100)}%` }} />
          <span className="absolute -bottom-5 left-1/2 -translate-x-1/2 text-[10px] text-muted">{Number(d.day.slice(8))}</span>
        </div>
      ))}
    </div>
  )
}

function Table({ rows, cols }) {
  if (!rows.length) return <p className="text-sm text-muted">Sin datos.</p>
  return (
    <table className="rtable w-full text-sm">
      <thead className="text-left text-xs text-muted"><tr>{cols.map(([h, , right]) => <th key={h} className={`pb-2 ${right ? 'text-right' : ''}`}>{h}</th>)}</tr></thead>
      <tbody>{rows.map((r, i) => <tr key={i} className="border-t border-line">{cols.map(([h, fn, right]) => <td key={h} className={`py-2 ${right ? 'text-right' : ''}`}>{fn(r)}</td>)}</tr>)}</tbody>
    </table>
  )
}
