import { supabase } from './supabase'

// ── Clínica activa ──────────────────────────
// Viladecans y Sant Celoni son clínicas independientes: todo lo que se lee y se crea
// va a la clínica que está elegida en ese momento.
let activeCenter = null
export const setActiveCenter = (id) => { activeCenter = id || null }
export const getActiveCenter = () => activeCenter
const CENTER_TABLES = new Set(['clients', 'client_categories', 'services', 'products', 'package_types', 'rooms', 'machines',
  'waitlist', 'commission_settlements', 'time_blocks', 'appointments', 'payments', 'cash_closings', 'gift_cards'])
/** Filtra una consulta por la clínica activa */
export const inCenter = (q, column = 'center_id') => (activeCenter ? q.eq(column, activeCenter) : q)

/** Lanza el error de Supabase para que lo recoja la pantalla */
export function ok({ data, error }) {
  if (error) throw error
  return data
}

// ── Configuración ───────────────────────────
export const loadSettings = async () => {
  const [catalogs, centers, rooms, machines, services, staff, staffCenters] = await Promise.all([
    loadCatalogs(),
    supabase.from('centers').select('*').order('name'),
    supabase.from('rooms').select('*').order('sort_order').order('name'),
    supabase.from('machines').select('*').order('name'),
    supabase.from('services').select('*').order('category').order('name'),
    supabase.from('staff').select('*').order('full_name'),
    supabase.from('staff_centers').select('*'),
  ])
  return {
    ...catalogs,
    centers: ok(centers),
    rooms: ok(rooms),
    machines: ok(machines),
    services: ok(services),
    staff: ok(staff),
    staffCenters: ok(staffCenters),
  }
}

export const saveRow = async (table, row) => {
  const { id, ...rest } = row
  if (!id && CENTER_TABLES.has(table) && !rest.center_id && activeCenter) rest.center_id = activeCenter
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
  let query = inCenter(supabase.from('clients').select('*').eq('archived', archived).order('full_name').limit(limit))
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
  let q = inCenter(supabase.from('audit_log').select('*').order('at', { ascending: false }).limit(limit))
  if (table) q = q.eq('table_name', table)
  if (rowId) q = q.eq('row_id', rowId)
  return ok(await q)
}

// ── Catálogos extra (categorías, bonos, productos, plantillas, ajustes) ──
export const loadCatalogs = async () => {
  const [categories, packageTypes, products, serviceProducts, templates, appSettings] = await Promise.all([
    supabase.from('client_categories').select('*').order('sort_order').order('name'),
    supabase.from('package_types').select('*').order('name'),
    supabase.from('products').select('*').order('category').order('name'),
    supabase.from('service_products').select('*'),
    supabase.from('message_templates').select('*').order('name'),
    supabase.from('app_settings').select('*'),
  ])
  return {
    categories: ok(categories),
    packageTypes: ok(packageTypes),
    products: ok(products),
    serviceProducts: ok(serviceProducts),
    templates: ok(templates),
    appSettingsRows: ok(appSettings),
  }
}

export const saveSetting = async (key, value) =>
  ok(await supabase.from('app_settings').upsert({ center_id: activeCenter, key, value, updated_at: new Date().toISOString() }, { onConflict: 'center_id,key' }).select().single())

export const setServiceProducts = async (serviceId, items) => {
  ok(await supabase.from('service_products').delete().eq('service_id', serviceId))
  const rows = items.filter((i) => i.product_id && Number(i.qty) > 0).map((i) => ({ service_id: serviceId, product_id: i.product_id, qty: Number(i.qty) }))
  if (rows.length) ok(await supabase.from('service_products').insert(rows))
}

// ── Expediente y fotos ──────────────────────
export const loadRecords = async (clientId) =>
  ok(await supabase.from('treatment_records').select('*, service:services(name), staff:staff(full_name)').eq('client_id', clientId).order('performed_at', { ascending: false }))

export const loadRecordByAppointment = async (appointmentId) =>
  ok(await supabase.from('treatment_records').select('*').eq('appointment_id', appointmentId).maybeSingle())

export const saveRecord = (row) => saveRow('treatment_records', row)

export const loadPhotos = async (clientId) => {
  const rows = ok(await supabase.from('client_photos').select('*').eq('client_id', clientId).order('taken_at', { ascending: false }))
  if (!rows.length) return []
  const { data } = await supabase.storage.from('fotos').createSignedUrls(rows.map((r) => r.storage_path), 3600)
  const urls = Object.fromEntries((data || []).map((d) => [d.path, d.signedUrl]))
  return rows.map((r) => ({ ...r, url: urls[r.storage_path] }))
}

