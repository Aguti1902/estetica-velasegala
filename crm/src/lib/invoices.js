// Facturación: lectura y acciones. Las facturas solo se crean en la base de datos (numeración y huella).
import { inCenter, ok } from './data'
import { supabase } from './supabase'

export * from './invoiceRules'

const SELECT = '*, client:clients(id, full_name), rectifies:invoices!invoices_rectifies_id_fkey(id, code, issued_at), substitutes:invoices!invoices_substitutes_id_fkey(id, code, issued_at)'

export const loadInvoices = async ({ from, to, kind } = {}) => {
  let q = inCenter(supabase.from('invoices').select(SELECT))
  if (from) q = q.gte('issued_at', from.toISOString())
  if (to) q = q.lt('issued_at', to.toISOString())
  if (kind) q = q.eq('kind', kind)
  return ok(await q.order('seq', { ascending: false }).limit(5000))
}

export const loadInvoice = async (id) => ok(await supabase.from('invoices').select(SELECT).eq('id', id).single())

export const loadTicketInvoices = async ({ ticketId, packageId }) => {
  let q = supabase.from('invoices').select('id, code, kind, total, issued_at, substitutes_id, rectifies_id')
  q = ticketId ? q.eq('ticket_id', ticketId) : q.eq('client_package_id', packageId)
  return ok(await q.order('seq'))
}

export const invoiceFull = async ({ ticketId = null, packageId = null, customer }) =>
  ok(await supabase.rpc('invoice_full', { p_ticket: ticketId, p_package: packageId, p_customer: customer }))
export const invoiceSimplified = async (ticketId) => ok(await supabase.rpc('invoice_simplified', { p_ticket: ticketId }))
export const invoiceRectify = async (invoiceId, reason) => ok(await supabase.rpc('invoice_rectify', { p_invoice: invoiceId, p_reason: reason }))

// ── Empresas que facturan ──
export const loadBillingEntities = async () => ok(await supabase.from('billing_entities').select('*').order('legal_name'))
export const saveBillingEntity = async (row) => {
  const { id, ...rest } = row
  return id
    ? ok(await supabase.from('billing_entities').update(rest).eq('id', id).select().single())
    : ok(await supabase.from('billing_entities').insert(rest).select().single())
}
export const setCenterEntity = async (centerId, entityId) => ok(await supabase.from('centers').update({ billing_entity_id: entityId }).eq('id', centerId).select('id').single())
export const loadSeries = async (entityId) => ok(await supabase.from('invoice_series').select('*').eq('entity_id', entityId).order('year', { ascending: false }))
export const startSeries = async ({ entityId, code, year, next }) =>
  ok(await supabase.rpc('invoice_series_start', { p_entity: entityId, p_code: code, p_year: year, p_next: next }))
