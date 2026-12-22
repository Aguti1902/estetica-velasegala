import { Landmark } from 'lucide-react'
import { useEffect, useState } from 'react'
import { ErrorBox, Field, Notice } from './ui'
import { friendlyError } from '../lib/errors'
import { cleanTaxId, loadBillingEntities, loadSeries, saveBillingEntity, setCenterEntity, startSeries, validTaxId } from '../lib/invoices'
import { useSettings } from '../lib/settings'

const EMPTY = { legal_name: '', nif: '', address: '', postal_code: '', city: '', province: 'Barcelona', auto_invoice: true, simplified_limit: 3000, invoice_note: '' }
const SERIES = [['T', 'Simplificadas'], ['F', 'Completas'], ['R', 'Rectificativas']]

/** Ajustes → Facturación: a nombre de qué empresa factura esta clínica y cómo */
export default function BillingSettings() {
  const s = useSettings()
  const center = s.center
  const [entities, setEntities] = useState(null)
  const [form, setForm] = useState(EMPTY)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let off = false
    loadBillingEntities().then((list) => {
      if (off) return
      setEntities(list)
      const mine = list.find((e) => e.id === center?.billing_entity_id)
      setForm(mine ? { ...EMPTY, ...mine, simplified_limit: String(mine.simplified_limit), invoice_note: mine.invoice_note || '' } : EMPTY)
    }).catch((e) => !off && setError(friendlyError(e)))
    return () => { off = true }
  }, [center?.billing_entity_id, version])

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })
  const nifOk = validTaxId(form.nif)
  const others = (entities || []).filter((e) => e.id !== center?.billing_entity_id)

  async function submit(e) {
    e.preventDefault()
    setBusy(true); setError(''); setSaved(false)
    try {
      const row = await saveBillingEntity({
        ...(form.id ? { id: form.id } : {}),
        legal_name: form.legal_name.trim(), nif: cleanTaxId(form.nif), address: form.address?.trim() || null, postal_code: form.postal_code?.trim() || null,
        city: form.city?.trim() || null, province: form.province?.trim() || null, auto_invoice: form.auto_invoice,
        simplified_limit: Number(String(form.simplified_limit).replace(',', '.')) || 3000, invoice_note: form.invoice_note?.trim() || null,
      })
      if (center.billing_entity_id !== row.id) await setCenterEntity(center.id, row.id)
      await s.reload()
      setSaved(true); setVersion((v) => v + 1)
    } catch (err) { setError(friendlyError(err)) }
    setBusy(false)
  }

  async function pickEntity(id) {
    setError('')
    try { await setCenterEntity(center.id, id); await s.reload(); setVersion((v) => v + 1) } catch (err) { setError(friendlyError(err)) }
  }

  if (!entities) return error ? <ErrorBox error={error} /> : null
  return (
    <div className="max-w-3xl space-y-6">
      <Notice tone="info" icon={Landmark}>
        Con estos datos salen las facturas de {center?.name}. Si Viladecans y Sant Celoni son la misma empresa, usad los mismos datos en las dos: compartirán numeración. Lo que no sepas, pregúntalo a la gestoría.
      </Notice>
      {!center?.billing_entity_id && others.length > 0 && (
        <div className="card p-4 text-sm">
          <p className="font-medium">¿Factura a nombre de una empresa que ya está puesta?</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {others.map((e) => <button key={e.id} className="btn-ghost" onClick={() => pickEntity(e.id)}>Usar {e.legal_name} ({e.nif})</button>)}
          </div>
        </div>
      )}
      <form onSubmit={submit} className="card grid gap-4 p-5 sm:grid-cols-2">
        <Field label="Razón social" className="sm:col-span-2"><input className="input" required value={form.legal_name} onChange={set('legal_name')} placeholder="Clíniques Segalà, S.L." /></Field>
        <Field label="NIF o CIF" hint={form.nif && !nifOk ? 'Revisa el NIF: la letra de control no cuadra' : undefined}><input className="input uppercase" required value={form.nif} onChange={set('nif')} /></Field>
        <Field label="Dirección"><input className="input" value={form.address || ''} onChange={set('address')} /></Field>
        <Field label="Código postal"><input className="input" value={form.postal_code || ''} onChange={set('postal_code')} /></Field>
        <Field label="Población"><input className="input" value={form.city || ''} onChange={set('city')} /></Field>
        <Field label="Provincia"><input className="input" value={form.province || ''} onChange={set('province')} /></Field>
        <Field label="Límite de la factura simplificada (€)" hint="Por encima hace falta factura completa con NIF. La gestoría os dirá si es 400 € o 3.000 €.">
          <input className="input" inputMode="decimal" value={form.simplified_limit} onChange={set('simplified_limit')} />
        </Field>
        <Field label="Texto al pie de las facturas" className="sm:col-span-2" hint="Por ejemplo, los datos del Registro Mercantil.">
          <textarea className="input min-h-[70px]" value={form.invoice_note || ''} onChange={set('invoice_note')} />
        </Field>
        <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" checked={form.auto_invoice} onChange={set('auto_invoice')} /> Hacer la factura simplificada sola al cobrar cada ticket o bono</label>
        <div className="flex items-center justify-end gap-3 sm:col-span-2">
          {saved && <span className="text-sm text-emerald-700">Guardado</span>}
          <button className="btn-primary" disabled={busy || !nifOk || !form.legal_name.trim()}>{busy ? 'Guardando…' : 'Guardar'}</button>
        </div>
        {error && <div className="sm:col-span-2"><ErrorBox error={error} /></div>}
      </form>
      {center?.billing_entity_id && <SeriesCard entityId={center.billing_entity_id} />}
    </div>
  )
}

