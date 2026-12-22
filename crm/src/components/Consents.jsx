import { FileSignature, Printer, ShieldCheck, ShieldOff } from 'lucide-react'
import { useEffect, useState } from 'react'
import BrandMark from './BrandMark'
import SignaturePad from './SignaturePad'
import { usePrint } from './Printable'
import { Empty, ErrorBox, Field, Modal, Spinner } from './ui'
import { loadClientConsents, loadConsentTemplates, revokeConsent, signConsent } from '../lib/consents'
import { friendlyError } from '../lib/errors'
import { fmtDateTime } from '../lib/format'
import { useSettings } from '../lib/settings'

/** El consentimiento firmado, tal y como se imprime */
export function ConsentDocument({ consent: c, clientName }) {
  const s = useSettings()
  return (
    <article className="mx-auto max-w-[720px] bg-white p-2 text-[13.5px] leading-relaxed text-ink">
      <header className="flex items-start justify-between gap-4 border-b border-ink pb-4">
        <BrandMark variant="black" height={32} />
        <p className="text-right text-xs text-muted">{[s.center?.name, s.center?.address, s.center?.phone].filter(Boolean).join(' · ')}</p>
      </header>
      <h2 className="mt-5 text-lg font-semibold">{c.title}</h2>
      <p className="text-xs text-muted">Clienta: {clientName} · Versión {c.template_version}</p>
      <div className="mt-4 whitespace-pre-line">{c.body}</div>
      <div className="mt-6 flex items-end justify-between gap-6 border-t border-line pt-4">
        <div>
          <img src={c.signature} alt={`Firma de ${c.signed_name}`} className="h-24 w-auto" />
          <p className="font-medium">{c.signed_name}</p>
          <p className="text-xs text-muted">Firmado el {fmtDateTime(c.signed_at)}{c.witness?.full_name ? ` ante ${c.witness.full_name}` : ''}</p>
        </div>
        {c.revoked_at && <p className="max-w-[45%] rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">Revocado el {fmtDateTime(c.revoked_at)}: {c.revoke_reason}</p>}
      </div>
    </article>
  )
}

/**
 * Firmar un consentimiento. Se puede pasar la tablet o el móvil a la clienta:
 * lee el texto con su nombre, escribe su nombre y firma con el dedo.
 */
