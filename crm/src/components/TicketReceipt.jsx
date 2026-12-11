import BrandMark from './BrandMark'
import { useSettings } from '../lib/settings'
import { METHODS, fmtDate, fmtDateTime, fmtMoney } from '../lib/format'
import { AREAS, lineTotal, ticketNumber } from '../lib/tickets'

const qtyFmt = (q) => (Number(q) % 1 ? Number(q).toLocaleString('es-ES') : String(Number(q)))

/** El ticket tal y como se ve en pantalla y en papel */
export default function TicketReceipt({ ticket, centerName, compact = false }) {
  const s = useSettings()
  const lines = [...(ticket.lines || [])].sort((a, b) => a.position - b.position)
  const pending = Math.round((Number(ticket.total) - Number(ticket.paid)) * 100) / 100
  const discount = lines.reduce((t, l) => t + Number(l.qty) * Number(l.unit_price), 0) - Number(ticket.total)
  return (
    <div className={`bg-white text-ink ${compact ? '' : 'mx-auto max-w-md'}`}>
      {!compact && (
        <div className="mb-5 border-b border-dashed border-line pb-5 text-center">
          <BrandMark variant="black" height={36} className="mx-auto" />
          <p className="mt-2 text-xs text-muted">{[centerName, s.center?.address, s.center?.phone].filter(Boolean).join(' · ')}</p>
        </div>
      )}
      <div className="flex items-start justify-between gap-4 text-sm">
        <div>
          <p className="font-semibold">Ticket {ticketNumber(ticket.number)}</p>
          <p className="text-muted">{fmtDateTime(ticket.created_at)}{ticket.author?.full_name ? ` · ${ticket.author.full_name}` : ''}</p>
        </div>
        {ticket.client?.full_name && <p className="text-right font-medium">{ticket.client.full_name}</p>}
      </div>
      {ticket.status === 'anulado' && (
        <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">Anulado el {fmtDate(ticket.voided_at)}: {ticket.void_reason}</p>
      )}

      <table className="mt-4 w-full text-sm">
        <tbody>
          {lines.map((l) => (
            <tr key={l.id} className="border-b border-line/70 align-top last:border-0">
              <td className="py-2 pr-3">
                <span className="flex items-start gap-2">
                  <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${AREAS[l.kind]?.dot}`} aria-hidden="true" />
                  <span>
                    <span className="font-medium">{l.description}</span>
                    <span className="block text-xs text-muted">
                      {AREAS[l.kind]?.label}
                      {Number(l.qty) !== 1 || l.kind === 'producto' ? ` · ${qtyFmt(l.qty)} × ${fmtMoney(l.unit_price)}` : ''}
                      {Number(l.discount_pct) > 0 ? ` · dto. ${Number(l.discount_pct)} %` : ''}
                      {l.staff?.full_name ? ` · ${l.staff.full_name}` : ''}
                    </span>
                  </span>
                </span>
              </td>
              <td className="tabular py-2 text-right font-medium whitespace-nowrap">{fmtMoney(l.total ?? lineTotal(l))}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="mt-3 space-y-1 border-t border-ink/80 pt-3 text-sm">
        {discount > 0.004 && <Row label="Descuentos" value={`− ${fmtMoney(discount)}`} muted />}
        <Row label="Total" value={fmtMoney(ticket.total)} strong />
        {(ticket.payments || []).map((p) => (
          <Row key={p.id} label={`${METHODS[p.method] || p.method}${p.gift_card?.code ? ` ${p.gift_card.code}` : ''}`} value={fmtMoney(p.amount)} muted />
        ))}
        {ticket.status !== 'anulado' && pending > 0.004 && <Row label="Pendiente de cobro" value={fmtMoney(pending)} warn />}
      </div>

      {ticket.notes && (
        <p className="mt-4 rounded-lg bg-subtle px-3 py-2 text-sm whitespace-pre-line"><span className="mb-0.5 block text-xs text-muted">Anotaciones</span>{ticket.notes}</p>
      )}
      {!compact && <p className="mt-6 text-center text-xs text-muted">Gracias por confiar en {s.brand.name}</p>}
    </div>
  )
}

function Row({ label, value, strong, muted, warn }) {
  return (
    <div className={`flex justify-between gap-4 ${strong ? 'text-base font-semibold' : ''} ${muted ? 'text-muted' : ''} ${warn ? 'font-medium text-red-600' : ''}`}>
      <span>{label}</span><span className="tabular whitespace-nowrap">{value}</span>
    </div>
  )
}

/** La tarjeta regalo para imprimir o enseñar */
export function GiftCardFace({ card }) {
  return (
    <div className="relative mx-auto aspect-[1.5/1] w-full max-w-[460px] overflow-hidden rounded-2xl bg-night p-7 text-white shadow-xl" style={{ printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' }}>
      <div className="pointer-events-none absolute -top-24 -right-20 h-64 w-64 rounded-full bg-[radial-gradient(closest-side,rgba(201,168,130,0.45),transparent)]" />
      <div className="relative flex h-full flex-col">
        <div className="flex items-start justify-between">
          <BrandMark height={28} />
          <span className="text-xs tracking-wide text-sand">Tarjeta regalo</span>
        </div>
        <div className="mt-auto">
          {card.beneficiary_name && <p className="text-sm text-night-text">Para {card.beneficiary_name}</p>}
          <p className="tabular text-[38px] leading-none font-semibold tracking-tight">{fmtMoney(card.initial_amount)}</p>
          {card.message && <p className="mt-2 line-clamp-1 text-sm text-night-text italic">«{card.message}»</p>}
          <div className="mt-4 flex items-end justify-between gap-4 border-t border-night-line pt-3">
            <p className="font-mono text-lg tracking-[0.12em] text-sand">{card.code}</p>
            {card.expires_at && <p className="text-right text-xs text-night-text">Válida hasta<br /><span className="text-white">{fmtDate(card.expires_at)}</span></p>}
          </div>
        </div>
      </div>
    </div>
  )
}