function SeriesCard({ entityId }) {
  const year = new Date().getFullYear()
  const [rows, setRows] = useState([])
  const [edit, setEdit] = useState({})
  const [error, setError] = useState('')
  const [version, setVersion] = useState(0)
  useEffect(() => { loadSeries(entityId).then(setRows).catch((e) => setError(friendlyError(e))) }, [entityId, version])
  const next = (code, y) => rows.find((r) => r.code === code && r.year === y)?.next_number ?? 1

  async function save(code, y) {
    setError('')
    try { await startSeries({ entityId, code, year: y, next: Number(edit[`${code}${y}`]) }); setEdit({}); setVersion((v) => v + 1) } catch (err) { setError(friendlyError(err)) }
  }
  return (
    <div className="card p-5">
      <h3 className="font-semibold">Numeración</h3>
      <p className="mt-1 text-sm text-muted">Cada serie empieza en el 1 cada año. Si queréis seguir la numeración de Gesden, poned aquí el siguiente número antes de hacer la primera factura de esa serie.</p>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="border-b border-line text-left text-xs text-muted"><th className="py-2 font-medium">Serie</th>{[year, year + 1].map((y) => <th key={y} className="py-2 font-medium">Siguiente en {y}</th>)}</tr></thead>
          <tbody>
            {SERIES.map(([code, label]) => (
              <tr key={code} className="border-b border-line/70 last:border-0">
                <td className="py-2.5"><b>{code}</b> · {label}</td>
                {[year, year + 1].map((y) => {
                  const k = `${code}${y}`
                  return (
                    <td key={y} className="py-2.5">
                      {edit[k] !== undefined ? (
                        <span className="flex items-center gap-2">
                          <input className="input h-8 w-24 py-0" inputMode="numeric" value={edit[k]} onChange={(e) => setEdit({ [k]: e.target.value.replace(/\D/g, '') })} />
                          <button className="btn-primary h-8" onClick={() => save(code, y)} disabled={!edit[k]}>Guardar</button>
                        </span>
                      ) : (
                        <button className="tabular hover:underline" onClick={() => setEdit({ [k]: String(next(code, y)) })} title="Cambiar">{code}{y}-{String(next(code, y)).padStart(6, '0')}</button>
                      )}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {error && <div className="mt-3"><ErrorBox error={error} /></div>}
    </div>
  )
}
