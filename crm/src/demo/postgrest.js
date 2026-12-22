/**
 * Versión de prueba: imita la API de Supabase (PostgREST) sobre una base de datos PostgreSQL
 * que vive dentro del navegador (PGlite). Cada petición se ejecuta con el rol «authenticated»
 * y el usuario conectado, así que se aplican los mismos permisos (RLS) que en el CRM real.
 *
 * Cubre lo que usa el CRM: select con tablas relacionadas (embeds), filtros, orden, límite,
 * insert/upsert/update/delete con «return=representation», una sola fila y funciones (rpc).
 */

// ── Metadatos de la base de datos (claves ajenas, tipos de columna, claves primarias) ──
let META = null
export async function loadMeta(db) {
  const fks = (await db.query(`
    select c.conname as name, t.relname as tbl, ft.relname as ftbl,
           (select array_agg(a.attname order by k.ord) from unnest(c.conkey) with ordinality k(n, ord) join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.n) as cols,
           (select array_agg(a.attname order by k.ord) from unnest(c.confkey) with ordinality k(n, ord) join pg_attribute a on a.attrelid = c.confrelid and a.attnum = k.n) as fcols
      from pg_constraint c
      join pg_class t on t.oid = c.conrelid join pg_namespace n on n.oid = t.relnamespace
      join pg_class ft on ft.oid = c.confrelid
     where c.contype = 'f' and n.nspname = 'public'`)).rows
  const cols = (await db.query(`
    select c.relname as tbl, a.attname as col, format_type(a.atttypid, a.atttypmod) as type
      from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and a.attnum > 0 and not a.attisdropped and c.relkind in ('r','v')`)).rows
  const pks = (await db.query(`
    select c.relname as tbl, array_agg(a.attname order by a.attnum) as cols
      from pg_index i join pg_class c on c.oid = i.indrelid join pg_namespace n on n.oid = c.relnamespace
      join pg_attribute a on a.attrelid = c.oid and a.attnum = any(i.indkey)
     where i.indisprimary and n.nspname = 'public' group by c.relname`)).rows
  const types = {}
  for (const r of cols) (types[r.tbl] ||= {})[r.col] = r.type
  META = { fks, types, pks: Object.fromEntries(pks.map((r) => [r.tbl, r.cols])) }
  return META
}

const q = (id) => `"${String(id).replace(/"/g, '""')}"`

class RestError extends Error {
  constructor(status, message, code = 'PGRST100', extra = {}) {
    super(message); this.status = status; this.code = code; Object.assign(this, extra)
  }
}

// ── Lectura del parámetro select ──
function splitTop(s) {
  const out = []; let depth = 0; let cur = ''
  for (const ch of s) {
    if (ch === '(') depth++
    if (ch === ')') depth--
    if (ch === ',' && depth === 0) { out.push(cur); cur = '' } else cur += ch
  }
  if (cur.trim()) out.push(cur)
  return out.map((x) => x.trim()).filter(Boolean)
}

export function parseSelect(sel) {
  return splitTop(sel || '*').map((item) => {
    const open = item.indexOf('(')
    if (open === -1) {
      const [alias, col] = item.includes(':') ? item.split(':') : [null, item]
      return { kind: 'col', col: col.trim().split('::')[0], alias: alias?.trim() || null }
    }
    let head = item.slice(0, open).trim()
    const inner = item.slice(open + 1, item.lastIndexOf(')'))
    let alias = null
    if (head.includes(':')) [alias, head] = head.split(':').map((x) => x.trim())
    const [rel, ...hints] = head.split('!')
    const innerJoin = hints.includes('inner')
    const fkHint = hints.find((h) => h !== 'inner' && h !== 'left') || null
    return { kind: 'embed', rel, alias: alias || rel, inner: innerJoin, fkHint, items: parseSelect(inner) }
  })
}

