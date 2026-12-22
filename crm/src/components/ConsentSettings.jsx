import { FileSignature, Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Empty, ErrorBox, Field, Modal, Spinner } from './ui'
import { loadConsentTemplates, saveConsentTemplate } from '../lib/consents'
import { friendlyError } from '../lib/errors'
import { useSettings } from '../lib/settings'

/** Ajustes → Consentimientos: los textos que firman las clientas y para qué tratamientos */
export default function ConsentSettings() {
  const s = useSettings()
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState(null)
  const [version, setVersion] = useState(0)
  useEffect(() => {
    let off = false
    loadConsentTemplates().then((r) => !off && setRows(r)).catch((e) => !off && setError(friendlyError(e)))
    return () => { off = true }
  }, [version, s.center?.id])

  if (!rows) return error ? <ErrorBox error={error} /> : <Spinner />
  return (
    <div className="max-w-3xl space-y-4">
      <p className="text-sm text-muted">Cada consentimiento se asocia a los tratamientos que lo necesitan: al abrir una cita de esos tratamientos, la agenda avisa si la clienta aún no lo ha firmado. Si cambiáis el texto, las clientas tendrán que volver a firmarlo.</p>
      <button className="btn-primary" onClick={() => setEditing({})}><Plus size={16} />Nuevo consentimiento</button>
      {rows.length === 0 ? <Empty icon={FileSignature} title="Sin consentimientos" /> : (
        <div className="card divide-y divide-line">
          {rows.map((t) => (
            <button key={t.id} onClick={() => setEditing(t)} className={`flex w-full items-start justify-between gap-4 px-4 py-3 text-left hover:bg-subtle/60 ${t.active ? '' : 'opacity-60'}`}>
              <span>
                <span className="block font-medium">{t.title}</span>
                <span className="block text-xs text-muted">
                  {t.service_ids.length ? t.service_ids.map((id) => s.servicesById[id]?.name).filter(Boolean).join(', ') : 'General (no va ligado a un tratamiento)'}
                </span>
              </span>
              <span className="shrink-0 text-xs text-muted">Versión {t.version}{t.active ? '' : ' · desactivado'}</span>
            </button>
          ))}
        </div>
      )}
      {editing && <TemplateModal row={editing.id ? editing : null} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); setVersion((v) => v + 1) }} />}
    </div>
  )
}

function TemplateModal({ row, onClose, onSaved }) {
  const s = useSettings()
  const [f, setF] = useState({ title: row?.title || '', body: row?.body || 'Yo, {clienta}, declaro que he sido informada de ', service_ids: row?.service_ids || [], active: row?.active ?? true })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const toggle = (id) => setF({ ...f, service_ids: f.service_ids.includes(id) ? f.service_ids.filter((x) => x !== id) : [...f.service_ids, id] })
  async function save(e) {
    e.preventDefault()
    setBusy(true); setError('')
    try { await saveConsentTemplate({ ...(row ? { id: row.id } : {}), title: f.title.trim(), body: f.body.trim(), service_ids: f.service_ids, active: f.active }); onSaved() } catch (err) { setError(friendlyError(err)) }
    setBusy(false)
  }
  const services = s.services.filter((x) => x.active || f.service_ids.includes(x.id))
  return (
    <Modal title={row ? 'Editar consentimiento' : 'Nuevo consentimiento'} onClose={onClose} wide
      footer={<><button className="btn-ghost" onClick={onClose}>Cancelar</button><button form="tpl-consent" className="btn-primary" disabled={busy}>{busy ? 'Guardando…' : 'Guardar'}</button></>}>
      <form id="tpl-consent" onSubmit={save} className="space-y-4">
        <Field label="Título"><input className="input" required value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Consentimiento para depilación láser" /></Field>
        <Field label="Texto" hint="Escribe {clienta} donde tenga que salir su nombre. Revisadlo con la dirección médica.">
          <textarea className="input min-h-[220px] leading-relaxed" required value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} />
        </Field>
        <Field label="Tratamientos que lo necesitan">
          <div className="grid max-h-56 gap-1 overflow-y-auto rounded-xl border border-line p-2 sm:grid-cols-2">
            {services.map((x) => (
              <label key={x.id} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-subtle"><input type="checkbox" checked={f.service_ids.includes(x.id)} onChange={() => toggle(x.id)} />{x.name}</label>
            ))}
          </div>
        </Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /> Activo</label>
        {error && <ErrorBox error={error} />}
      </form>
    </Modal>
  )
}
