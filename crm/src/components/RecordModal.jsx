import { useEffect, useState } from 'react'
import { ErrorBox, Field, Modal, Spinner } from './ui'
import { useSettings } from '../lib/settings'
import { loadRecordByAppointment, saveRecord, uploadPhoto } from '../lib/data'
import { friendlyError } from '../lib/errors'
import { fmtDateTime } from '../lib/format'

/**
 * Ficha de la visita: zona, parámetros de la máquina, productos, evolución,
 * indicaciones para la clienta y fotos de antes y después.
 * - record: ficha existente, o
 * - appointment: cita de la que sale la ficha (con client y service)
 */
export default function RecordModal({ record: initialRecord, appointment, clientId, onClose, onSaved }) {
  const s = useSettings()
  const [record, setRecord] = useState(initialRecord || null)
  const [loading, setLoading] = useState(Boolean(appointment && !initialRecord))
  const [form, setForm] = useState(null)
  const [files, setFiles] = useState({ antes: [], despues: [] })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const service = appointment?.service_id ? s.servicesById[appointment.service_id] : record?.service_id ? s.servicesById[record.service_id] : null

  useEffect(() => {
    let cancelled = false
    const fill = (r) => setForm({
      zone: r?.zone || '', parameters: r?.parameters || '', products_used: r?.products_used || '',
      notes: r?.notes || '', aftercare: r?.aftercare ?? (service?.post_instructions || ''),
    })
    if (appointment && !initialRecord) {
      loadRecordByAppointment(appointment.id)
        .then((r) => { if (!cancelled) { setRecord(r); fill(r); setLoading(false) } })
        .catch((e) => { if (!cancelled) { setError(friendlyError(e)); setLoading(false) } })
    } else {
      fill(initialRecord)
    }
    return () => { cancelled = true }
  }, [appointment, initialRecord, service])

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))

  async function submit(e) {
    e.preventDefault()
    setBusy(true); setError('')
    try {
      const saved = await saveRecord({
        ...(record ? { id: record.id } : {
          client_id: appointment?.client_id || clientId,
          appointment_id: appointment?.id || null,
          service_id: appointment?.service_id || null,
          staff_id: appointment?.staff_id || null,
          performed_at: appointment?.starts_at || new Date().toISOString(),
        }),
        zone: form.zone || null, parameters: form.parameters || null, products_used: form.products_used || null,
        notes: form.notes || null, aftercare: form.aftercare || null,
      })
      for (const kind of ['antes', 'despues']) {
        for (const file of files[kind]) {
          await uploadPhoto({ clientId: saved.client_id, recordId: saved.id, file, kind })
        }
      }
      onSaved?.(saved)
    } catch (err) { setError(friendlyError(err)) }
    setBusy(false)
  }

  const title = `Ficha de la visita${service ? ` · ${service.name}` : ''}`
  return (
    <Modal title={title} onClose={onClose} wide footer={<><button className="btn-ghost" onClick={onClose}>Cerrar</button><button form="record-form" className="btn-primary" disabled={busy || !form}>{busy ? 'Guardando…' : 'Guardar ficha'}</button></>}>
      {loading || !form ? <Spinner /> : (
        <form id="record-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
          <p className="text-sm text-muted sm:col-span-2">
            {appointment ? `${appointment.client?.full_name || ''} · ${fmtDateTime(appointment.starts_at)}` : record ? fmtDateTime(record.performed_at) : ''}
          </p>
          <Field label="Zona tratada"><input className="input" value={form.zone} onChange={set('zone')} placeholder="Piernas, axilas, rostro…" /></Field>
          <Field label="Parámetros"><input className="input" value={form.parameters} onChange={set('parameters')} placeholder="Fluencia, pulso, potencia, nº de disparos…" /></Field>
          <Field label="Productos usados" className="sm:col-span-2"><input className="input" value={form.products_used} onChange={set('products_used')} /></Field>
          <Field label="Evolución y observaciones" className="sm:col-span-2"><textarea className="input min-h-20" value={form.notes} onChange={set('notes')} placeholder="Cómo ha ido, reacciones, qué ajustar la próxima vez…" /></Field>
          <Field label="Indicaciones para la clienta" className="sm:col-span-2" hint="Se pueden enviar por WhatsApp desde Mensajes → Recordatorios.">
            <textarea className="input min-h-20" value={form.aftercare} onChange={set('aftercare')} />
          </Field>
          {['antes', 'despues'].map((kind) => (
            <Field key={kind} label={kind === 'antes' ? 'Fotos de antes' : 'Fotos de después'}>
              <input type="file" accept="image/*" capture="environment" multiple className="input" onChange={(e) => setFiles((f) => ({ ...f, [kind]: Array.from(e.target.files || []) }))} />
              {files[kind].length > 0 && <span className="mt-1 block text-xs text-muted">{files[kind].length} foto(s) para subir</span>}
            </Field>
          ))}
        </form>
      )}
      <div className="mt-4"><ErrorBox error={error} /></div>
    </Modal>
  )
}