function findRelation(from, rel, fkHint) {
  const fks = META.fks
  let cands
  if (fkHint) cands = fks.filter((f) => f.name === fkHint && ((f.tbl === from && f.ftbl === rel) || (f.tbl === rel && f.ftbl === from)))
  else {
    const m2o = fks.filter((f) => f.tbl === from && f.ftbl === rel)
    const o2m = fks.filter((f) => f.tbl === rel && f.ftbl === from)
    cands = m2o.length ? m2o : o2m
  }
  if (!cands.length) throw new RestError(400, `No hay relación entre ${from} y ${rel}`, 'PGRST200')
  const f = cands[0]
  return f.tbl === from && f.ftbl === rel
    ? { type: 'm2o', on: (a, b) => f.cols.map((c, i) => `${b}.${q(f.fcols[i])} = ${a}.${q(c)}`).join(' and ') }
    : { type: 'o2m', on: (a, b) => f.cols.map((c, i) => `${b}.${q(c)} = ${a}.${q(f.fcols[i])}`).join(' and ') }
}

// ── Filtros ──
function castFor(tbl, col) {
  const t = META.types[tbl]?.[col]
  if (!t) throw new RestError(400, `La columna ${col} no existe en ${tbl}`, '42703')
  return t
}

function parseInList(v) {
  const inner = v.replace(/^\(/, '').replace(/\)$/, '')
  const out = []; let cur = ''; let quoted = false
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i]
    if (ch === '"') { quoted = !quoted; continue }
    if (ch === '\\' && quoted) { cur += inner[++i]; continue }
    if (ch === ',' && !quoted) { out.push(cur); cur = ''; continue }
    cur += ch
  }
  out.push(cur)
  return out
}

/** Una condición «col=op.valor» → SQL */
function condition(alias, tbl, col, expr, params) {
  let negate = false
  let e = expr
  if (e.startsWith('not.')) { negate = true; e = e.slice(4) }
  const dot = e.indexOf('.')
  const op = e.slice(0, dot)
  const val = e.slice(dot + 1)
  const type = castFor(tbl, col)
  const ref = `${alias}.${q(col)}`
  const p = (v) => { params.push(v); return `$${params.length}::${type}` }
  let sql
  switch (op) {
    case 'eq': sql = `${ref} = ${p(val)}`; break
    case 'neq': sql = `${ref} <> ${p(val)}`; break
    case 'gt': sql = `${ref} > ${p(val)}`; break
    case 'gte': sql = `${ref} >= ${p(val)}`; break
    case 'lt': sql = `${ref} < ${p(val)}`; break
    case 'lte': sql = `${ref} <= ${p(val)}`; break
    case 'like': params.push(val.replace(/\*/g, '%')); sql = `${ref}::text like $${params.length}`; break
    case 'ilike': params.push(val.replace(/\*/g, '%')); sql = `${ref}::text ilike $${params.length}`; break
    case 'is': {
      const v = val.toLowerCase()
      if (!['null', 'true', 'false', 'unknown'].includes(v)) throw new RestError(400, 'Valor no válido para is')
      sql = `${ref} is ${v}`; break
    }
    case 'in': {
      const list = parseInList(val)
      sql = list.length ? `${ref} in (${list.map((x) => p(x)).join(', ')})` : 'false'
      break
    }
    default: throw new RestError(400, `Operador no soportado: ${op}`)
  }
  return negate ? `not (${sql})` : sql
}

/** or=(a.eq.1,b.ilike.%x%) */
function orCondition(alias, tbl, expr, params) {
  const inner = expr.replace(/^\(/, '').replace(/\)$/, '')
  const parts = splitTop(inner)
  return `(${parts.map((part) => {
    if (part.startsWith('and(')) return andCondition(alias, tbl, part.slice(3), params)
    if (part.startsWith('or(')) return orCondition(alias, tbl, part.slice(2), params)
    const dot = part.indexOf('.')
    return condition(alias, tbl, part.slice(0, dot), part.slice(dot + 1), params)
  }).join(' or ')})`
}
function andCondition(alias, tbl, expr, params) {
  const inner = expr.replace(/^\(/, '').replace(/\)$/, '')
  return `(${splitTop(inner).map((part) => {
    const dot = part.indexOf('.')
    return condition(alias, tbl, part.slice(0, dot), part.slice(dot + 1), params)
  }).join(' and ')})`
}

