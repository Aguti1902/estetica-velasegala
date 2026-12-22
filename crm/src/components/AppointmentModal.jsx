import { CheckCheck, CheckCircle2, CircleX, FileSignature, FileText, UserX, Wallet } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Field, Modal, StatusBadge, ErrorBox } from './ui'
import ClientPicker from './ClientPicker'
import { SignConsentModal } from './Consents'
import { missingConsents } from '../lib/consents'
import { useSettings } from '../lib/settings'
import { useAuth } from '../lib/auth'
import { saveAppointment, setAppointmentStatus } from '../lib/data'
import { callApi } from '../lib/supabase'
import { friendlyError } from '../lib/errors'
import { SOURCES, STATUSES, addMinutes, fmtDateTime, joinDateTime, toDateKey, toTimeKey } from '../lib/format'

/**
 * Crear o editar una cita.
 * - initial: cita existente (con client y service) o { starts_at, room_id } para una nueva
 */
export default function AppointmentModal({ initial, onClose, onSaved, onCharge, onRecord }) {
  const s = useSettings()
  const { canSeeHealth } = useAuth()
  const isNew = !initial?.id

  const [client, setClient] = useState(initial?.client || null)
  const [form, setForm] = useState(() => {
    const start = initial?.starts_at ? new Date(initial.starts_at) : new Date()
    const duration = initial?.ends_at ? Math.round((new Date(initial.ends_at) - start) / 60000) : 60
    return {
    service_id: initial?.service_id || '',
    staff_id: initial?.staff_id || '',
    room_id: initial?.room_id || '',
    machine_id: initial?.machine_id || '',
    date: toDateKey(start),
    time: toTimeKey(start),
    duration,
    status: initial?.status || 'confirmed',
    source: initial?.source || 'recepcion',
    price: initial?.price ?? '',
    notes: initial?.notes || '',
    }
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [cancelling, setCancelling] = useState(false)
  const [cancelReason, setCancelReason] = useState('')

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))

  // Consentimientos que le faltan a la clienta para este tratamiento
  const [missing, setMissing] = useState([])
  const [signing, setSigning] = useState(false)
  const [consentVersion, setConsentVersion] = useState(0)
  useEffect(() => {
    let off = false
    missingConsents(client?.id, form.service_id).then((r) => !off && setMissing(r)).catch(() => !off && setMissing([]))
    return () => { off = true }
  }, [client?.id, form.service_id, consentVersion])

  const professionals = useMemo(() => s.activeStaff.filter((p) => p.role !== 'recepcion' || p.id === form.staff_id), [s.activeStaff, form.staff_id])

  function pickService(e) {
    const id = e.target.value
    const svc = s.servicesById[id]
    setForm((f) => ({
      ...f,
      service_id: id,
      duration: svc ? svc.duration_min : f.duration,
      machine_id: svc?.machine_id || '',
      price: svc?.price ?? f.price,
    }))
  }

  const endsAt = addMinutes(joinDateTime(form.date, form.time), Number(form.duration) || 0)

  async function save(e) {
    e?.preventDefault()
    setError('')
    if (!client) return setError('Elige o crea la clienta.')
    if (!s.center) return setError('No hay ningún centro configurado.')
    const startsAt = joinDateTime(form.date, form.time)
    if (Number(form.duration) < 5) return setError('La duración mínima es de 5 minutos.')
    setBusy(true)
    try {
      const saved = await saveAppointment({
        ...(isNew ? {} : { id: initial.id }),
        center_id: initial?.center_id || s.center.id,
        client_id: client.id,
        service_id: form.service_id || null,
        staff_id: form.staff_id || null,
        room_id: form.room_id || null,
        machine_id: form.machine_id || null,
        starts_at: startsAt.toISOString(),
        ends_at: endsAt.toISOString(),
        status: form.status,
        source: form.source,
        price: form.price === '' ? null : Number(form.price),
        notes: form.notes || null,
      })
      // Confirmación por WhatsApp al crear la cita (si la clienta tiene teléfono)
      if (isNew && client.phone && ['confirmed', 'pending'].includes(form.status)) {
        try {
          const r = await callApi('/api/appointments/notify', { body: { appointmentId: saved.id, kind: 'confirmation' } })
          if (!r.sent && r.reason) {
            onSaved?.(saved, { warning: `Cita guardada. No se ha enviado WhatsApp: ${r.reason}.` })
            setBusy(false)
            return
          }
        } catch (err) {
          // La cita ya está guardada: cerramos y avisamos en la agenda
          onSaved?.(saved, { warning: `Cita guardada, pero el WhatsApp de confirmación no ha salido: ${err.message}` })
          setBusy(false)
          return
        }
      }
      onSaved?.(saved)
    } catch (err) {
      setError(friendlyError(err))
    }
    setBusy(false)
  }

  async function changeStatus(status, reason) {
    setBusy(true); setError('')
    try {
      const saved = await setAppointmentStatus(initial.id, status, reason)
      onSaved?.(saved)
    } catch (err) {
      setError(friendlyError(err))
    }
    setBusy(false)
  }

  const footer = (
    <>
      {!isNew && initial.status !== 'cancelled' && !cancelling && (
        <div className="mr-auto flex flex-wrap gap-2">
          {onCharge && <button type="button" className="btn-ghost" disabled={busy} onClick={() => onCharge(initial)}><Wallet size={15} />Cobrar</button>}
          {onRecord && canSeeHealth && <button type="button" className="btn-ghost" disabled={busy} onClick={() => onRecord(initial)}><FileText size={15} />Ficha</button>}
          {initial.status !== 'completed' && <button type="button" className="btn-ghost" disabled={busy} onClick={() => changeStatus('completed')}><CheckCircle2 size={15} />Realizada</button>}
          {initial.status !== 'no_show' && <button type="button" className="btn-ghost" disabled={busy} onClick={() => changeStatus('no_show')}><UserX size={15} />No vino</button>}
          <button type="button" className="btn-danger" disabled={busy} onClick={() => setCancelling(true)}><CircleX size={15} />Cancelar</button>
        </div>
      )}
      {isNew && <button type="button" className="btn-ghost" onClick={onClose}>Cancelar</button>}
      <button type="submit" form="appt-form" className="btn-primary" disabled={busy}>{busy ? 'Guardando…' : isNew ? 'Crear cita' : 'Guardar'}</button>
    </>
  )

  return (
    <Modal title={isNew ? 'Nueva cita' : 'Cita'} onClose={onClose} footer={footer} wide>
      {!isNew && (
        <div className="mb-5 flex flex-wrap items-center gap-3 text-sm text-muted">
          <StatusBadge status={initial.status} />
          <span>{SOURCES[initial.source]}</span>
          {initial.confirmation_sent_at && <span>· Confirmación enviada</span>}
          {initial.reminder_sent_at && <span>· Recordatorio {fmtDateTime(initial.reminder_sent_at)}</span>}
          {initial.client_confirmed_at && <span className="inline-flex items-center gap-1 text-emerald-700"><CheckCheck size={14} />Confirmada por la clienta</span>}
          {initial.cancel_reason && <span className="text-red-700">· Motivo: {initial.cancel_reason}</span>}
        </div>
      )}

      {cancelling && (
        <div className="mb-5 space-y-3 rounded-xl border border-red-200 bg-red-50 p-4">
          <Field label="Motivo de la cancelación (opcional)">
            <input className="input" value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} placeholder="Ej.: avisó por teléfono" />
          </Field>
          <div className="flex gap-2">
            <button type="button" className="btn-danger" disabled={busy} onClick={() => changeStatus('cancelled', cancelReason || null)}>Confirmar cancelación</button>
            <button type="button" className="btn-ghost" onClick={() => setCancelling(false)}>No cancelar</button>
          </div>
        </div>
      )}

      {missing.length > 0 && client && initial?.status !== 'cancelled' && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <span className="flex items-center gap-2"><FileSignature size={16} />Falta firmar: {missing.map((m) => m.title).join(', ')}</span>
          <button type="button" className="btn-ghost h-8" onClick={() => setSigning(true)}>Firmar ahora</button>
        </div>
      )}
      {signing && client && (
        <SignConsentModal client={client} templateIds={missing.map((m) => m.template_id)} appointmentId={initial?.id || null}
          onClose={() => setSigning(false)} onDone={(all) => { setConsentVersion((v) => v + 1); if (all) setSigning(false) }} />
      )}

      <form id="appt-form" onSubmit={save} className="grid gap-4 sm:grid-cols-2">
        <Field label="Clienta" className="sm:col-span-2">
          <ClientPicker value={client} onChange={setClient} />
          {client && !isNew && (
            <Link to={`/clientas/${client.id}`} className="mt-1 inline-block text-xs font-semibold text-accent hover:underline">Ver ficha de la clienta →</Link>
          )}
        </Field>

        <Field label="Tratamiento" className="sm:col-span-2">
          <select className="input" value={form.service_id} onChange={pickService}>
            <option value="">— Sin tratamiento definido —</option>
            {s.activeServices.map((x) => <option key={x.id} value={x.id}>{x.category} · {x.name} ({x.duration_min} min)</option>)}
          </select>
        </Field>

        <Field label="Día"><input type="date" className="input" value={form.date} onChange={set('date')} required /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Hora"><input type="time" step="300" className="input" value={form.time} onChange={set('time')} required /></Field>
          <Field label="Minutos"><input type="number" min="5" step="5" className="input" value={form.duration} onChange={set('duration')} required /></Field>
        </div>

        <Field label="Profesional">
          <select className="input" value={form.staff_id} onChange={set('staff_id')}>
            <option value="">— Sin asignar —</option>
            {professionals.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
          </select>
        </Field>
        <Field label="Cabina">
          <select className="input" value={form.room_id} onChange={set('room_id')}>
            <option value="">— Sin cabina —</option>
            {s.centerRooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </Field>
        <Field label="Máquina" hint="Se elige sola si el tratamiento la necesita.">
          <select className="input" value={form.machine_id} onChange={set('machine_id')}>
            <option value="">— Ninguna —</option>
            {s.centerMachines.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </Field>
        <Field label="Precio (€)"><input type="number" min="0" step="0.01" className="input" value={form.price} onChange={set('price')} /></Field>

        <Field label="Estado">
          <select className="input" value={form.status} onChange={set('status')}>
            {Object.entries(STATUSES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
        </Field>
        <Field label="Cómo ha llegado">
          <select className="input" value={form.source} onChange={set('source')}>
            {Object.entries(SOURCES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </Field>

        <Field label="Notas internas" className="sm:col-span-2">
          <textarea className="input min-h-20" value={form.notes} onChange={set('notes')} />
        </Field>

        <p className="text-xs text-muted sm:col-span-2">
          Termina a las {toTimeKey(endsAt)}.
          {isNew && client?.phone && ' Se enviará la confirmación por WhatsApp al guardar.'}
          {isNew && client && !client.phone && ' Esta clienta no tiene teléfono: no recibirá WhatsApp.'}
        </p>
      </form>

      <div className="mt-4">
        <ErrorBox error={error} />
      </div>
    </Modal>
  )
}
