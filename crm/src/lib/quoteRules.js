/** Reparte un total en plazos mensuales iguales; el último ajusta los céntimos */
export function splitInstallments(total, count, firstDue) {
  const n = Math.max(1, Math.floor(Number(count) || 1))
  const cents = Math.round(Number(total || 0) * 100)
  const each = Math.floor(cents / n)
  const [y, m, d] = String(firstDue || '').split('-').map(Number)
  return Array.from({ length: n }, (_, i) => {
    const due = y ? new Date(Date.UTC(y, m - 1 + i, 1)) : null
    if (due) due.setUTCDate(Math.min(d, new Date(Date.UTC(y, m + i, 0)).getUTCDate()))
    return { due: due ? due.toISOString().slice(0, 10) : null, amount: (i === n - 1 ? cents - each * (n - 1) : each) / 100 }
  })
}