const RESERVED = new Set(['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'])

/** Reparte los filtros por ruta: '' = tabla principal, 'client' = embed «client»… */
function groupFilters(searchParams) {
  const groups = {}
  for (const [key, value] of searchParams.entries()) {
    if (RESERVED.has(key) || key.endsWith('.order') || key.endsWith('.limit')) continue
    let path = ''; let col = key
    if (key === 'or' || key === 'and') { col = key } else if (key.includes('.')) {
      const i = key.lastIndexOf('.'); path = key.slice(0, i); col = key.slice(i + 1)
    } else if (key.endsWith('.or')) { path = key.slice(0, -3); col = 'or' }
    ;(groups[path] ||= []).push([col, value])
  }
  return groups
}

function whereFor(alias, tbl, filters, params) {
  return (filters || []).map(([col, value]) => {
    if (col === 'or') return orCondition(alias, tbl, value, params)
    if (col === 'and') return andCondition(alias, tbl, value, params)
    return condition(alias, tbl, col, value, params)
  })
}

function orderSql(alias, tbl, order) {
  if (!order) return ''
  const parts = order.split(',').map((o) => {
    const [col, ...mods] = o.split('.')
    castFor(tbl, col)
    let s = `${alias}.${q(col)}`
    if (mods.includes('desc')) s += ' desc'
    if (mods.includes('nullsfirst')) s += ' nulls first'
    if (mods.includes('nullslast')) s += ' nulls last'
    return s
  })
  return parts.length ? ` order by ${parts.join(', ')}` : ''
}

// ── Construye el SELECT con tablas relacionadas ──
let aliasN = 0
function selectList(alias, tbl, items, filterGroups, path, params, innerConds) {
  const out = []
  for (const it of items) {
    if (it.kind === 'col') {
      if (it.col === '*') { out.push(`${alias}.*`); continue }
      castFor(tbl, it.col)
      out.push(`${alias}.${q(it.col)} as ${q(it.alias || it.col)}`)
      continue
    }
    const rel = findRelation(tbl, it.rel, it.fkHint)
    const sub = `t${++aliasN}`
    const subPath = path ? `${path}.${it.alias}` : it.alias
    const conds = [rel.on(alias, sub), ...whereFor(sub, it.rel, filterGroups[subPath], params)]
    const innerList = selectList(sub, it.rel, it.items, filterGroups, subPath, params, [])
    const body = `select ${innerList.join(', ')} from public.${q(it.rel)} ${sub} where ${conds.join(' and ')}`
    const expr = rel.type === 'm2o'
      ? `(select row_to_json(e) from (${body} limit 1) e)`
      : `(select coalesce(json_agg(row_to_json(e)), '[]'::json) from (${body}) e)`
    out.push(`${expr} as ${q(it.alias)}`)
    if (it.inner) innerConds.push(rel.type === 'm2o' ? `${expr} is not null` : `json_array_length(${expr}) > 0`)
  }
  return out
}

function buildSelect(tbl, searchParams, params, extraWhere = []) {
  aliasN = 0
  const items = parseSelect(searchParams.get('select') || '*')
  const groups = groupFilters(searchParams)
  const innerConds = []
  const list = selectList('t0', tbl, items, groups, '', params, innerConds)
  const where = [...extraWhere, ...whereFor('t0', tbl, groups[''], params), ...innerConds]
  let sql = `select ${list.join(', ')} from public.${q(tbl)} t0`
  if (where.length) sql += ` where ${where.join(' and ')}`
  sql += orderSql('t0', tbl, searchParams.get('order'))
  const limit = Number(searchParams.get('limit'))
  const offset = Number(searchParams.get('offset'))
  if (limit > 0) sql += ` limit ${Math.floor(limit)}`
  if (offset > 0) sql += ` offset ${Math.floor(offset)}`
  return `select row_to_json(r) as r from (${sql}) r`
}

