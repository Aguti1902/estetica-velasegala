import { Boxes, Download, Plus, Search, TriangleAlert } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '../lib/auth'
import { useSettings } from '../lib/settings'
import { addStockMove, loadStockMoves, saveRow } from '../lib/data'
import { friendlyError } from '../lib/errors'
import { fmtDateTime, fmtMoney } from '../lib/format'
import { downloadCsv } from '../lib/csv'
import { Empty, ErrorBox, Field, Modal, PageHeader, Spinner } from '../components/ui'

const REASONS = { compra: 'Compra / entrada', venta: 'Venta', uso: 'Uso en cabina', ajuste: 'Ajuste de inventario', devolucion: 'Devolución' }

export default function InventarioPage() {
  const s = useSettings()
  const { isAdmin } = useAuth()
  const [q, setQ] = useState('')
  const [onlyLow, setOnlyLow] = useState(false)
  const [editing, setEditing] = useState(null)
  const [moving, setMoving] = useState(null)

  const rows = useMemo(() => s.products.filter((p) =>
    (!q || `${p.name} ${p.sku || ''} ${p.category}`.toLowerCase().includes(q.toLowerCase()))
    && (!onlyLow || Number(p.stock) <= Number(p.min_stock))), [s.products, q, onlyLow])
  const low = s.products.filter((p) => p.active && Number(p.stock) <= Number(p.min_stock)).length
  const value = s.products.reduce((t, p) => t + Number(p.stock) * Number(p.cost || 0), 0)

  function exportCsv() {
    downloadCsv('inventario', [
      { label: 'Producto', value: (p) => p.name }, { label: 'Referencia', value: (p) => p.sku || '' },
      { label: 'Categoría', value: (p) => p.category }, { label: 'Stock', value: (p) => Number(p.stock) },
      { label: 'Mínimo', value: (p) => Number(p.min_stock) }, { label: 'Unidad', value: (p) => p.unit },
      { label: 'Coste', value: (p) => (p.cost != null ? Number(p.cost) : '') }, { label: 'PVP', value: (p) => (p.sale_price != null ? Number(p.sale_price) : '') },
    ], s.products)
  }

  return (
    <div>
      <PageHeader
        icon={Boxes}
        title="Inventario"
        subtitle={`${s.products.length} productos · ${low} con stock bajo${isAdmin ? ` · valor en almacén ${fmtMoney(value)}` : ''}`}
        actions={
          <>
            <button className="btn-ghost" onClick={exportCsv}><Download size={15} />Exportar a Excel</button>
            {isAdmin && <button className="btn-primary" onClick={() => setEditing({})}><Plus size={16} />Nuevo producto</button>}
          </>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-4">
        <div className="relative w-full max-w-sm"><Search size={16} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" /><input className="input pl-9" placeholder="Buscar producto…" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <label className="inline-flex items-center gap-2 text-sm text-muted"><input type="checkbox" checked={onlyLow} onChange={(e) => setOnlyLow(e.target.checked)} /> Solo stock bajo</label>
      </div>
      {rows.length === 0 ? <Empty icon={Boxes} title="No hay productos">{isAdmin ? 'Crea los productos de cabina y de venta.' : ''}</Empty> : (
        <div className="card overflow-x-auto">
          <table className="rtable w-full text-sm">
            <thead className="bg-subtle text-left text-xs text-muted">
              <tr><th className="px-4 py-3">Producto</th><th className="px-4 py-3">Categoría</th><th className="px-4 py-3 text-right">Stock</th><th className="px-4 py-3 text-right">PVP</th><th /></tr>
            </thead>
            <tbody>
              {rows.map((p) => {
                const isLow = Number(p.stock) <= Number(p.min_stock)
                return (
                  <tr key={p.id} className={`border-t border-line ${p.active ? '' : 'opacity-50'}`}>
                    <td className="px-4 py-2.5"><b>{p.name}</b>{p.sku && <span className="text-muted"> · {p.sku}</span>}{p.for_sale && <span className="ml-2 rounded-full bg-subtle px-2 py-0.5 text-[11px] font-semibold">Venta</span>}</td>
                    <td className="px-4 py-2.5">{p.category}</td>
                    <td className={`px-4 py-2.5 text-right font-semibold ${isLow ? 'text-red-700' : ''}`}>{Number(p.stock)} {p.unit}{isLow && <span className="mt-0.5 flex items-center justify-end gap-1 text-[11px] font-normal"><TriangleAlert size={11} />mínimo {Number(p.min_stock)}</span>}</td>
                    <td className="px-4 py-2.5 text-right">{fmtMoney(p.sale_price)}</td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      <button className="text-xs font-semibold text-accent hover:underline" onClick={() => setMoving(p)}>Movimientos</button>
                      {isAdmin && <button className="ml-3 text-xs font-semibold text-accent hover:underline" onClick={() => setEditing(p)}>Editar</button>}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {editing && <ProductModal row={editing.id ? editing : null} onClose={() => setEditing(null)} />}
      {moving && <MovesModal product={moving} onClose={() => setMoving(null)} />}
    </div>
  )
}

function ProductModal({ row, onClose }) {
  const s = useSettings()
  const [form, setForm] = useState({
    name: row?.name || '', sku: row?.sku || '', category: row?.category || 'Cabina', unit: row?.unit || 'ud',
    cost: row?.cost ?? '', sale_price: row?.sale_price ?? '', min_stock: row?.min_stock ?? 0, initial: 0, vat_rate: String(row?.vat_rate ?? 21),
    for_sale: row?.for_sale ?? false, active: row?.active ?? true,
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })
  const num = (v) => (v === '' ? null : Number(String(v).replace(',', '.')))

  async function submit(e) {
    e.preventDefault()
    setBusy(true); setError('')
    try {
      const saved = await saveRow('products', {
        ...(row ? { id: row.id } : {}), name: form.name.trim(), sku: form.sku || null, category: form.category || 'General',
        unit: form.unit || 'ud', cost: num(form.cost), sale_price: num(form.sale_price), min_stock: num(form.min_stock) || 0,
        for_sale: form.for_sale, active: form.active, vat_rate: Number(form.vat_rate),
      })
      if (!row && Number(form.initial) > 0) await addStockMove({ product_id: saved.id, qty: Number(form.initial), reason: 'compra', notes: 'Stock inicial' })
      await s.reload(); onClose()
    } catch (err) { setError(friendlyError(err)) }
    setBusy(false)
  }

  return (
    <Modal title={row ? 'Editar producto' : 'Nuevo producto'} onClose={onClose} footer={<><button className="btn-ghost" onClick={onClose}>Cancelar</button><button form="prod-form" className="btn-primary" disabled={busy}>Guardar</button></>}>
      <form id="prod-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field label="Nombre" className="sm:col-span-2"><input className="input" required value={form.name} onChange={set('name')} autoFocus /></Field>
        <Field label="Referencia"><input className="input" value={form.sku} onChange={set('sku')} /></Field>
        <Field label="Categoría"><input className="input" value={form.category} onChange={set('category')} placeholder="Cabina, Venta, Desechables…" /></Field>
        <Field label="Coste (€)"><input className="input" inputMode="decimal" value={form.cost} onChange={set('cost')} /></Field>
        <Field label="Precio de venta (€)"><input className="input" inputMode="decimal" value={form.sale_price} onChange={set('sale_price')} /></Field>
        <Field label="IVA"><select className="input" value={form.vat_rate} onChange={set('vat_rate')}>
            <option value="21">21 % (general)</option>
            <option value="10">10 %</option>
            <option value="4">4 %</option>
            <option value="0">Exento (0 %)</option>
          </select></Field>
        <Field label="Stock mínimo" hint="Avisa cuando baje de aquí."><input className="input" inputMode="decimal" value={form.min_stock} onChange={set('min_stock')} /></Field>
        <Field label="Unidad"><input className="input" value={form.unit} onChange={set('unit')} placeholder="ud, ml, caja…" /></Field>
        {!row && <Field label="Stock inicial"><input className="input" inputMode="decimal" value={form.initial} onChange={set('initial')} /></Field>}
        <div className="space-y-2 text-sm sm:col-span-2">
          <label className="flex items-center gap-2"><input type="checkbox" checked={form.for_sale} onChange={set('for_sale')} /> Se vende a clientas</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={form.active} onChange={set('active')} /> Activo</label>
        </div>
      </form>
      <div className="mt-4"><ErrorBox error={error} /></div>
    </Modal>
  )
}

function MovesModal({ product, onClose }) {
  const s = useSettings()
  const [moves, setMoves] = useState(null)
  const [form, setForm] = useState({ reason: 'compra', qty: '', notes: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let cancelled = false
    loadStockMoves(product.id).then((m) => { if (!cancelled) setMoves(m) }).catch((e) => { if (!cancelled) setError(friendlyError(e)) })
    return () => { cancelled = true }
  }, [product.id, version])

  async function submit(e) {
    e.preventDefault()
    const n = Number(String(form.qty).replace(',', '.'))
    if (!n) return setError('Escribe la cantidad.')
    const qty = ['compra', 'devolucion'].includes(form.reason) ? Math.abs(n) : ['venta', 'uso'].includes(form.reason) ? -Math.abs(n) : n
    setBusy(true); setError('')
    try { await addStockMove({ product_id: product.id, qty, reason: form.reason, notes: form.notes || null }); setForm({ ...form, qty: '', notes: '' }); setVersion((v) => v + 1); await s.reload() } catch (err) { setError(friendlyError(err)) }
    setBusy(false)
  }

  const current = s.productsById[product.id] || product
  return (
    <Modal title={`${product.name} · stock ${Number(current.stock)} ${product.unit}`} onClose={onClose} wide>
      <form onSubmit={submit} className="mb-5 grid gap-3 rounded-xl bg-subtle p-4 sm:grid-cols-[1fr_120px_1fr_auto] sm:items-end">
        <Field label="Movimiento">
          <select className="input" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })}>
            {Object.entries(REASONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>
        <Field label={form.reason === 'ajuste' ? 'Cantidad (+/−)' : 'Cantidad'}><input className="input" inputMode="decimal" value={form.qty} onChange={(e) => setForm({ ...form, qty: e.target.value })} /></Field>
        <Field label="Nota"><input className="input" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Proveedor, nº de albarán…" /></Field>
        <button className="btn-primary" disabled={busy}>Añadir</button>
      </form>
      <ErrorBox error={error} />
      {!moves ? <Spinner /> : moves.length === 0 ? <p className="text-sm text-muted">Sin movimientos.</p> : (
        <ul className="divide-y divide-line text-sm">
          {moves.map((m) => (
            <li key={m.id} className="flex justify-between gap-3 py-2">
              <span>{REASONS[m.reason]}{m.notes ? ` · ${m.notes}` : ''}<span className="block text-xs text-muted">{fmtDateTime(m.created_at)}{m.staff?.full_name ? ` · ${m.staff.full_name}` : ''}</span></span>
              <b className={m.qty < 0 ? 'text-red-700' : 'text-emerald-700'}>{m.qty > 0 ? '+' : ''}{Number(m.qty)}</b>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  )
}