export const uploadPhoto = async ({ clientId, recordId, file, kind, caption }) => {
  const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '')
  const path = `${clientId}/${crypto.randomUUID()}.${ext}`
  const { error } = await supabase.storage.from('fotos').upload(path, file, { contentType: file.type, upsert: false })
  if (error) throw error
  return ok(await supabase.from('client_photos').insert({ client_id: clientId, record_id: recordId || null, storage_path: path, kind, caption: caption || null }).select().single())
}

export const deletePhoto = async (photo) => {
  await supabase.storage.from('fotos').remove([photo.storage_path])
  ok(await supabase.from('client_photos').delete().eq('id', photo.id))
}

// ── Bonos ───────────────────────────────────
export const loadClientPackages = async (clientId) =>
  ok(await supabase.from('client_packages').select('*, uses:package_uses(id, used_at, appointment_id)').eq('client_id', clientId).order('purchased_at', { ascending: false }))

export const sellPackage = async ({ client, type, centerId, method, price }) => {
  const expires = type.validity_days ? new Date(Date.now() + type.validity_days * 86400e3).toISOString().slice(0, 10) : null
  const pkg = ok(await supabase.from('client_packages').insert({
    client_id: client.id, package_type_id: type.id, name: type.name, service_id: type.service_id,
    sessions_total: type.sessions, price, expires_at: expires,
  }).select().single())
  if (Number(price) > 0) {
    ok(await supabase.from('payments').insert({
      center_id: centerId, client_id: client.id, client_package_id: pkg.id, concept: `Bono: ${type.name}`, amount: Number(price), method,
    }))
  }
  return pkg
}

export const consumePackage = async (clientPackageId, appointmentId) =>
  ok(await supabase.from('package_uses').insert({ client_package_id: clientPackageId, appointment_id: appointmentId || null }).select().single())

export const undoPackageUse = async (useId) => ok(await supabase.from('package_uses').delete().eq('id', useId))

// ── Cobros y caja ───────────────────────────
export const loadPayments = async ({ centerId, from, to, clientId, appointmentId }) => {
  let q = supabase.from('payments').select('*, client:clients(full_name), staff:staff(full_name)').order('paid_at', { ascending: false })
  if (centerId) q = q.eq('center_id', centerId)
  if (from) q = q.gte('paid_at', from.toISOString())
  if (to) q = q.lt('paid_at', to.toISOString())
  if (clientId) q = q.eq('client_id', clientId)
  if (appointmentId) q = q.eq('appointment_id', appointmentId)
  return ok(await q)
}

export const addPayment = async (row) => ok(await supabase.from('payments').insert(row).select().single())

export const loadClosing = async (centerId, day) =>
  ok(await supabase.from('cash_closings').select('*, closer:staff(full_name)').eq('center_id', centerId).eq('day', day).maybeSingle())

export const closeCash = async (row) => ok(await supabase.from('cash_closings').insert(row).select().single())

// ── Comisiones ──────────────────────────────
export const loadCommissions = async ({ from, to, staffId }) => {
  let q = inCenter(supabase.from('commission_entries')
    .select('*, appointment:appointments!inner(center_id, starts_at, client:clients(full_name), service:services(name))')
    .order('earned_at', { ascending: false }), 'appointment.center_id')
  if (from) q = q.gte('earned_at', from.toISOString())
  if (to) q = q.lt('earned_at', to.toISOString())
  if (staffId) q = q.eq('staff_id', staffId)
  return ok(await q)
}

export const loadSettlements = async () =>
  ok(await inCenter(supabase.from('commission_settlements').select('*').order('paid_at', { ascending: false }).limit(100)))

export const settleCommissions = async ({ staffId, entryIds, amount, from, to, notes }) => {
  const s = ok(await supabase.from('commission_settlements').insert({
    center_id: activeCenter, staff_id: staffId, amount, period_from: from, period_to: to, notes: notes || null,
  }).select().single())
  ok(await supabase.from('commission_entries').update({ settlement_id: s.id }).in('id', entryIds).is('settlement_id', null))
  return s
}

// ── Inventario ──────────────────────────────
export const addStockMove = async (row) => ok(await supabase.from('stock_moves').insert(row).select().single())

export const loadStockMoves = async (productId) =>
  ok(await supabase.from('stock_moves').select('*, staff:staff!stock_moves_created_by_fkey(full_name)').eq('product_id', productId).order('created_at', { ascending: false }).limit(50))