// ── Valores para insertar o actualizar ──
function valueSql(tbl, col, v, params) {
  const type = castFor(tbl, col)
  if (v === null || v === undefined) return 'null'
  let s
  if (type.endsWith('[]')) {
    s = `{${(v || []).map((x) => `"${String(x).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`).join(',')}}`
  } else if (type === 'json' || type === 'jsonb') s = JSON.stringify(v)
  else if (typeof v === 'object') s = JSON.stringify(v)
  else s = String(v)
  params.push(s)
  return `$${params.length}::${type}`
}

async function selectRows(tx, sql, params) {
  const res = await tx.query(sql, params)
  return res.rows.map((r) => r.r)
}

/** Devuelve las filas pedidas tras escribir, con sus tablas relacionadas si las hay */
async function representation(tx, tbl, rows, searchParams) {
  const sel = searchParams.get('select')
  if (!sel || sel === '*' || !rows.length) return rows
  const pk = META.pks[tbl] || ['id']
  const params = []
  const conds = rows.map((row) => `(${pk.map((c) => `t0.${q(c)} = ${valueSql(tbl, c, row[c], params)}`).join(' and ')})`)
  const sp = new URLSearchParams(); sp.set('select', sel)
  return selectRows(tx, buildSelect(tbl, sp, params, [`(${conds.join(' or ')})`]), params)
}

// ── Petición completa ──
export async function handleRest(tx, { method, table, searchParams, headers, body }) {
  if (!META.types[table]) throw new RestError(404, `La tabla ${table} no existe`, '42P01')
  const prefer = (headers.get('prefer') || '').toLowerCase()
  const wantsObject = (headers.get('accept') || '').includes('vnd.pgrst.object')
  let rows

  if (method === 'GET' || method === 'HEAD') {
    const params = []
    rows = await selectRows(tx, buildSelect(table, searchParams, params), params)
  } else if (method === 'POST') {
    const list = Array.isArray(body) ? body : [body]
    if (!list.length) return { status: 201, body: [] }
    const cols = [...new Set(list.flatMap((r) => Object.keys(r)))]
    const params = []
    const values = list.map((r) => `(${cols.map((c) => (c in r ? valueSql(table, c, r[c], params) : 'default')).join(', ')})`)
    let sql = `insert into public.${q(table)} (${cols.map(q).join(', ')}) values ${values.join(', ')}`
    if (prefer.includes('resolution=merge-duplicates') || prefer.includes('resolution=ignore-duplicates')) {
      const conflict = (searchParams.get('on_conflict') || (META.pks[table] || ['id']).join(',')).split(',').map((c) => c.trim())
      const updatable = cols.filter((c) => !conflict.includes(c))
      sql += ` on conflict (${conflict.map(q).join(', ')}) do ${prefer.includes('ignore-duplicates') || !updatable.length ? 'nothing' : `update set ${updatable.map((c) => `${q(c)} = excluded.${q(c)}`).join(', ')}`}`
    }
    sql += ' returning row_to_json(' + q(table) + '.*) as r'
    rows = await selectRows(tx, sql, params)
    rows = await representation(tx, table, rows, searchParams)
  } else if (method === 'PATCH') {
    const params = []
    const sets = Object.entries(body || {}).map(([c, v]) => `${q(c)} = ${valueSql(table, c, v, params)}`)
    const where = whereFor('t0', table, groupFilters(searchParams)[''], params)
    if (!sets.length) return { status: 204, body: null }
    const sql = `update public.${q(table)} t0 set ${sets.join(', ')}${where.length ? ` where ${where.join(' and ')}` : ''} returning row_to_json(t0.*) as r`
    rows = await selectRows(tx, sql, params)
    rows = await representation(tx, table, rows, searchParams)
  } else if (method === 'DELETE') {
    const params = []
    const where = whereFor('t0', table, groupFilters(searchParams)[''], params)
    const sql = `delete from public.${q(table)} t0${where.length ? ` where ${where.join(' and ')}` : ''} returning row_to_json(t0.*) as r`
    rows = await selectRows(tx, sql, params)
  } else {
    throw new RestError(405, 'Método no permitido')
  }

  const status = method === 'POST' ? 201 : 200
  if (method !== 'GET' && !prefer.includes('return=representation')) return { status: method === 'POST' ? 201 : 204, body: null }
  if (wantsObject) {
    if (rows.length !== 1) throw new RestError(406, rows.length ? 'Se esperaba una sola fila' : 'No se ha encontrado la fila', 'PGRST116', { details: `The result contains ${rows.length} rows` })
    return { status, body: rows[0] }
  }
  return { status, body: rows }
}

