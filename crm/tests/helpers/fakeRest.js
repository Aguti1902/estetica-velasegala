// Base de datos simulada con los filtros de PostgREST que usa el servidor
export function makeFakeRest(db, { embeds = {} } = {}) {
  let n = 0
  const matches = (row, key, expr) => {
    const [op, ...rest] = expr.split('.')
    const raw = decodeURIComponent(rest.join('.'))
    const v = key.includes('.') ? key.split('.').reduce((o, k) => o?.[k], row) : row[key]
    switch (op) {
      case 'eq': return String(v) === raw
      case 'neq': return String(v) !== raw
      case 'is': return raw === 'null' ? v == null : String(v) === raw
      case 'gt': return v != null && String(v) > raw
      case 'gte': return v != null && String(v) >= raw
      case 'lt': return v != null && String(v) < raw
      case 'lte': return v != null && String(v) <= raw
      case 'in': return raw.replace(/^\(|\)$/g, '').split(',').includes(String(v))
      case 'not': return !matches(row, key, rest.join('.'))
      default: return true
    }
  }
  const orMatch = (row, expr) => decodeURIComponent(expr).replace(/^\(|\)$/g, '').split(',').some((part) => {
    const [col, op, ...val] = part.split('.')
    const v = String(row[col] ?? '').toLowerCase()
    const needle = val.join('.').replace(/\*/g, '').toLowerCase()
    return op === 'ilike' ? v.includes(needle) : matches(row, col, `${op}.${val.join('.')}`)
  })
  const query = (table, qs) => {
    const params = new URLSearchParams(qs)
    let rows = (db[table] || []).map((r) => {
      const out = { ...r }
      for (const [name, fn] of Object.entries(embeds[table] || {})) out[name] = fn(r, db)
      return out
    })
    for (const [k, v] of params) {
      if (['select', 'order', 'limit'].includes(k)) continue
      rows = rows.filter((r) => (k === 'or' ? orMatch(r, v) : matches(r, k, v)))
    }
    const order = params.get('order')
    if (order) { const [col, dir] = order.split(',')[0].split('.'); rows = [...rows].sort((a, b) => (String(a[col]) < String(b[col]) ? -1 : 1) * (dir === 'desc' ? -1 : 1)) }
    const limit = Number(params.get('limit'))
    return limit ? rows.slice(0, limit) : rows
  }
  const api = {
    calls: [],
    select: async (table, qs) => { api.calls.push(['select', table]); return query(table, qs) },
    insert: async (table, row) => { api.calls.push(['insert', table]); const r = { id: `${table}-${++n}`, created_at: new Date().toISOString(), ...row }; (db[table] ||= []).push(r); return [r] },
    update: async (table, filter, patch) => {
      api.calls.push(['update', table])
      const rows = query(table, filter)
      for (const r of rows) Object.assign(db[table].find((x) => x.id === r.id), patch)
      return rows.map((r) => db[table].find((x) => x.id === r.id))
    },
    rpc: async (fn, args) => { api.calls.push(['rpc', fn, args]); return { ingresos: 1234.5 } },
    query,
  }
  return api
}