// ── Mensajes ────────────────────────────────
export const loadConversations = async () =>
  ok(await inCenter(supabase.from('messages').select('*, client:clients(id, full_name)').order('created_at', { ascending: false }).limit(400)))

// Cifras de WhatsApp de un periodo
export async function loadWaStats({ from, to = new Date() }) {
  const range = (q, col = 'created_at') => q.gte(col, from.toISOString()).lt(col, to.toISOString())
  const safe = async (q) => { try { return ok(await q) } catch { return [] } }
  const [messages, aiBooked, handoffs, confirmed] = await Promise.all([
    safe(range(inCenter(supabase.from('messages').select('kind, status, direction, by_ai, body, appointment_id, channel'))).limit(20000)),
    safe(range(inCenter(supabase.from('appointments').select('id')).eq('source', 'whatsapp').like('notes', '%IA de WhatsApp%')).limit(5000)),
    safe(range(inCenter(supabase.from('wa_conversations').select('id')), 'handoff_at').limit(5000)),
    safe(range(inCenter(supabase.from('appointments').select('id')), 'client_confirmed_at').limit(10000)),
  ])
  return { messages, aiBooked: aiBooked.length, handoffs: handoffs.length, confirmed: confirmed.length }
}

/** Recordatorios de las próximas citas, con su estado */
export async function loadUpcomingReminders({ centerId, from, to }) {
  const appts = ok(await supabase.from('appointments')
    .select('id, starts_at, created_at, status, reminder_sent_at, client_confirmed_at, cancel_reason, client:clients(id, full_name, phone, whatsapp_opt_in), service:services(name)')
    .eq('center_id', centerId).gte('starts_at', from.toISOString()).lt('starts_at', to.toISOString()).order('starts_at').limit(500))
  const ids = appts.map((a) => a.id)
  const msgs = ids.length ? ok(await supabase.from('messages').select('appointment_id, kind, status, direction, body, created_at').in('appointment_id', ids).in('kind', ['reminder', 'reply', 'confirmation']).order('created_at')) : []
  return appts.map((a) => ({ ...a, messages: msgs.filter((m) => m.appointment_id === a.id) }))
}

// Conversaciones de WhatsApp: quién las lleva (la IA o recepción) y cuáles necesitan a una persona
export const loadWaConversations = async () =>
  ok(await inCenter(supabase.from('wa_conversations').select('*').order('updated_at', { ascending: false }).limit(400)))

/** Devolver la conversación a la IA, o quedársela recepción unas horas */
export const setConversationOwner = async (id, owner, hours = 12) =>
  ok(await supabase.from('wa_conversations').update(owner === 'ai'
    ? { needs_human: false, ai_paused_until: null, handoff_reason: null }
    : { needs_human: false, ai_paused_until: new Date(Date.now() + hours * 3600e3).toISOString() }).eq('id', id).select().single())

export const logManualMessage = async ({ clientId, appointmentId, kind, body, phone }) =>
  ok(await supabase.rpc('log_manual_message', { p_client: clientId, p_appointment: appointmentId || null, p_kind: kind, p_body: body, p_phone: phone }))

// ── Inicio y recordatorios ──────────────────
export const loadUpcomingAppointments = async ({ centerId, from, to }) =>
  ok(await supabase.from('appointments')
    .select('*, client:clients(id, full_name, phone, whatsapp_opt_in, birth_date), service:services(id, name, pre_instructions, post_instructions)')
    .eq('center_id', centerId).gte('starts_at', from.toISOString()).lt('starts_at', to.toISOString())
    .neq('status', 'cancelled').order('starts_at'))

export const loadBirthdays = async () =>
  ok(await inCenter(supabase.from('clients').select('id, full_name, phone, birth_date, whatsapp_opt_in').not('birth_date', 'is', null).eq('archived', false)))

export const loadInactiveClients = async (days) => {
  const limit = new Date(Date.now() - days * 86400e3).toISOString()
  return ok(await inCenter(supabase.from('clients').select('id, full_name, phone, last_visit_at, marketing_opt_in, category_id'))
    .eq('archived', false).lt('last_visit_at', limit).order('last_visit_at', { ascending: true }).limit(500))
}

export const loadFutureClientIds = async () => {
  const rows = ok(await inCenter(supabase.from('appointments').select('client_id')).gte('starts_at', new Date().toISOString()).in('status', ['confirmed', 'pending']))
  return new Set(rows.map((r) => r.client_id))
}