/** POST /rest/v1/rpc/<función> con argumentos por nombre */
export async function handleRpc(tx, fn, args) {
  if (!/^[a-z_][a-z0-9_]*$/.test(fn)) throw new RestError(404, 'Función no válida')
  const params = []
  const named = Object.entries(args || {}).map(([k, v]) => {
    if (!/^[a-z_][a-z0-9_]*$/.test(k)) throw new RestError(400, 'Argumento no válido')
    params.push(v === null || v === undefined ? null : typeof v === 'object' ? JSON.stringify(v) : String(v))
    return `${q(k)} => $${params.length}`
  })
  // Para que PostgreSQL sepa el tipo de cada argumento, lo toma de la propia función
  const sig = (await tx.query(`
    select p.proargnames as names, array(select format_type(t, null) from unnest(p.proargtypes) t) as types, format_type(p.prorettype, null) as ret, p.proretset as many
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.proname = $1 and p.proargnames @> $2::text[]
     order by p.pronargs limit 1`, [fn, `{${Object.keys(args || {}).join(',')}}`])).rows[0]
  if (!sig) throw new RestError(404, `La función ${fn} no existe`, 'PGRST202')
  const typed = Object.keys(args || {}).map((k, i) => {
    const t = sig.types[sig.names.indexOf(k)]
    // Una lista para un argumento de tipo array (uuid[], text[]…) va como array de PostgreSQL, igual que en PostgREST
    const v = args[k]
    if (t.endsWith('[]') && Array.isArray(v)) params[i] = `{${v.map((x) => `"${String(x).replace(/(["\\])/g, '\\$1')}"`).join(',')}}`
    return `${q(k)} => $${i + 1}::${t}`
  })
  const call = `public.${q(fn)}(${typed.join(', ') || named.join(', ')})`
  // Las funciones que devuelven varias filas (setof / table) dan una lista, como en PostgREST
  if (sig.many) return { status: 200, body: (await tx.query(`select coalesce(json_agg(x), '[]'::json) as r from ${call} x`, params)).rows[0].r }
  const res = await tx.query(`select ${sig.ret === 'void' ? '' : 'to_json('}${call}${sig.ret === 'void' ? '' : ')'} as r`, params)
  return { status: 200, body: sig.ret === 'void' ? null : res.rows[0]?.r ?? null }
}

/** Error de PostgreSQL → respuesta como la de PostgREST */
export function errorResponse(err) {
  if (err instanceof RestError) return { status: err.status, body: { code: err.code, message: err.message, details: err.details || null, hint: null } }
  const code = err.code || 'XX000'
  const status = code === '42501' ? 403
    : ['23505', '23503', '23P01', '23514', '23502', 'P0001', '22P02', '22007', '22008'].includes(code) ? 400
      : code === '42P01' || code === '42883' ? 404 : 400
  return { status, body: { code, message: err.message, details: err.detail || null, hint: err.hint || null } }
}

export { RestError }
