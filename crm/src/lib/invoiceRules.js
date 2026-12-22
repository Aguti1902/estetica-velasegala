// Reglas de la facturación que no dependen de la base de datos (se prueban solas)

export const INVOICE_KINDS = {
  simplificada: { label: 'Simplificada', short: 'Simplif.', tone: 'border-line bg-white text-ink' },
  completa: { label: 'Completa', short: 'Completa', tone: 'border-emerald-200 bg-emerald-50 text-emerald-800' },
  rectificativa: { label: 'Rectificativa', short: 'Rectif.', tone: 'border-red-200 bg-red-50 text-red-700' },
}

/** De las facturas de un ticket o bono, la que vale ahora (ni sustituida ni rectificada) */
export function liveInvoice(invoices = []) {
  const replaced = new Set(invoices.flatMap((i) => [i.substitutes_id, i.rectifies_id]).filter(Boolean))
  return [...invoices].reverse().find((i) => i.kind !== 'rectificativa' && !replaced.has(i.id)) || null
}

/** NIF, NIE o CIF español con su letra de control */
export function validTaxId(raw) {
  const v = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (!/^[A-Z0-9]{9}$/.test(v)) return false
  const L = 'TRWAGMYFPDXBNJZSQVHLCKE'
  if (/^\d{8}[A-Z]$/.test(v)) return L[Number(v.slice(0, 8)) % 23] === v[8]
  if (/^[XYZ]\d{7}[A-Z]$/.test(v)) return L[Number('XYZ'.indexOf(v[0]) + v.slice(1, 8)) % 23] === v[8]
  if (/^[ABCDEFGHJNPQRSUVW]\d{7}[0-9A-J]$/.test(v)) {
    const d = v.slice(1, 8).split('').map(Number)
    const even = d[1] + d[3] + d[5]
    const odd = [d[0], d[2], d[4], d[6]].reduce((t, x) => t + Math.floor((x * 2) / 10) + ((x * 2) % 10), 0)
    const c = (10 - ((even + odd) % 10)) % 10
    return v[8] === String(c) || v[8] === 'JABCDEFGHI'[c]
  }
  return false
}
export const cleanTaxId = (raw) => String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '')

/** Código QR de Hacienda (solo cuando la factura ya se ha enviado con Verifactu) */
export function aeatQrUrl(inv) {
  const d = new Date(inv.issued_at)
  const day = new Intl.DateTimeFormat('es-ES', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Madrid' }).format(d).replace(/\//g, '-')
  const p = new URLSearchParams({ nif: inv.issuer?.nif || '', numserie: inv.code, fecha: day, importe: Number(inv.total).toFixed(2) })
  return `https://www2.agenciatributaria.gob.es/wlpl/TIKE-CONT/ValidarQR?${p}`
}
