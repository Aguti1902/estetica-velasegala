import { ShoppingBag, Ticket, Wallet } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { ErrorBox, Field, Modal, Tabs } from './ui'
import ClientPicker from './ClientPicker'
import { GiftCodeInput } from './PaymentRows'
import { useSettings } from '../lib/settings'
import { addPayment, addStockMove, loadClientPackages, loadPayments, setAppointmentStatus, consumePackage } from '../lib/data'
import { friendlyError } from '../lib/errors'
import { METHODS, fmtMoney } from '../lib/format'

/**
 * Cobrar una cita, una venta de producto o un cobro suelto.
 * - appointment (opcional): la cita, con client y service
 */
export default function PaymentModal({ appointment, client: initialClient, initialMode, onClose, onDone }) {
  const s = useSettings()
  const [client, setClient] = useState(appointment?.client || initialClient || null)
  const [mode, setMode] = useState(initialMode || (appointment ? 'cita' : 'suelto')) // cita | bono | producto | suelto
  const [paid, setPaid] = useState(0)
  const [packages, setPackages] = useState([])
  const [form, setForm] = useState({
    concept: appointment?.service?.name || '',
    amount: appointment?.price ?? '',
    method: 'tarjeta',
    notes: '',
    packageId: '',
    productId: '',
    qty: 1,
    giftCode: '',
    markDone: appointment ? appointment.status !== 'completed' : false,
  })
  const [giftCard, setGiftCard] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }))

  useEffect(() => {
    let cancelled = false
    if (appointment?.id) {
      loadPayments({ appointmentId: appointment.id }).then((rows) => {
        if (cancelled) return
        const total = rows.reduce((t, r) => t + Number(r.amount), 0)
        setPaid(total)
        if (appointment.price != null) setForm((f) => ({ ...f, amount: Math.max(0, Number(appointment.price) - total) }))
      }).catch(() => {})
    }
    return () => { cancelled = true }
  }, [appointment])

  useEffect(() => {
    let cancelled = false
    if (client?.id) {
      loadClientPackages(client.id).then((rows) => { if (!cancelled) setPackages(rows) }).catch(() => {})
    }
    return () => { cancelled = true }
  }, [client])

  const usable = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10)
    return packages.filter((p) => p.status === 'active' && p.sessions_used < p.sessions_total && (!p.expires_at || p.expires_at >= today)
      && (!appointment?.service_id || !p.service_id || p.service_id === appointment.service_id))
  }, [packages, appointment])

  const forSale = s.products.filter((p) => p.active && p.for_sale)

  function pickProduct(e) {
    const p = s.productsById[e.target.value]
    setForm((f) => ({ ...f, productId: e.target.value, concept: p?.name || '', amount: p?.sale_price != null ? Number(p.sale_price) * Number(f.qty || 1) : f.amount }))
  }

  async function submit(e) {
    e.preventDefault()
    setError('')
    if (mode === 'bono') {
      if (!form.packageId) return setError('Elige el bono.')
    } else {
      const amount = Number(String(form.amount).replace(',', '.'))
      if (!amount) return setError('Escribe el importe.')
      if (!form.concept.trim()) return setError('Escribe el concepto.')
      if (mode === 'producto' && !form.productId) return setError('Elige el producto.')
      if (form.method === 'tarjeta_regalo') {
        if (!giftCard) return setError('Escribe y comprueba el código de la tarjeta regalo.')
        if (amount > Number(giftCard.balance)) return setError(`A esa tarjeta regalo solo le quedan ${fmtMoney(giftCard.balance)}.`)
      }
    }
    setBusy(true)
    try {
      if (mode === 'bono') {
        await consumePackage(form.packageId, appointment?.id)
      } else {
        await addPayment({
          center_id: appointment?.center_id || s.center.id,
          client_id: client?.id || null,
          appointment_id: appointment?.id || null,
          concept: form.concept.trim(),
          amount: Number(String(form.amount).replace(',', '.')),
          method: form.method,
          gift_card_id: form.method === 'tarjeta_regalo' ? giftCard?.id : null,
          notes: form.notes || null,
        })
        if (mode === 'producto') {
          await addStockMove({ product_id: form.productId, qty: -Number(form.qty || 1), reason: 'venta', notes: client ? `Venta a ${client.full_name}` : 'Venta' })
        }
      }
      if (appointment && form.markDone && appointment.status !== 'completed') {
        await setAppointmentStatus(appointment.id, 'completed')
      }
      onDone?.()
    } catch (err) { setError(friendlyError(err)) }
    setBusy(false)
  }

  const tabs = appointment
    ? [['cita', 'Cobrar la cita', Wallet], ['bono', `Usar bono${usable.length ? ` (${usable.length})` : ''}`, Ticket]]
    : [['suelto', 'Cobro', Wallet], ['producto', 'Venta de producto', ShoppingBag], ['bono', 'Usar bono', Ticket]]

  return (
    <Modal
      title={appointment ? `Cobrar · ${appointment.client?.full_name}` : 'Nuevo cobro'}
      onClose={onClose}
      footer={<><button className="btn-ghost" onClick={onClose}>Cancelar</button><button form="pay-form" className="btn-primary" disabled={busy}>{busy ? 'Guardando…' : mode === 'bono' ? 'Descontar sesión' : 'Cobrar'}</button></>}
    >
      <Tabs tabs={tabs} value={mode} onChange={setMode} className="mb-5" />
      <form id="pay-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        {!appointment && (
          <Field label="Clienta (opcional)" className="sm:col-span-2"><ClientPicker value={client} onChange={setClient} /></Field>
        )}
        {appointment && paid !== 0 && (
          <p className="rounded-xl bg-subtle px-4 py-2 text-sm sm:col-span-2">Ya cobrado de esta cita: <b>{fmtMoney(paid)}</b></p>
        )}

        {mode === 'bono' ? (
          <Field label="Bono" className="sm:col-span-2">
            {!client ? <p className="text-sm text-muted">Elige primero la clienta.</p> : usable.length === 0 ? (
              <p className="text-sm text-muted">Esta clienta no tiene bonos disponibles{appointment?.service ? ` para ${appointment.service.name}` : ''}.</p>
            ) : (
              <select className="input" value={form.packageId} onChange={set('packageId')}>
                <option value="">— Elige —</option>
                {usable.map((p) => <option key={p.id} value={p.id}>{p.name} · quedan {p.sessions_total - p.sessions_used} de {p.sessions_total}{p.expires_at ? ` · caduca ${p.expires_at}` : ''}</option>)}
              </select>
            )}
          </Field>
        ) : (
          <>
            {mode === 'producto' && (
              <>
                <Field label="Producto">
                  <select className="input" value={form.productId} onChange={pickProduct}>
                    <option value="">— Elige —</option>
                    {forSale.map((p) => <option key={p.id} value={p.id}>{p.name} · {fmtMoney(p.sale_price)} · stock {Number(p.stock)}</option>)}
                  </select>
                </Field>
                <Field label="Unidades">
                  <input type="number" min="1" className="input" value={form.qty} onChange={(e) => {
                    const qty = e.target.value
                    const p = s.productsById[form.productId]
                    setForm((f) => ({ ...f, qty, amount: p?.sale_price != null ? Number(p.sale_price) * Number(qty || 1) : f.amount }))
                  }} />
                </Field>
              </>
            )}
            <Field label="Concepto" className="sm:col-span-2"><input className="input" value={form.concept} onChange={set('concept')} /></Field>
            <Field label="Importe (€)" hint="En negativo para una devolución."><input className="input" inputMode="decimal" value={form.amount} onChange={set('amount')} /></Field>
            <Field label="Forma de pago">
              <select className="input" value={form.method} onChange={set('method')}>
                {Object.entries(METHODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
            {form.method === 'tarjeta_regalo' && (
              <Field label="Código de la tarjeta regalo" className="sm:col-span-2"><GiftCodeInput value={form.giftCode} onChange={(v) => setForm((f) => ({ ...f, giftCode: v }))} onCard={setGiftCard} /></Field>
            )}
            <Field label="Nota" className="sm:col-span-2"><input className="input" value={form.notes} onChange={set('notes')} /></Field>
          </>
        )}
        {appointment && appointment.status !== 'completed' && (
          <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" checked={form.markDone} onChange={set('markDone')} /> Marcar la cita como realizada</label>
        )}
      </form>
      <div className="mt-4"><ErrorBox error={error} /></div>
    </Modal>
  )
}
