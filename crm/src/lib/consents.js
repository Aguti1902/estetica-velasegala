// Consentimientos informados: plantillas por clínica y firmas de las clientas
import { inCenter, ok } from './data'
import { supabase } from './supabase'

export const loadConsentTemplates = async () => ok(await inCenter(supabase.from('consent_templates').select('*')).order('title'))
export const saveConsentTemplate = async (row) => {
  const { id, ...rest } = row
  return id
    ? ok(await supabase.from('consent_templates').update(rest).eq('id', id).select().single())
    : ok(await supabase.from('consent_templates').insert(rest).select().single())
}
export const loadClientConsents = async (clientId) =>
  ok(await supabase.from('client_consents').select('*, witness:staff(full_name)').eq('client_id', clientId).order('signed_at', { ascending: false }))
export const signConsent = async ({ clientId, templateId, signature, name, appointmentId = null }) =>
  ok(await supabase.rpc('sign_consent', { p_client: clientId, p_template: templateId, p_signature: signature, p_signed_name: name, p_appointment: appointmentId }))
export const revokeConsent = async (id, reason) => ok(await supabase.rpc('revoke_consent', { p_consent: id, p_reason: reason }))
export const missingConsents = async (clientId, serviceId) => {
  if (!clientId || !serviceId) return []
  const r = ok(await supabase.rpc('missing_consents', { p_client: clientId, p_service: serviceId }))
  return Array.isArray(r) ? r : r ? [r] : []
}
