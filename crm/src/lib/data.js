import { supabase } from './supabase'

/** Lanza el error de Supabase para que lo recoja la pantalla */
function ok({ data, error }) {
  if (error) throw error
  return data
}

// ── Configuración ───────────────────────────
export const loadSettings = async () => {
  const [centers, rooms, machines, services, staff] = await Promise.all([
    supabase.from('centers').select('*').order('name'),
    supabase.from('rooms').select('*').order('sort_order').order('name'),
    supabase.from('machines').select('*').order('name'),
    supabase.from('services').select('*').order('category').order('name'),
    supabase.from('staff').select('*').order('full_name'),
  ])
  return {
    centers: ok(centers),
    rooms: ok(rooms),
    machines: ok(machines),
    services: ok(services),
    staff: ok(staff),
  }
}

export const saveRow = async (table, row) => {
  const { id, ...rest } = row
  if (id) return ok(await supabase.from(table).update(rest).eq('id', id).select().single())
  return ok(await supabase.from(table).insert(rest).select().single())
}

export const deleteRow = async (table, id) => ok(await supabase.from(table).delete().eq('id', id))

// ── Citas ───────────────────────────────────
const APPT_SELECT = '*, client:clients(id, full_name, phone), service:services(id, name, color)'

export const loadAppointments = async ({ centerId, from, to }) =>
  ok(
    await supabase
      .from('appointments')
      .select(APPT_SELECT)
      .eq('center_id', centerId)
      .gte('starts_at', from.toISOString())
      .lt('starts_at', to.toISOString())
      .order('starts_at'),
  )

export const loadBlocks = async ({ centerId, from, to }) =>
  ok(
    await supabase
      .from('time_blocks')
      .select('*')
      .eq('center_id', centerId)
      .lt('starts_at', to.toISOString())
      .gt('ends_at', from.toISOString()),
  )

export const saveAppointment = (row) => saveRow('appointments', row)

export const setAppointmentStatus = async (id, status, cancel_reason) =>
  ok(
    await supabase
      .from('appointments')
      .update({ status, ...(cancel_reason !== undefined ? { cancel_reason } : {}) })
      .eq('id', id)
      .select()
      .single(),
  )

export const loadClientAppointments = async (clientId) =>
  ok(
    await supabase
      .from('appointments')
      .select('*, service:services(name), staff:staff(full_name)')
      .eq('client_id', clientId)
      .order('starts_at', { ascending: false }),
  )

// ── Clientas ────────────────────────────────
export const searchClients = async (q, { limit = 50, archived = false } = {}) => {
  let query = supabase.from('clients').select('*').eq('archived', archived).order('full_name').limit(limit)
  const term = q?.trim()
  if (term) {
    const safe = term.replace(/[%,()]/g, ' ')
    query = query.or(`full_name.ilike.%${safe}%,phone.ilike.%${safe.replace(/\s/g, '')}%,email.ilike.%${safe}%`)
  }
  return ok(await query)
}

export const loadClient = async (id) => ok(await supabase.from('clients').select('*').eq('id', id).single())

export const saveClient = (row) => saveRow('clients', row)

export const loadHealth = async (clientId) =>
  ok(await supabase.from('client_health').select('*').eq('client_id', clientId).maybeSingle())

export const saveHealth = async (row) =>
  ok(await supabase.from('client_health').upsert(row, { onConflict: 'client_id' }).select().single())

export const loadMessages = async (clientId) =>
  ok(
    await supabase
      .from('messages')
      .select('*')
      .eq('client_id', clientId)
      .order('created_at', { ascending: false })
      .limit(50),
  )

// ── Bloqueos ────────────────────────────────
export const saveBlock = (row) => saveRow('time_blocks', row)
export const deleteBlock = (id) => deleteRow('time_blocks', id)

// ── Registro de cambios ─────────────────────
export const loadAudit = async ({ table, rowId, limit = 100 } = {}) => {
  let q = supabase.from('audit_log').select('*').order('at', { ascending: false }).limit(limit)
  if (table) q = q.eq('table_name', table)
  if (rowId) q = q.eq('row_id', rowId)
  return ok(await q)
}
