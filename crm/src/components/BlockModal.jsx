import { useState } from 'react'
import { Field, Modal, ErrorBox } from './ui'
import { useSettings } from '../lib/settings'
import { deleteBlock, saveBlock } from '../lib/data'
import { friendlyError } from '../lib/errors'
import { joinDateTime, toDateKey, toTimeKey } from '../lib/format'

/** Bloquear un hueco: vacaciones, formación, máquina en revisión o centro cerrado */
export default function BlockModal({ initial, onClose, onSaved }) {
  const s = useSettings()
  const isNew = !initial?.id
  const [form, setForm] = useState(() => {
    const start = initial?.starts_at ? new Date(initial.starts_at) : new Date()
    const end = initial?.ends_at ? new Date(initial.ends_at) : new Date(start.getTime() + 60 * 60000)
    return {
    target: initial?.staff_id ? `staff:${initial.staff_id}` : initial?.room_id ? `room:${initial.room_id}` : initial?.machine_id ? `machine:${initial.machine_id}` : 'center',
    date: toDateKey(start),
    from: toTimeKey(start),
    endDate: toDateKey(end),
    to: toTimeKey(end),
    reason: initial?.reason || '',
    }
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))

  async function save(e) {
    e.preventDefault()
    const startsAt = joinDateTime(form.date, form.from)
    const endsAt = joinDateTime(form.endDate, form.to)
    if (endsAt <= startsAt) return setError('El final tiene que ser después del inicio.')
    const [kind, id] = form.target.split(':')
    setBusy(true); setError('')
    try {
      await saveBlock({
        ...(isNew ? {} : { id: initial.id }),
        center_id: initial?.center_id || s.center.id,
        staff_id: kind === 'staff' ? id : null,
        room_id: kind === 'room' ? id : null,
        machine_id: kind === 'machine' ? id : null,
        starts_at: startsAt.toISOString(),
        ends_at: endsAt.toISOString(),
        reason: form.reason || null,
      })
      onSaved()
    } catch (err) { setError(friendlyError(err)) }
    setBusy(false)
  }

  async function remove() {
    setBusy(true)
    try { await deleteBlock(initial.id); onSaved() } catch (err) { setError(friendlyError(err)) }
    setBusy(false)
  }

  return (
    <Modal
      title={isNew ? 'Bloquear agenda' : 'Bloqueo de agenda'}
      onClose={onClose}
      footer={
        <>
          {!isNew && <button type="button" className="btn-danger mr-auto" disabled={busy} onClick={remove}>Quitar bloqueo</button>}
          <button type="button" className="btn-ghost" onClick={onClose}>Cerrar</button>
          <button form="block-form" className="btn-primary" disabled={busy}>Guardar</button>
        </>
      }
    >
      <form id="block-form" onSubmit={save} className="grid gap-4 sm:grid-cols-2">
        <Field label="Qué se bloquea" className="sm:col-span-2">
          <select className="input" value={form.target} onChange={set('target')}>
            <option value="center">Todo el centro (cerrado)</option>
            <optgroup label="Profesional">{s.activeStaff.map((p) => <option key={p.id} value={`staff:${p.id}`}>{p.full_name}</option>)}</optgroup>
            <optgroup label="Cabina">{s.centerRooms.map((r) => <option key={r.id} value={`room:${r.id}`}>{r.name}</option>)}</optgroup>
            <optgroup label="Máquina">{s.centerMachines.map((m) => <option key={m.id} value={`machine:${m.id}`}>{m.name}</option>)}</optgroup>
          </select>
        </Field>
        <Field label="Desde (día)"><input type="date" className="input" value={form.date} onChange={set('date')} /></Field>
        <Field label="Hora"><input type="time" className="input" value={form.from} onChange={set('from')} /></Field>
        <Field label="Hasta (día)"><input type="date" className="input" value={form.endDate} onChange={set('endDate')} /></Field>
        <Field label="Hora"><input type="time" className="input" value={form.to} onChange={set('to')} /></Field>
        <Field label="Motivo" className="sm:col-span-2"><input className="input" value={form.reason} onChange={set('reason')} placeholder="Vacaciones, formación, revisión del láser…" /></Field>
      </form>
      <div className="mt-4"><ErrorBox error={error} /></div>
    </Modal>
  )
}
