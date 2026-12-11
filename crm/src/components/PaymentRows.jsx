import { Gift, Loader2, Plus, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { findGiftCard } from '../lib/data'
import { METHODS, fmtDate, fmtMoney, toDateKey } from '../lib/format'
import { useSettings } from '../lib/settings'
import { GIFT_STATES, amountInput, giftCardState, normalizeGiftCode } from '../lib/tickets'

/**
 * Código de tarjeta regalo con comprobación de saldo.
 * onCard recibe la tarjeta (o null) cuando se comprueba.
 */
export function GiftCodeInput({ value, onChange, onCard, className = '' }) {
  const [state, setState] = useState({ code: '', loading: false, card: null, error: '' })
  const s = useSettings()
  const code = normalizeGiftCode(value, s?.brand?.giftPrefix)

  useEffect(() => {
    if (code.length < 8) return undefined
    let cancelled = false
    const t = setTimeout(() => {
      setState({ code, loading: true, card: null, error: '' })
      findGiftCard(code)
        .then((card) => {
          if (cancelled) return
          setState({ code, loading: false, card, error: card ? '' : 'No existe ninguna tarjeta con ese código' })
          onCard?.(card || null)
        })
        .catch(() => { if (!cancelled) { setState({ code, loading: false, card: null, error: 'No se ha podido comprobar' }); onCard?.(null) } })
    }, 350)
    return () => { cancelled = true; clearTimeout(t) }
  }, [code]) // eslint-disable-line react-hooks/exhaustive-deps

  const shown = state.code === code ? state : { loading: false, card: null, error: '' }
  const st = shown.card ? giftCardState(shown.card, toDateKey(new Date())) : null
  return (
    <div className={className}>
      <div className="relative">
        <Gift size={15} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" />
        <input
          className="input pl-9 font-mono tracking-wider uppercase"
          placeholder="SG-XXXX-XXXX"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-label="Código de la tarjeta regalo"
          autoComplete="off"
        />
        {shown.loading && <Loader2 size={15} className="absolute top-1/2 right-3 -translate-y-1/2 animate-spin text-muted" />}
      </div>
      {shown.card && (
        <p className={`mt-1.5 text-xs ${st === 'activa' ? 'text-emerald-700' : 'text-red-600'}`}>
          {st === 'activa'
            ? <>Saldo <b className="tabular">{fmtMoney(shown.card.balance)}</b>{shown.card.expires_at ? ` · válida hasta ${fmtDate(shown.card.expires_at)}` : ''}{shown.card.beneficiary_name ? ` · ${shown.card.beneficiary_name}` : ''}</>
            : <>Esta tarjeta está {GIFT_STATES[st].label.toLowerCase()}{st === 'gastada' ? '' : ` (saldo ${fmtMoney(shown.card.balance)})`}</>}
        </p>
      )}
      {shown.error && <p className="mt-1.5 text-xs text-red-600">{shown.error}</p>}
    </div>
  )
}

/**
 * Formas de pago de un ticket (se puede repartir: parte con tarjeta regalo, parte en efectivo…).
 * rows: [{ method, amount, gift_code, card }] · onChange es el setState del padre (acepta función)
 */
export default function PaymentRows({ rows, onChange, pending, allowGift = true }) {
  const update = (i, patch) => onChange((prev) => prev.map((r, j) => (j === i ? { ...r, ...(typeof patch === 'function' ? patch(r) : patch) } : r)))
  const methods = Object.entries(METHODS).filter(([k]) => allowGift || k !== 'tarjeta_regalo')
  return (
    <div className="space-y-3">
      {rows.map((r, i) => (
        <div key={i} className="rounded-xl border border-line bg-white p-3">
          <div className="flex gap-2">
            <select className="input" value={r.method} onChange={(e) => update(i, { method: e.target.value, card: null })} aria-label="Forma de pago">
              {methods.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <div className="relative w-28 shrink-0">
              <input
                className="input tabular pr-7 text-right"
                inputMode="decimal"
                value={r.amount}
                onChange={(e) => update(i, { amount: e.target.value, touched: true })}
                aria-label="Importe"
              />
              <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-sm text-muted">€</span>
            </div>
            {rows.length > 1 && (
              <button type="button" className="btn-ghost px-2.5" onClick={() => onChange((prev) => prev.filter((_, j) => j !== i))} aria-label="Quitar forma de pago"><X size={15} /></button>
            )}
          </div>
          {r.method === 'tarjeta_regalo' && (
            <GiftCodeInput
              className="mt-2"
              value={r.gift_code || ''}
              onChange={(v) => update(i, { gift_code: v })}
              onCard={(card) => update(i, (cur) => {
                if (!card || cur.touched) return { card }
                const now = Number(String(cur.amount || '').replace(',', '.')) || 0
                return { card, amount: amountInput(now > 0 ? Math.min(now, Number(card.balance)) : Number(card.balance)) }
              })}
            />
          )}
        </div>
      ))}
      <button
        type="button"
        className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-accent hover:underline"
        onClick={() => onChange((prev) => [...prev, { method: 'efectivo', amount: pending > 0 ? amountInput(pending) : '', touched: false }])}
      >
        <Plus size={14} />Repartir el pago
      </button>
    </div>
  )
}
