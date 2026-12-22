import { Download, FileText, Landmark, Receipt, Search } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import InvoiceModal from '../components/InvoiceModal'
import { Empty, ErrorBox, Kpi, Notice, PageHeader, Spinner } from '../components/ui'
import { useAuth } from '../lib/auth'
import { downloadCsv } from '../lib/csv'
import { friendlyError } from '../lib/errors'
import { fmtDate, fmtMoney } from '../lib/format'
import { INVOICE_KINDS, loadInvoices } from '../lib/invoices'
import { useSettings } from '../lib/settings'

// Periodos en hora local: el mes, el trimestre (el de los impuestos) o el año
function period(key) {
  const now = new Date()
  const y = now.getFullYear(), m = now.getMonth(), q = Math.floor(m / 3)
  const R = {
    mes: [new Date(y, m, 1), new Date(y, m + 1, 1), 'Este mes'],
    mes_pasado: [new Date(y, m - 1, 1), new Date(y, m, 1), 'El mes pasado'],
    trimestre: [new Date(y, q * 3, 1), new Date(y, q * 3 + 3, 1), `${q + 1}.º trimestre de ${y}`],
    trimestre_pasado: [new Date(y, q * 3 - 3, 1), new Date(y, q * 3, 1), `${q === 0 ? 4 : q}.º trimestre de ${q === 0 ? y - 1 : y}`],
    ano: [new Date(y, 0, 1), new Date(y + 1, 0, 1), `Año ${y}`],
  }
  return R[key]
}
const PERIODS = [['mes', 'Este mes'], ['mes_pasado', 'Mes pasado'], ['trimestre', 'Este trimestre'], ['trimestre_pasado', 'Trimestre pasado'], ['ano', 'Este año']]
const RATES = [21, 10, 4, 0]

