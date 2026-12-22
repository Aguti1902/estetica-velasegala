// Presupuestos de la ficha
import { ok } from './data'
import { supabase } from './supabase'
import { splitInstallments } from './quoteRules'

export { splitInstallments }

export const loadQuotes = async (clientId) => ok(await supabase.from('quotes').select('*').eq('client_id', clientId).order('created_at', { ascending: false }))
export const saveQuote = async (row) => {
  const { id, ...rest } = row
  return id
    ? ok(await supabase.from('quotes').update(rest).eq('id', id).select().single())
    : ok(await supabase.from('quotes').insert(rest).select().single())
}
export const deleteQuote = async (id) => ok(await supabase.from('quotes').delete().eq('id', id))
export const acceptQuote = async (id, signature, name) => ok(await supabase.rpc('accept_quote', { p_quote: id, p_signature: signature, p_name: name }))