export const loadSentToday = async (kinds) => {
  const from = new Date(); from.setHours(0, 0, 0, 0)
  return ok(await inCenter(supabase.from('messages').select('client_id, appointment_id, kind')).in('kind', kinds).eq('direction', 'out').gte('created_at', from.toISOString()))
}

export const loadExpiringPackages = async (days = 30) => {
  const until = new Date(Date.now() + days * 86400e3).toISOString().slice(0, 10)
  return ok(await inCenter(supabase.from('client_packages').select('*, client:clients!inner(full_name, center_id)'), 'client.center_id').eq('status', 'active').lte('expires_at', until).order('expires_at'))
}

export const loadStats = async ({ from, to, centerId }) =>
  ok(await supabase.rpc('stats_for', { p_from: from.toISOString(), p_to: to.toISOString(), p_center: centerId }))

export const loadWaitlist = async () =>
  ok(await inCenter(supabase.from('waitlist').select('*, client:clients(id, full_name, phone), service:services(name)')).eq('status', 'waiting').order('created_at'))

// ── Tickets ─────────────────────────────────
const TICKET_SELECT = '*, lines:ticket_lines(*, staff:staff(full_name), gift_card:gift_cards(*)), payments(id, amount, method, paid_at, gift_card:gift_cards(code)), client:clients(id, full_name, phone), author:staff!tickets_created_by_fkey(full_name), invoices(id, code, kind, total, issued_at, substitutes_id, rectifies_id)'

export const createTicket = async (payload) => ok(await supabase.rpc('create_ticket', { p: payload }))
export const payTicket = async (ticketId, payment) => ok(await supabase.rpc('ticket_add_payment', { p_ticket: ticketId, p_pay: payment }))
export const voidTicket = async (ticketId, reason) => ok(await supabase.rpc('void_ticket', { p_ticket: ticketId, p_reason: reason }))
export const saveTicketNotes = async (id, notes) => ok(await supabase.from('tickets').update({ notes }).eq('id', id).select('id').single())

export const loadTicket = async (id) => ok(await supabase.from('tickets').select(TICKET_SELECT).eq('id', id).single())

export const loadClientTickets = async (clientId) =>
  ok(await supabase.from('tickets').select(TICKET_SELECT).eq('client_id', clientId).order('created_at', { ascending: false }).limit(200))

// ── Anotaciones ─────────────────────────────
export const loadNotes = async (clientId) =>
  ok(await supabase.from('client_notes').select('*, author:staff(full_name)').eq('client_id', clientId)
    .order('pinned', { ascending: false }).order('created_at', { ascending: false }))
export const saveNote = (row) => saveRow('client_notes', row)
export const deleteNote = (id) => deleteRow('client_notes', id)

// ── Tarjetas regalo ─────────────────────────
const GIFT_SELECT = '*, buyer:clients!gift_cards_buyer_client_id_fkey(id, full_name)'

export const findGiftCard = async (code) =>
  ok(await inCenter(supabase.from('gift_cards').select(GIFT_SELECT)).eq('code', code).maybeSingle())

export const loadGiftCards = async ({ q, status } = {}) => {
  let query = inCenter(supabase.from('gift_cards').select(GIFT_SELECT).order('issued_at', { ascending: false }).limit(300))
  if (status && status !== 'todas' && status !== 'caducada') query = query.eq('status', status)
  if (status === 'caducada') query = query.eq('status', 'activa').lt('expires_at', new Date().toISOString().slice(0, 10))
  const term = q?.trim().replace(/[%,()]/g, ' ')
  if (term) query = query.or(`code.ilike.%${term.replace(/\s/g, '')}%,beneficiary_name.ilike.%${term}%`)
  return ok(await query)
}

export const loadGiftCardMoves = async (cardId) =>
  ok(await supabase.from('gift_card_moves').select('*, ticket:tickets(number)').eq('gift_card_id', cardId).order('created_at', { ascending: false }))

export const updateGiftCard = async (id, changes) => ok(await supabase.from('gift_cards').update(changes).eq('id', id).select(GIFT_SELECT).single())

// ── Equipo por clínica ──────────────────────
export const setStaffCenters = async (staffId, wanted, manageable) => {
  const current = new Set(ok(await supabase.from('staff_centers').select('center_id').eq('staff_id', staffId)).map((r) => r.center_id))
  for (const c of manageable) {
    if (wanted.includes(c) && !current.has(c)) ok(await supabase.from('staff_centers').insert({ staff_id: staffId, center_id: c }))
    if (!wanted.includes(c) && current.has(c)) ok(await supabase.from('staff_centers').delete().eq('staff_id', staffId).eq('center_id', c))
  }
}
