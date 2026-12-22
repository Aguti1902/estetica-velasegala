import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { CalendarDays, ChevronLeft, ChevronRight, DoorOpen, Lock, Plus } from 'lucide-react'
import { useSettings } from '../lib/settings'
import { loadAppointments, loadBlocks } from '../lib/data'
import { friendlyError } from '../lib/errors'
import { assignLanes, visibleRange } from '../lib/agendaLayout'
import { addMinutes, dayHours, fmtDayLong, fmtTime, minutesToKey, startOfDay, toDateKey } from '../lib/format'
import { supabase } from '../lib/supabase'
import AppointmentModal from '../components/AppointmentModal'
import BlockModal from '../components/BlockModal'
import PaymentModal from '../components/PaymentModal'
import TicketModal from '../components/TicketModal'
import RecordModal from '../components/RecordModal'
import { Empty, ErrorBox, Notice, PageHeader, StatusBadge } from '../components/ui'

const PX_PER_MIN = 1.3
const SNAP = 15
const NO_ROOM = '__none__'

export default function AgendaPage() {
  const s = useSettings()
  const [day, setDay] = useState(() => startOfDay(new Date()))
  const [appts, setAppts] = useState([])
  const [blocks, setBlocks] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [params, setParams] = useSearchParams()
  const [editing, setEditing] = useState(() => (params.get('nueva') ? { starts_at: new Date(Math.ceil(Date.now() / 900000) * 900000).toISOString() } : null))
  const [blocking, setBlocking] = useState(null)
  const [charging, setCharging] = useState(null)
  const [ticketFor, setTicketFor] = useState(null)
  const [recording, setRecording] = useState(null)
  const [showCancelled, setShowCancelled] = useState(false)
  const [now, setNow] = useState(() => new Date())

  const center = s.center
  const nextDay = useMemo(() => addMinutes(day, 24 * 60), [day])

  const fetchDay = useCallback(
    () => Promise.all([
      loadAppointments({ centerId: center.id, from: day, to: nextDay }),
      loadBlocks({ centerId: center.id, from: day, to: nextDay }),
    ]),
    [center, day, nextDay],
  )

  const [version, setVersion] = useState(0)
  const reload = useCallback(() => setVersion((v) => v + 1), [])

  // Si el asistente cambia citas, la agenda se refresca
  useEffect(() => {
    window.addEventListener('crm:changed', reload)
    return () => window.removeEventListener('crm:changed', reload)
  }, [reload])

  useEffect(() => {
    if (!center) return
    let cancelled = false
    fetchDay()
      .then(([a, b]) => { if (!cancelled) { setAppts(a); setBlocks(b); setError('') } })
      .catch((e) => { if (!cancelled) setError(friendlyError(e)) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [center, fetchDay, version])

  // Cambios en directo: si otra persona (o WhatsApp/Booksy) toca una cita, se ve al momento
  useEffect(() => {
    if (!center) return
    const ch = supabase
      .channel(`agenda-${center.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'appointments', filter: `center_id=eq.${center.id}` }, () => reload())
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [center, reload])

  useEffect(() => {
    if (params.get('nueva')) setParams({}, { replace: true })
  }, [params, setParams])

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60000)
    return () => clearInterval(t)
  }, [])

  const visible = useMemo(() => appts.filter((a) => showCancelled || a.status !== 'cancelled'), [appts, showCancelled])

  const columns = useMemo(() => {
    const cols = s.centerRooms.map((r) => ({ id: r.id, name: r.name }))
    const orphan = visible.some((a) => !a.room_id || !s.centerRooms.find((r) => r.id === a.room_id))
    if (orphan || cols.length === 0) cols.push({ id: NO_ROOM, name: 'Sin cabina' })
    return cols
  }, [s.centerRooms, visible])

  const hours = center ? dayHours(center.opening_hours, day) : []
  const [fromMin, toMin] = visibleRange(hours, visible, day)
  const height = (toMin - fromMin) * PX_PER_MIN
  const isClosedDay = hours.length === 0

  const top = (d) => ((new Date(d) - day) / 60000 - fromMin) * PX_PER_MIN
  const isOpenAt = (min) => hours.some(([a, b]) => min >= a && min < b)

  function onColumnClick(e, colId) {
    if (e.target !== e.currentTarget) return
    const rect = e.currentTarget.getBoundingClientRect()
    const min = fromMin + Math.floor((e.clientY - rect.top) / PX_PER_MIN / SNAP) * SNAP
    setEditing({ starts_at: addMinutes(day, min).toISOString(), room_id: colId === NO_ROOM ? '' : colId })
  }

  function onSaved(_saved, opts) {
    setEditing(null)
    setNotice(opts?.warning || '')
    reload()
  }

  const goTo = (d) => { setLoading(true); setDay(d) }
  const shift = (days) => goTo(startOfDay(addMinutes(day, days * 24 * 60 + 120)))
  const counts = useMemo(() => {
    const c = { total: 0, confirmed: 0, pending: 0 }
    for (const a of appts) {
      if (a.status === 'cancelled') continue
      c.total++
      if (a.status === 'confirmed') c.confirmed++
      if (a.status === 'pending') c.pending++
    }
    return c
  }, [appts])

  if (!center) {
    return (
      <Empty title="Todavía no hay ningún centro configurado">
        Ve a Ajustes y crea el centro, sus cabinas y los tratamientos para empezar a usar la agenda.
      </Empty>
    )
  }

  const blockLabel = (b) =>
    b.staff_id ? s.staffById[b.staff_id]?.full_name : b.room_id ? s.roomsById[b.room_id]?.name : b.machine_id ? s.machinesById[b.machine_id]?.name : 'Centro cerrado'

  return (
    <div>
      <PageHeader
        icon={CalendarDays}
        title={fmtDayLong(day)}
        subtitle={`${center.name}: ${counts.total} citas, ${counts.confirmed} confirmadas y ${counts.pending} pendientes`}
        actions={
          <>
            <div className="flex items-center rounded-[9px] border border-line bg-white">
              <button className="flex h-9 w-9 items-center justify-center rounded-l-[9px] text-muted hover:bg-subtle hover:text-ink" onClick={() => shift(-1)} aria-label="Día anterior"><ChevronLeft size={17} /></button>
              <button className="h-9 border-x border-line px-3 text-sm font-medium hover:bg-subtle" onClick={() => goTo(startOfDay(new Date()))}>Hoy</button>
              <button className="flex h-9 w-9 items-center justify-center rounded-r-[9px] text-muted hover:bg-subtle hover:text-ink" onClick={() => shift(1)} aria-label="Día siguiente"><ChevronRight size={17} /></button>
            </div>
            <input type="date" className="input h-9 w-auto py-0" value={toDateKey(day)} onChange={(e) => e.target.value && goTo(startOfDay(new Date(`${e.target.value}T12:00`)))} aria-label="Ir a un día" />
            <button className="btn-ghost" onClick={() => setBlocking({ starts_at: addMinutes(day, (hours[0]?.[0] ?? 540)).toISOString() })}><Lock size={15} />Bloquear</button>
            <button className="btn-primary" onClick={() => setEditing({ starts_at: addMinutes(day, Math.max(fromMin, 540)).toISOString() })}><Plus size={16} />Nueva cita</button>
          </>
        }
      />

      <div className="mb-4 space-y-2">
        <ErrorBox error={error} />
        {notice && <Notice tone="warn" onClose={() => setNotice('')}>{notice}</Notice>}
        {isClosedDay && <Notice>Según el horario, el centro está cerrado este día. Puedes crear citas igualmente.</Notice>}
        <label className="inline-flex items-center gap-2 text-sm text-muted">
          <input type="checkbox" className="accent-[#8b6a48]" checked={showCancelled} onChange={(e) => setShowCancelled(e.target.checked)} /> Ver canceladas
        </label>
      </div>

      <div className={`card overflow-x-auto ${loading ? 'opacity-60' : ''}`}>
        <div className="flex min-w-full">
          {/* Horas */}
          <div className="sticky left-0 z-10 w-16 shrink-0 border-r border-line bg-white">
            <div className="h-12 border-b border-line" />
            <div className="relative" style={{ height }}>
              {Array.from({ length: (toMin - fromMin) / 60 }, (_, i) => (
                <span key={i} className={`absolute right-2 text-xs text-muted ${i === 0 ? 'translate-y-1' : '-translate-y-1/2'}`} style={{ top: i * 60 * PX_PER_MIN }}>
                  {minutesToKey(fromMin + i * 60)}
                </span>
              ))}
            </div>
          </div>

          {columns.map((col) => {
            const items = assignLanes(visible.filter((a) => (col.id === NO_ROOM ? !a.room_id || !s.roomsById[a.room_id] || s.roomsById[a.room_id].center_id !== center.id : a.room_id === col.id)))
            const colBlocks = blocks.filter((b) => (!b.room_id && !b.staff_id && !b.machine_id) || b.room_id === col.id)
            return (
              <div key={col.id} className="w-56 min-w-56 flex-1 border-r border-line last:border-r-0">
                <div className="flex h-12 items-center gap-2 border-b border-line px-3 text-sm font-semibold"><DoorOpen size={15} className="text-muted" />{col.name}<span className="ml-auto rounded-full bg-subtle px-2 py-0.5 text-xs font-medium text-muted">{items.filter((a) => a.status !== 'cancelled').length}</span></div>
                <div className="relative cursor-copy" style={{ height }} onClick={(e) => onColumnClick(e, col.id)}>
                  {/* fondo: horas cerradas y líneas */}
                  {Array.from({ length: (toMin - fromMin) / 30 }, (_, i) => {
                    const m = fromMin + i * 30
                    return (
                      <div
                        key={i}
                        className={`pointer-events-none absolute inset-x-0 border-t ${i % 2 === 0 ? 'border-line' : 'border-dashed border-stone-100'} ${isOpenAt(m) ? '' : 'bg-[repeating-linear-gradient(135deg,#f7f5f2_0,#f7f5f2_5px,#f1ede8_5px,#f1ede8_10px)]'}`}
                        style={{ top: i * 30 * PX_PER_MIN, height: 30 * PX_PER_MIN }}
                      />
                    )
                  })}

                  {colBlocks.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => setBlocking(b)}
                      className="absolute inset-x-1 flex items-start gap-1.5 overflow-hidden rounded-lg border border-[#e2dbd2] bg-[#f1ede8] p-2 text-left text-xs font-medium text-muted"
                      style={{ top: Math.max(0, top(b.starts_at)), height: Math.max(18, Math.min(height, top(b.ends_at)) - Math.max(0, top(b.starts_at))) }}
                    >
                      <Lock size={12} className="mt-0.5 shrink-0" />{b.reason || blockLabel(b)}
                    </button>
                  ))}

                  {items.map((a) => {
                    const svc = a.service
                    const h = Math.max(22, top(a.ends_at) - top(a.starts_at) - 2)
                    const w = 100 / a.lanes
                    const staffName = a.staff_id ? s.staffById[a.staff_id]?.full_name : null
                    return (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => setEditing(a)}
                        className={`absolute overflow-hidden rounded-lg border-l-[3px] p-2 text-left text-xs transition hover:z-10 hover:shadow-lg hover:shadow-black/10 ${a.status === 'cancelled' ? 'opacity-50 line-through' : ''}`}
                        style={{
                          top: top(a.starts_at) + 1,
                          height: h,
                          left: `calc(${a.lane * w}% + 4px)`,
                          width: `calc(${w}% - 8px)`,
                          borderLeftColor: svc?.color || '#8b6a48',
                          background: `color-mix(in srgb, ${svc?.color || '#8b6a48'} 12%, white)`,
                        }}
                        title={`${a.client?.full_name} · ${svc?.name || ''}`}
                      >
                        <span className="flex items-center gap-1.5 font-semibold text-ink"><span className="tabular text-muted">{fmtTime(a.starts_at)}</span>{a.client?.full_name}</span>
                        {h > 44 && <span className="mt-0.5 block truncate text-ink/70">{svc?.name || 'Sin tratamiento'}{staffName ? ` con ${staffName}` : ''}</span>}
                        {h > 72 && <span className="mt-1.5 inline-block"><StatusBadge status={a.status} /></span>}
                      </button>
                    )
                  })}

                  {toDateKey(now) === toDateKey(day) && top(now) >= 0 && top(now) <= height && (
                    <div className="pointer-events-none absolute inset-x-0 z-10 border-t-2 border-accent" style={{ top: top(now) }}><span className="absolute -top-[5px] -left-[5px] h-2 w-2 rounded-full bg-accent ring-2 ring-white" /></div>
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </div>

      {editing && (
        <AppointmentModal
          initial={editing}
          onClose={() => setEditing(null)}
          onSaved={onSaved}
          onCharge={(a) => { setEditing(null); setTicketFor(a) }}
          onRecord={(a) => { setEditing(null); setRecording(a) }}
        />
      )}
      {ticketFor && (
        <TicketModal appointment={ticketFor} onClose={() => setTicketFor(null)} onSaved={reload}
          onUseBono={() => { setCharging(ticketFor); setTicketFor(null) }} />
      )}
      {charging && <PaymentModal appointment={charging} initialMode="bono" onClose={() => setCharging(null)} onDone={() => { setCharging(null); reload() }} />}
      {recording && <RecordModal appointment={recording} onClose={() => setRecording(null)} onSaved={() => setRecording(null)} />}
      {blocking && <BlockModal initial={blocking} onClose={() => setBlocking(null)} onSaved={() => { setBlocking(null); reload() }} />}
    </div>
  )
}
