import { ArrowUpRight, Lightbulb, Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { fmtMoney, fmtTime, toDateKey } from '../lib/format'
import { useSettings } from '../lib/settings'
import { supabase } from '../lib/supabase'

const ICON_TONE = { renovar_bono: 'bg-emerald-500', pasar_a_bono: 'bg-emerald-500', producto_casa: 'bg-[#6f8f86]', reponer: 'bg-[#6f8f86]', medicina: 'bg-accent', combina: 'bg-sand' }

/** Lo que se le puede ofrecer a una clienta en este ticket. onAdd recibe la línea para el ticket. */
export function TicketSuggestions({ clientId, serviceIds, onAdd }) {
  const s = useSettings()
  const [items, setItems] = useState([])
  const [done, setDone] = useState([])
  const key = (serviceIds || []).filter(Boolean).sort().join(',')
  useEffect(() => {
    let off = false
    if (!clientId) return undefined
    supabase.rpc('client_suggestions', { p_client: clientId, p_services: key ? key.split(',') : [] })
      .then((r) => { if (!off) setItems(Array.isArray(r.data) ? r.data : []) })
    return () => { off = true }
  }, [clientId, key])

  const lineFor = (a) => {
    if (a?.type === 'service') { const x = s.servicesById[a.id]; return x && { kind: x.area || 'estetica', service_id: x.id, name: x.name, category: x.category, unit_price: x.price ?? 0 } }
    if (a?.type === 'product') { const p = (s.products || []).find((y) => y.id === a.id); return p && { kind: 'producto', product_id: p.id, name: p.name, category: p.category, unit_price: p.sale_price ?? 0 } }
    return null
  }
  const shown = items.filter((i) => !done.includes(i.title)).slice(0, 3)
  if (!clientId || !shown.length) return null
  return (
    <div className="rounded-xl border border-dashed border-sand bg-[#fbf7f1] p-3">
      <p className="mb-2 flex items-center gap-1.5 text-[13px] font-semibold text-accent"><Lightbulb size={14} />Para ofrecerle hoy</p>
      <ul className="space-y-2">
        {shown.map((i) => {
          const line = lineFor(i.action)
          return (
            <li key={i.kind + i.title} className="flex items-center gap-3 rounded-lg bg-white px-3 py-2 text-sm">
              <span className={`h-2 w-2 shrink-0 rounded-full ${ICON_TONE[i.kind] || 'bg-subtle'}`} />
              <span className="min-w-0 flex-1"><b className="block truncate">{i.title}</b><span className="text-xs text-muted">{i.detail}</span></span>
              {line ? <button type="button" className="btn-ghost h-8 shrink-0" onClick={() => { onAdd(line); setDone((d) => [...d, i.title]) }}><Plus size={14} />{i.action.price ? fmtMoney(i.action.price) : 'Añadir'}</button>
                : <span className="shrink-0 text-xs text-muted">En su ficha → Bonos</span>}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/** Inicio: la mejor oportunidad con cada clienta que viene hoy */
export function DayOpportunities() {
  const s = useSettings()
  const [rows, setRows] = useState(null)
  useEffect(() => {
    let off = false
    if (!s.center) return undefined
    supabase.rpc('day_opportunities', { p_center: s.center.id, p_day: toDateKey(new Date()) })
      .then((r) => { if (!off) setRows(Array.isArray(r.data) ? r.data.filter((x) => new Date(x.starts_at) > Date.now() - 3600e3) : []) })
      .catch(() => !off && setRows([]))
    return () => { off = true }
  }, [s.center])
  if (!rows || !rows.length) return null
  return (
    <section className="card overflow-hidden">
      <div className="flex items-center justify-between border-b border-line px-5 py-4">
        <h2 className="flex items-center gap-2 text-[15px] font-semibold"><Lightbulb size={16} className="text-accent" />Oportunidades de hoy</h2>
        <span className="text-[13px] text-muted">{rows.length} clientas</span>
      </div>
      <ul className="divide-y divide-line">
        {rows.slice(0, 6).map((o) => (
          <li key={o.appointment_id} className="flex items-start gap-4 px-5 py-3">
            <span className="tabular w-12 shrink-0 pt-0.5 text-sm text-muted">{fmtTime(o.starts_at)}</span>
            <span className="min-w-0 flex-1 text-sm">
              <Link to={`/clientas/${o.client_id}`} className="font-medium hover:underline">{o.client_name}</Link><span className="text-muted"> · {o.service}</span>
              <span className="block text-[13px] text-accent">{o.suggestion.title}: <span className="text-muted">{o.suggestion.detail}</span></span>
            </span>
            <Link to={`/clientas/${o.client_id}`} className="text-muted hover:text-accent" aria-label="Abrir ficha"><ArrowUpRight size={16} /></Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