export default function FacturasPage() {
  const s = useSettings()
  const { isAdmin } = useAuth()
  const [per, setPer] = useState('mes')
  const [kind, setKind] = useState('')
  const [text, setText] = useState('')
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  const [open, setOpen] = useState(null)
  const [version, setVersion] = useState(0)
  const [from, to, label] = period(per)

  useEffect(() => {
    let off = false
    loadInvoices({ from, to }).then((r) => { if (!off) { setRows(r); setError('') } }).catch((e) => { if (!off) setError(friendlyError(e)) })
    return () => { off = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [per, version, s.center?.id])

  const shown = useMemo(() => {
    const t = text.trim().toLowerCase()
    return (rows || []).filter((r) => (!kind || r.kind === kind)
      && (!t || r.code.toLowerCase().includes(t) || (r.customer?.name || r.client?.full_name || '').toLowerCase().includes(t) || (r.customer?.nif || '').toLowerCase().includes(t)))
  }, [rows, kind, text])

  // Qué facturas se han sustituido por una completa o se han rectificado
  const replaced = useMemo(() => {
    const m = {}
    for (const r of rows || []) {
      if (r.substitutes_id) m[r.substitutes_id] = `sustituida por ${r.code}`
      if (r.rectifies_id) m[r.rectifies_id] = `rectificada por ${r.code}`
    }
    return m
  }, [rows])

  const sum = useMemo(() => shown.reduce((a, r) => ({ base: a.base + Number(r.base_total), vat: a.vat + Number(r.vat_total), total: a.total + Number(r.total) }), { base: 0, vat: 0, total: 0 }), [shown])

  function exportBook() {
    const byRate = (r, rate, k) => Number(r.vat_breakdown.find((v) => Number(v.rate) === rate)?.[k] || 0)
    downloadCsv(`libro-facturas-${label.replace(/[^\wñº.]+/gi, '-').toLowerCase()}`, [
      { label: 'Fecha', value: (r) => fmtDate(r.issued_at) },
      { label: 'Número', value: (r) => r.code },
      { label: 'Tipo', value: (r) => INVOICE_KINDS[r.kind].label },
      { label: 'Tipo Verifactu', value: (r) => r.verifactu_type },
      { label: 'Cliente', value: (r) => r.customer?.name || r.client?.full_name || '' },
      { label: 'NIF cliente', value: (r) => r.customer?.nif || '' },
      ...RATES.flatMap((rate) => [
        { label: `Base ${rate} %`, value: (r) => byRate(r, rate, 'base') },
        { label: `IVA ${rate} %`, value: (r) => byRate(r, rate, 'vat') },
      ]),
      { label: 'Base total', value: (r) => Number(r.base_total) },
      { label: 'IVA total', value: (r) => Number(r.vat_total) },
      { label: 'Total', value: (r) => Number(r.total) },
      { label: 'Rectifica a', value: (r) => r.rectifies?.code || '' },
      { label: 'Sustituye a', value: (r) => r.substitutes?.code || '' },
      { label: 'Motivo', value: (r) => r.reason || '' },
      { label: 'Huella', value: (r) => r.hash },
    ], [...shown].reverse())
  }

  const noEntity = s.center && !s.center.billing_entity_id
  return (
    <div>
      <PageHeader icon={FileText} title="Facturas" subtitle={`${s.center?.name || ''} · ${label}`}
        actions={rows?.length > 0 && <button className="btn-ghost" onClick={exportBook}><Download size={15} />Libro para la gestoría</button>} />

      {noEntity && (
        <Notice tone="warn" icon={Landmark}>
          Esta clínica aún no tiene datos fiscales, así que no se hacen facturas. {isAdmin ? <Link to="/ajustes?tab=facturacion" className="font-medium underline">Ponlos en Ajustes → Facturación</Link> : 'Pide a administración que los ponga en Ajustes → Facturación.'}
        </Notice>
      )}

      <div className="mb-5 flex flex-wrap items-center gap-2">
        <select className="input h-9 w-auto py-0" value={per} onChange={(e) => setPer(e.target.value)} aria-label="Periodo">
          {PERIODS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <select className="input h-9 w-auto py-0" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Tipo de factura">
          <option value="">Todas</option>
          {Object.entries(INVOICE_KINDS).map(([k, v]) => <option key={k} value={k}>{v.label}s</option>)}
        </select>
        <label className="relative min-w-[200px] flex-1">
          <Search size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
          <input className="input h-9 pl-9" value={text} onChange={(e) => setText(e.target.value)} placeholder="Número, clienta o NIF" />
        </label>
      </div>

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Facturas" value={shown.length} icon={Receipt} />
        <Kpi label="Base imponible" value={fmtMoney(sum.base)} icon={FileText} tone="slate" />
        <Kpi label="IVA" value={fmtMoney(sum.vat)} icon={Landmark} tone="amber" />
        <Kpi label="Total facturado" value={fmtMoney(sum.total)} icon={Receipt} tone="green" />
      </div>

      {error && <ErrorBox error={error} />}
      {!rows && !error ? <Spinner /> : shown.length === 0 ? (
        <Empty icon={FileText} title="No hay facturas en este periodo">Las facturas simplificadas salen solas al hacer cada ticket o vender un bono. Para una factura con NIF, ábrela desde el ticket en la ficha de la clienta.</Empty>
      ) : (
        <div className="card overflow-x-auto">
          <table className="rtable w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs text-muted">
                <th className="px-4 py-3 font-medium">Fecha</th>
                <th className="px-4 py-3 font-medium">Número</th>
                <th className="px-4 py-3 font-medium">Tipo</th>
                <th className="px-4 py-3 font-medium">Clienta</th>
                <th className="px-4 py-3 text-right font-medium">Base</th>
                <th className="px-4 py-3 text-right font-medium">IVA</th>
                <th className="px-4 py-3 text-right font-medium">Total</th>
              </tr>
            </thead>
            <tbody>
              {shown.slice(0, 500).map((r) => (
                <tr key={r.id} onClick={() => setOpen(r)} className="cursor-pointer border-b border-line/70 last:border-0 hover:bg-subtle/60">
                  <td className="px-4 py-2.5 whitespace-nowrap">{fmtDate(r.issued_at)}</td>
                  <td className="px-4 py-2.5 font-medium whitespace-nowrap tabular">{r.code}</td>
                  <td className="px-4 py-2.5"><span className={`rounded-full border px-2 py-0.5 text-xs font-medium ${INVOICE_KINDS[r.kind].tone}`}>{INVOICE_KINDS[r.kind].label}</span>
                    {replaced[r.id] && <span className="mt-1 block text-xs text-muted">{replaced[r.id]}</span>}</td>
                  <td className="px-4 py-2.5">{r.customer?.name || r.client?.full_name || <span className="text-muted">Sin nombre</span>}{r.customer?.nif && <span className="block text-xs text-muted">{r.customer.nif}</span>}</td>
                  <td className="px-4 py-2.5 text-right tabular">{fmtMoney(r.base_total)}</td>
                  <td className="px-4 py-2.5 text-right tabular">{fmtMoney(r.vat_total)}</td>
                  <td className={`px-4 py-2.5 text-right font-medium tabular ${Number(r.total) < 0 ? 'text-red-600' : ''}`}>{fmtMoney(r.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {shown.length > 500 && <p className="border-t border-line px-4 py-3 text-xs text-muted">Se ven las 500 últimas. El libro para la gestoría lleva todas ({shown.length}).</p>}
        </div>
      )}
      {open && <InvoiceModal invoiceId={open.id} onClose={() => setOpen(null)} onChanged={() => setVersion((v) => v + 1)} />}
      <p className="mt-6 text-xs text-muted">Cada factura queda numerada sin huecos y encadenada con la anterior (huella SHA-256), como pide Verifactu. El envío automático a Hacienda se activará antes de que sea obligatorio.</p>
    </div>
  )
}
