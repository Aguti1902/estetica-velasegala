import { fmtDate, fmtMoney } from './format.js'

/** Tickets y tarjetas regalo: cálculos que no dependen de la pantalla */

export const AREAS = {
  medicina: { label: 'Medicina estética', short: 'Medicina', dot: 'bg-[#8b6a48]' },
  estetica: { label: 'Estética', short: 'Estética', dot: 'bg-[#c9a882]' },
  producto: { label: 'Producto', short: 'Producto', dot: 'bg-[#6f8f86]' },
  tarjeta_regalo: { label: 'Tarjeta regalo', short: 'Tarjeta regalo', dot: 'bg-[#b5838d]' },
  otro: { label: 'Otro', short: 'Otro', dot: 'bg-[#9a948c]' },
}

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100
const num = (v) => {
  const n = Number(String(v ?? '').replace(',', '.'))
  return Number.isFinite(n) ? n : 0
}

/** Total de una línea: unidades × precio − descuento %, a 2 decimales (igual que la base de datos) */
export function lineTotal({ qty = 1, unit_price = 0, discount_pct = 0 }) {
  const q = num(qty), p = num(unit_price), d = Math.min(100, Math.max(0, num(discount_pct)))
  return round2(q * p * (1 - d / 100))
}

/** Totales del ticket y de lo que se está cobrando */
export function ticketSummary(lines, payments = []) {
  const total = round2(lines.reduce((t, l) => t + lineTotal(l), 0))
  const gross = round2(lines.reduce((t, l) => t + num(l.qty || 1) * num(l.unit_price), 0))
  const paying = round2(payments.reduce((t, p) => t + num(p.amount), 0))
  const byArea = {}
  for (const l of lines) byArea[l.kind] = round2((byArea[l.kind] || 0) + lineTotal(l))
  return { total, discount: round2(gross - total), paying, pending: round2(total - paying), byArea }
}

/** Lo que escribe recepción («sg ab3d-9k2p », «ab3d9k2p») → «SG-AB3D-9K2P». prefix: el de la clínica */
export function normalizeGiftCode(raw, prefix = 'SG') {
  const s = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (!s) return ''
  if (s.length === 10 && /^[A-Z]{2}/.test(s)) return `${s.slice(0, 2)}-${s.slice(2, 6)}-${s.slice(6)}`
  if (s.length === 8) return `${prefix}-${s.slice(0, 4)}-${s.slice(4)}`
  return String(raw).toUpperCase().replace(/\s/g, '')
}

/** Estado real de una tarjeta regalo en un día concreto («2026-12-07») */
export function giftCardState(card, todayKey) {
  if (!card) return 'desconocida'
  if (card.status !== 'activa') return card.status
  if (card.expires_at && card.expires_at < todayKey) return 'caducada'
  return 'activa'
}

export const GIFT_STATES = {
  activa: { label: 'Activa', cls: 'bg-emerald-50 text-emerald-800 border-emerald-200/70' },
  gastada: { label: 'Gastada', cls: 'bg-subtle text-muted border-line' },
  caducada: { label: 'Caducada', cls: 'bg-amber-50 text-amber-800 border-amber-200/70' },
  anulada: { label: 'Anulada', cls: 'bg-red-50 text-red-700 border-red-200/70' },
  desconocida: { label: '—', cls: 'bg-subtle text-muted border-line' },
}

/** 389.5 → «389,50» para los campos de importe */
export const amountInput = (n) => (Math.round(Number(n) * 100) / 100).toFixed(2).replace('.', ',')

export const ticketNumber = (n) => `Nº ${String(n).padStart(5, '0')}`

/** Comprueba los cobros antes de enviarlos; devuelve un error legible o '' */
export function paymentsError(rows, total) {
  let sum = 0
  for (const r of rows) {
    const amount = Number(String(r.amount || '').replace(',', '.'))
    if (!amount) continue
    if (amount < 0) return 'Los importes del cobro tienen que ser positivos.'
    if (r.method === 'tarjeta_regalo') {
      if (!r.gift_code) return 'Escribe el código de la tarjeta regalo.'
      if (!r.card) return 'Comprueba el código de la tarjeta regalo.'
      if (amount > Number(r.card.balance)) return `A esa tarjeta regalo solo le quedan ${fmtMoney(r.card.balance)}.`
    }
    sum += amount
  }
  if (sum > total + 0.004) return `Estás cobrando ${fmtMoney(sum)} y el total es ${fmtMoney(total)}.`
  return ''
}

/** Formato que esperan las funciones de la base de datos */
export const paymentsPayload = (rows, prefix) =>
  rows
    .map((r) => ({ method: r.method, amount: Number(String(r.amount || '').replace(',', '.')) || 0, gift_code: r.method === 'tarjeta_regalo' ? normalizeGiftCode(r.gift_code, prefix) : undefined }))
    .filter((r) => r.amount > 0)

/** Texto para mandar la tarjeta por WhatsApp */
export const giftCardMessage = (card, place) =>
  `${card.beneficiary_name ? `Hola ${card.beneficiary_name}, ` : 'Hola, '}te han regalado una tarjeta de ${fmtMoney(card.initial_amount)} para ${place}.`
  + `\n\nCódigo: ${card.code}` + (card.expires_at ? `\nVálida hasta el ${fmtDate(card.expires_at)}.` : '')
  + (card.message ? `\n\n«${card.message}»` : '') + '\n\nPara reservar, contesta a este mensaje.'


let seq = 0
/** Clave única para las líneas de un ticket o presupuesto en pantalla */
export const newLineKey = () => `l${++seq}`

// Lo que se puede añadir a un ticket o a un presupuesto
export const serviceItems = (s, area) =>
  s.activeServices.filter((x) => (x.area || 'estetica') === area).map((x) => ({
    id: x.id, group: x.category, name: x.name, price: x.price,
    line: { kind: area, service_id: x.id, name: x.name, category: x.category, unit_price: x.price ?? 0 },
  }))

export const productItems = (s) =>
  (s.products || []).filter((p) => p.active && p.for_sale).map((p) => ({
    id: p.id, group: p.category, name: p.name, price: p.sale_price, extra: `stock ${Number(p.stock)}`, low: Number(p.stock) <= 0,
    line: { kind: 'producto', product_id: p.id, name: p.name, category: p.category, unit_price: p.sale_price ?? 0 },
  }))