export function SignConsentModal({ client, templateIds = null, appointmentId = null, onClose, onDone }) {
  const [templates, setTemplates] = useState(null)
  const [pick, setPick] = useState('')
  const [name, setName] = useState(client.full_name || '')
  const [signature, setSignature] = useState(null)
  const [read, setRead] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [left, setLeft] = useState(templateIds)

  const wanted = (templateIds || []).join(',')
  useEffect(() => {
    loadConsentTemplates().then((list) => {
      const usable = list.filter((t) => t.active)
      setTemplates(usable)
      const first = wanted.split(',').find((id) => usable.some((t) => t.id === id)) || usable[0]?.id || ''
      setPick(first)
    }).catch((e) => setError(friendlyError(e)))
  }, [wanted])

  const t = templates?.find((x) => x.id === pick)
  async function sign() {
    setBusy(true); setError('')
    try {
      await signConsent({ clientId: client.id, templateId: pick, signature, name, appointmentId })
      const rest = (left || []).filter((id) => id !== pick)
      if (rest.length) { setLeft(rest); setPick(rest[0]); setSignature(null); setRead(false); onDone?.(false) } else onDone?.(true)
    } catch (err) { setError(friendlyError(err)) }
    setBusy(false)
  }

  return (
    <Modal title="Firmar consentimiento" subtitle={client.full_name} onClose={onClose} wide
      footer={<><button className="btn-ghost" onClick={onClose}>Cerrar</button><button className="btn-primary" disabled={busy || !t || !signature || !name.trim() || !read} onClick={sign}><FileSignature size={15} />{busy ? 'Guardando…' : 'Firmar'}</button></>}>
      {!templates ? (error ? <ErrorBox error={error} /> : <Spinner />) : templates.length === 0 ? (
        <Empty icon={FileSignature} title="No hay consentimientos">Administración los crea en Ajustes → Consentimientos.</Empty>
      ) : (
        <div className="space-y-4" key={pick}>
          {(!templateIds || templateIds.length > 1) && (
            <Field label="Consentimiento">
              <select className="input" value={pick} onChange={(e) => { setPick(e.target.value); setSignature(null); setRead(false) }}>
                {templates.filter((x) => !left || left.includes(x.id) || !templateIds).map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
              </select>
            </Field>
          )}
          {t && (
            <>
              <div className="max-h-[38vh] overflow-y-auto rounded-xl border border-line bg-subtle/40 p-4 text-[15px] leading-relaxed whitespace-pre-line">
                <p className="mb-2 font-semibold">{t.title}</p>
                {t.body.replaceAll('{clienta}', client.full_name)}
              </div>
              <label className="flex items-start gap-2 text-[15px]"><input type="checkbox" className="mt-1 h-5 w-5" checked={read} onChange={(e) => setRead(e.target.checked)} />He leído el texto, he podido preguntar mis dudas y estoy de acuerdo.</label>
              <Field label="Nombre de quien firma"><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
              <SignaturePad onChange={setSignature} />
            </>
          )}
          {error && <ErrorBox error={error} />}
        </div>
      )}
    </Modal>
  )
}

/** Pestaña «Consentimientos» de la ficha */
export function ConsentsTab({ client }) {
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  const [signing, setSigning] = useState(false)
  const [version, setVersion] = useState(0)
  useEffect(() => {
    let off = false
    loadClientConsents(client.id).then((r) => !off && setRows(r)).catch((e) => !off && setError(friendlyError(e)))
    return () => { off = true }
  }, [client.id, version])

  if (!rows) return error ? <ErrorBox error={error} /> : <Spinner />
  return (
    <div className="space-y-4">
      <button className="btn-primary" onClick={() => setSigning(true)}><FileSignature size={16} />Firmar consentimiento</button>
      {rows.length === 0 ? <Empty icon={FileSignature} title="Todavía no ha firmado ninguno">Antes de un tratamiento que lo necesite, la agenda avisa de que falta y se firma aquí mismo, en el móvil o la tablet.</Empty> : (
        <div className="grid gap-3 md:grid-cols-2">{rows.map((c) => <ConsentCard key={c.id} consent={c} clientName={client.full_name} onChanged={() => setVersion((v) => v + 1)} />)}</div>
      )}
      {signing && <SignConsentModal client={client} onClose={() => setSigning(false)} onDone={(all) => { setVersion((v) => v + 1); if (all) setSigning(false) }} />}
    </div>
  )
}

function ConsentCard({ consent: c, clientName, onChanged }) {
  const [print, portal] = usePrint(<ConsentDocument consent={c} clientName={clientName} />)
  const [error, setError] = useState('')
  async function revoke() {
    const reason = prompt('¿Por qué se revoca este consentimiento?')
    if (!reason?.trim()) return
    try { await revokeConsent(c.id, reason); onChanged() } catch (e) { setError(friendlyError(e)) }
  }
  return (
    <article className={`card p-4 ${c.revoked_at ? 'opacity-70' : ''}`}>
      <div className="flex items-start gap-3">
        <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${c.revoked_at ? 'bg-red-50 text-red-600' : 'bg-emerald-50 text-emerald-700'}`}>{c.revoked_at ? <ShieldOff size={17} /> : <ShieldCheck size={17} />}</span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{c.title}</p>
          <p className="text-xs text-muted">Firmado {fmtDateTime(c.signed_at)} por {c.signed_name}{c.revoked_at ? ` · revocado ${fmtDateTime(c.revoked_at)}` : ''}</p>
          <div className="mt-2 flex gap-4 text-xs font-semibold">
            <button className="inline-flex items-center gap-1 text-accent hover:underline" onClick={print}><Printer size={13} />Ver e imprimir</button>
            {!c.revoked_at && <button className="text-red-700 hover:underline" onClick={revoke}>Revocar</button>}
          </div>
        </div>
        <img src={c.signature} alt="" className="h-10 w-auto opacity-80" />
      </div>
      {error && <div className="mt-2"><ErrorBox error={error} /></div>}
      {portal}
    </article>
  )
}
