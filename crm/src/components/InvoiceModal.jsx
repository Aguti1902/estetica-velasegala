import { Ban, FileText, Printer } from 'lucide-react'
import { useEffect, useState } from 'react'
import InvoiceDocument from './InvoiceDocument'
import { usePrint } from './Printable'
import { ErrorBox, Field, Modal, Spinner } from './ui'
import { useAuth } from '../lib/auth'
import { friendlyError } from '../lib/errors'
import { fmtMoney } from '../lib/format'
import { cleanTaxId, invoiceFull, invoiceRectify, invoiceSimplified, liveInvoice, loadInvoice, loadTicketInvoices, validTaxId } from '../lib/invoices'
import { supabase } from '../lib/supabase'

/**
 * Factura de un ticket o de un bono (o una factura concreta): verla, imprimirla,
 * pedir la completa con los datos de la clienta y, administración, rectificarla.
 */
export default function InvoiceModal({ invoiceId = null, ticketId = null, packageId = null, clientId = null, onClose, onChanged }) {
  const { isAdmin } = useAuth()
  const [inv, setInv] = useState(null)
  const [none, setNone] = useState(false)
  const [error, setError] = useState('')
  const [mode, setMode] = useState('view') // view | full | rectify
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let off = false
    ;(async () => {
      try {
        let id = invoiceId
        if (!id) {
          const list = await loadTicketInvoices({ ticketId, packageId })
          id = liveInvoice(list)?.id
          if (!id) { if (!off) { setNone(true); setInv(null) } return }
        }
        const row = await loadInvoice(id)
        if (!off) { setInv(row); setNone(false) }
      } catch (err) { if (!off) setError(friendlyError(err)) }
    })()
    return () => { off = true }
  }, [invoiceId, ticketId, packageId, version])

  const [print, portal] = usePrint(inv ? <InvoiceDocument invoice={inv} /> : null)
  const done = (newId) => { onChanged?.(); setMode('view'); if (newId && invoiceId) onClose(); else setVersion((v) => v + 1) }

  async function makeSimplified() {
    setError('')
    try { await invoiceSimplified(ticketId); done() } catch (err) { setError(friendlyError(err)) }
  }

  const canFull = inv ? inv.kind === 'simplificada' : true
  const title = inv ? `Factura ${inv.code}` : 'Factura'

  return (
    <Modal title={title} subtitle={inv ? `${fmtMoney(inv.total)} · ${inv.kind}` : 'Este ticket aún no tiene factura'} onClose={onClose} wide
      footer={mode === 'view' && (
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <span className="flex flex-wrap gap-2">
            {(inv ? canFull : (ticketId || packageId)) && <button className="btn-ghost" onClick={() => setMode('full')}><FileText size={15} />{inv ? 'Hacer factura completa' : 'Factura con NIF'}</button>}
            {isAdmin && inv && inv.kind !== 'rectificativa' && <button className="btn-ghost text-red-600" onClick={() => setMode('rectify')}><Ban size={15} />Rectificar</button>}
          </span>
          <span className="flex gap-2">
            {!inv && ticketId && <button className="btn-ghost" onClick={makeSimplified}>Hacer factura simplificada</button>}
            {inv && <button className="btn-primary" onClick={print}><Printer size={15} />Imprimir o guardar PDF</button>}
          </span>
        </div>
      )}>
      {error && <ErrorBox error={error} />}
      {mode === 'full' && <FullForm clientId={clientId || inv?.client_id} onCancel={() => setMode('view')} onDone={done}
        submit={(customer) => invoiceFull({ ticketId: ticketId || inv?.ticket_id || null, packageId: packageId || inv?.client_package_id || null, customer })} />}
      {mode === 'rectify' && inv && <RectifyForm invoice={inv} onCancel={() => setMode('view')} onDone={done} />}
      {mode === 'view' && (inv ? <div className="rounded-xl border border-line p-4"><InvoiceDocument invoice={inv} /></div>
        : none ? <p className="text-sm text-muted">Este ticket no tiene factura todavía: puede que la clínica no tenga los datos fiscales puestos, que el ticket supere el límite de la simplificada o que solo lleve tarjetas regalo (que se facturan cuando se gastan).</p>
          : !error && <Spinner />)}
      {portal}
    </Modal>
  )
}

function FullForm({ clientId, submit, onCancel, onDone }) {
  const [f, setF] = useState({ name: '', nif: '', address: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!clientId) return
    supabase.from('clients').select('full_name, tax_id, billing_address').eq('id', clientId).single()
      .then(({ data }) => data && setF({ name: data.full_name || '', nif: data.tax_id || '', address: data.billing_address || '' }))
  }, [clientId])
  const nifOk = validTaxId(f.nif)
  async function save(e) {
    e.preventDefault()
    setBusy(true); setError('')
    try { const id = await submit({ name: f.name.trim(), nif: cleanTaxId(f.nif), address: f.address.trim() }); onDone(id) } catch (err) { setError(friendlyError(err)) }
    setBusy(false)
  }
  return (
    <form onSubmit={save} className="space-y-4">
      <p className="text-sm text-muted">Se hace una factura completa con estos datos. Si ya tenía factura simplificada, la nueva la sustituye (así lo pide Hacienda) y los datos se guardan en su ficha para la próxima vez.</p>
      {error && <ErrorBox error={error} />}
      <Field label="Nombre o razón social"><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required /></Field>
      <Field label="NIF, NIE o CIF" hint={f.nif && !nifOk ? 'Revisa el NIF: la letra de control no cuadra' : undefined}>
        <input className="input uppercase" value={f.nif} onChange={(e) => setF({ ...f, nif: e.target.value })} required />
      </Field>
      <Field label="Dirección"><input className="input" value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} placeholder="Calle, número · código postal · población" /></Field>
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-ghost" onClick={onCancel}>Cancelar</button>
        <button className="btn-primary" disabled={busy || !f.name.trim() || !nifOk}>{busy ? 'Haciendo…' : 'Hacer factura completa'}</button>
      </div>
    </form>
  )
}

function RectifyForm({ invoice, onCancel, onDone }) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function save(e) {
    e.preventDefault()
    setBusy(true); setError('')
    try { onDone(await invoiceRectify(invoice.id, reason)) } catch (err) { setError(friendlyError(err)) }
    setBusy(false)
  }
  return (
    <form onSubmit={save} className="space-y-4">
      <p className="text-sm text-muted">Se hace una factura rectificativa por el total de la {invoice.code}, en negativo. La original no se borra: así lo exige Hacienda. Si lo que quieres es anular el ticket, anúlalo desde la ficha y la rectificativa sale sola.</p>
      {error && <ErrorBox error={error} />}
      <Field label="Motivo"><input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Por ejemplo: error en el precio" required /></Field>
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-ghost" onClick={onCancel}>Cancelar</button>
        <button className="btn-danger" disabled={busy || !reason.trim()}>{busy ? 'Haciendo…' : 'Hacer rectificativa'}</button>
      </div>
    </form>
  )
}
