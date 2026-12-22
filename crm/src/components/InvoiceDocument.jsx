import QRCode from 'qrcode'
import { useEffect, useState } from 'react'
import BrandMark from './BrandMark'
import { fmtDate, fmtMoney } from '../lib/format'
import { aeatQrUrl } from '../lib/invoices'

const TITLES = { simplificada: 'Factura simplificada', completa: 'Factura', rectificativa: 'Factura rectificativa' }
const pct = (n) => `${Number(n).toLocaleString('es-ES')} %`
const qty = (q) => Number(q).toLocaleString('es-ES')

/** La factura tal y como se imprime o se guarda en PDF (A4) */
export default function InvoiceDocument({ invoice: inv }) {
  const e = inv.issuer || {}
  const c = inv.customer
  const sent = ['enviada', 'aceptada'].includes(inv.aeat_status)
  const [qr, setQr] = useState(null)
  useEffect(() => {
    if (!sent) return
    QRCode.toDataURL(aeatQrUrl(inv), { margin: 0, width: 220 }).then(setQr).catch(() => {})
  }, [inv, sent])
  const simple = inv.kind === 'simplificada'

  return (
    <article className="mx-auto max-w-[760px] bg-white p-2 text-[13px] leading-relaxed text-ink">
      <header className="flex items-start justify-between gap-6 border-b border-ink pb-5">
        <div>
          <BrandMark variant="black" height={34} />
          <p className="mt-3 font-semibold">{e.legal_name}</p>
          <p className="text-muted">NIF {e.nif}</p>
          <p className="text-muted">{[e.address, [e.postal_code, e.city].filter(Boolean).join(' '), e.province].filter(Boolean).join(' · ')}</p>
        </div>
        <div className="text-right">
          <p className="text-lg font-semibold">{TITLES[inv.kind]}</p>
          <p className="text-base font-semibold tabular">{inv.code}</p>
          <p className="text-muted">Fecha: {fmtDate(inv.issued_at)}</p>
        </div>
      </header>

      {(c || inv.client?.full_name) && (
        <section className="mt-5 rounded-lg border border-line p-4">
          <p className="text-xs font-semibold text-muted">Cliente</p>
          <p className="font-semibold">{c?.name || inv.client?.full_name}</p>
          {c?.nif && <p>NIF {c.nif}</p>}
          {c?.address && <p className="text-muted">{c.address}</p>}
        </section>
      )}

      {inv.kind === 'rectificativa' && (
        <p className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-800">
          Rectifica la factura {inv.rectifies?.code}{inv.rectifies?.issued_at ? ` del ${fmtDate(inv.rectifies.issued_at)}` : ''}. Motivo: {inv.reason}
        </p>
      )}
      {inv.substitutes && (
        <p className="mt-4 text-muted">Sustituye a la factura simplificada {inv.substitutes.code} del {fmtDate(inv.substitutes.issued_at)}.</p>
      )}

      <table className="mt-5 w-full">
        <thead>
          <tr className="border-b border-ink text-left text-xs text-muted">
            <th className="py-2 pr-2 font-medium">Concepto</th>
            <th className="py-2 pr-2 text-right font-medium">Uds.</th>
            <th className="py-2 pr-2 text-right font-medium">Precio</th>
            <th className="py-2 pr-2 text-right font-medium">Dto.</th>
            <th className="py-2 pr-2 text-right font-medium">IVA</th>
            <th className="py-2 text-right font-medium">Importe</th>
          </tr>
        </thead>
        <tbody>
          {inv.lines.map((l, i) => (
            <tr key={i} className="border-b border-line align-top">
              <td className="py-2 pr-2">{l.description}</td>
              <td className="py-2 pr-2 text-right tabular">{qty(l.qty)}</td>
              <td className="py-2 pr-2 text-right tabular">{fmtMoney(l.unit_price)}</td>
              <td className="py-2 pr-2 text-right tabular">{Number(l.discount_pct) ? pct(l.discount_pct) : ''}</td>
              <td className="py-2 pr-2 text-right tabular">{pct(l.vat_rate)}</td>
              <td className="py-2 text-right tabular">{fmtMoney(l.total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-1 text-xs text-muted">Precios con IVA incluido.</p>

      <div className="mt-5 flex items-end justify-between gap-6">
        <div className="text-xs text-muted">
          {qr && <img src={qr} alt="Código QR de verificación en la Agencia Tributaria" className="mb-2 h-24 w-24" />}
          {sent && <p className="font-semibold text-ink">VERI*FACTU</p>}
          {e.note && <p className="mt-2 max-w-sm whitespace-pre-line">{e.note}</p>}
        </div>
        <table className="min-w-[300px] text-sm">
          <tbody>
            {!simple && inv.vat_breakdown.map((v) => (
              <tr key={v.rate}>
                <td className="py-0.5 pr-4 text-muted">Base imponible al {pct(v.rate)}</td>
                <td className="py-0.5 text-right tabular">{fmtMoney(v.base)}</td>
              </tr>
            ))}
            {inv.vat_breakdown.map((v) => (
              <tr key={`v${v.rate}`}>
                <td className="py-0.5 pr-4 text-muted">IVA {pct(v.rate)}{simple ? ' (incluido)' : ''}</td>
                <td className="py-0.5 text-right tabular">{fmtMoney(v.vat)}</td>
              </tr>
            ))}
            <tr className="border-t border-ink">
              <td className="pt-2 pr-4 font-semibold">Total</td>
              <td className="pt-2 text-right text-lg font-semibold tabular">{fmtMoney(inv.total)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </article>
  )
}
