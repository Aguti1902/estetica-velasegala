import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { CalendarDays, ChevronLeft, ChevronRight, Columns3, DoorOpen, List, Lock, Plus } from 'lucide-react'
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
  // En el móvil, la agenda se ve como lista; en el ordenador, por cabinas
  const [mode, setMode] = useState(() => (typeof window !== 'undefined' && window.matchMedia?.('(max-width: 767px)').matches ? 'lista' : 'cabinas'))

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

  // Si el asistente cambia citas, la agenda se refresca; «Nueva cita» de la barra del móvil abre el formulario
  useEffect(() => {
    const onNew = () => setEditing({ starts_at: new Date(Math.ceil(Date.now() / 900000) * 900000).toISOString() })
    window.addEventListener('crm:changed', reload)
    window.addEventListener('crm:new-appointment', onNew)
    return () => { window.removeEventListener('crm:changed', reload); window.removeEventListener('crm:new-appointment', onNew) }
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

  // Alba abre la agenda en un día o una vista concretos (?dia=AAAA-MM-DD&vista=lista|cabinas)
  const asked = `${params.get('dia') || ''}|${params.get('vista') || ''}`
  const [seenAsk, setSeenAsk] = useState('|')
  if (asked !== seenAsk) {
    setSeenAsk(asked)
    const [dia, vista] = asked.split('|')
    if (/^\d{4}-\d{2}-\d{2}$/.test(dia) && dia !== toDateKey(day)) { setLoading(true); setDay(startOfDay(new Date(`${dia}T12:00`))) }
    if (vista === 'lista' || vista === 'cabinas') setMode(vista)
  }
  useEffect(() => {
    if (params.get('dia') || params.get('vista')) setParams({}, { replace: true })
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
            <input type="date" className="input h-9 w-auto py-0 max-md:hidden" value={toDateKey(day)} onChange={(e) => e.target.value && goTo(startOfDay(new Date(`${e.target.value}T12:00`)))} aria-label="Ir a un día" />
            <div className="flex items-center rounded-[9px] border border-line bg-white p-0.5" role="group" aria-label="Vista">
              <button className={`flex h-8 items-center gap-1.5 rounded-[7px] px-2.5 text-sm ${mode === 'lista' ? 'bg-night text-white' : 'text-muted'}`} onClick={() => setMode('lista')} aria-pressed={mode === 'lista'}><List size={15} />Lista</button>
              <button className={`flex h-8 items-center gap-1.5 rounded-[7px] px-2.5 text-sm ${mode === 'cabinas' ? 'bg-night text-white' : 'text-muted'}`} onClick={() => setMode('cabinas')} aria-pressed={mode === 'cabinas'}><Columns3 size={15} />Cabinas</button>
            </div>
            <button className="btn-ghost" onClick={() => setBlocking({ starts_at: addMinutes(day, (hours[0]?.[0] ?? 540)).toISOString() })}><Lock size={15} />Bloquear</button>
            <button className="btn-primary max-md:hidden" onClick={() => setEditing({ starts_at: addMinutes(day, Math.max(fromMin, 540)).toISOString() })}><Plus size={16} />Nueva cita</button>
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

      <DayStrip day={day} onPick={goTo} />

      {mode === 'lista' ? (
        <AgendaList
          loading={loading} items={visible} blocks={blocks} now={now} day={day} s={s}
          onOpen={setEditing} onBlock={setBlocking} blockLabel={blockLabel}
          onNew={() => setEditing({ starts_at: addMinutes(day, Math.max(fromMin, 540)).toISOString() })}
        />
      ) : (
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
      )}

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

/** Tira de días de la semana para cambiar de día con el dedo */
function DayStrip({ day, onPick }) {
  const today = startOfDay(new Date())
  const dow = (day.getDay() + 6) % 7
  const monday = startOfDay(addMinutes(day, -dow * 24 * 60 + 120))
  const days = Array.from({ length: 7 }, (_, i) => startOfDay(addMinutes(monday, i * 24 * 60 + 120)))
  const wd = new Intl.DateTimeFormat('es-ES', { weekday: 'short' })
  return (
    <div className="mb-4 grid grid-cols-7 gap-1 md:hidden">
      {days.map((d) => {
        const sel = toDateKey(d) === toDateKey(day)
        const isToday = toDateKey(d) === toDateKey(today)
        return (
          <button key={d.toISOString()} onClick={() => onPick(d)}
            className={`flex flex-col items-center rounded-[12px] py-2 text-xs ${sel ? 'bg-night text-white' : isToday ? 'bg-accent-soft text-accent' : 'bg-white text-muted'} border ${sel ? 'border-night' : 'border-line'}`}>
            <span className="capitalize">{wd.format(d).replace('.', '')}</span>
            <span className={`mt-0.5 text-[17px] font-semibold ${sel ? 'text-white' : 'text-ink'}`}>{d.getDate()}</span>
          </button>
        )
      })}
    </div>
  )
}

/** Agenda en lista: lo cómodo en el móvil */
function AgendaList({ loading, items, blocks, now, day, s, onOpen, onBlock, blockLabel, onNew }) {
  const rows = [
    ...items.map((a) => ({ kind: 'a', at: new Date(a.starts_at), a })),
    ...blocks.map((b) => ({ kind: 'b', at: new Date(b.starts_at), b })),
  ].sort((x, y) => x.at - y.at)
  const isToday = toDateKey(now) === toDateKey(day)
  const nowIdx = isToday ? rows.findIndex((r) => r.at > now) : -1
  if (!rows.length) {
    return (
      <div className={`card px-6 py-12 text-center ${loading ? 'opacity-60' : ''}`}>
        <p className="font-medium">No hay citas este día</p>
        <button className="btn-primary mt-4" onClick={onNew}><Plus size={16} />Nueva cita</button>
      </div>
    )
  }
  return (
    <ul className={`space-y-2 ${loading ? 'opacity-60' : ''}`}>
      {rows.map((r, i) => (
        <li key={r.kind + (r.a?.id || r.b?.id)}>
          {i === nowIdx && (
            <div className="my-2 flex items-center gap-2 text-xs font-medium text-accent"><span className="h-2 w-2 rounded-full bg-accent" />Ahora · {fmtTime(now)}<span className="h-px flex-1 bg-accent/40" /></div>
          )}
          {r.kind === 'b' ? (
            <button onClick={() => onBlock(r.b)} className="flex w-full items-center gap-3 rounded-[12px] border border-dashed border-[#d9d1c6] bg-subtle px-4 py-3 text-left text-sm text-muted">
              <Lock size={15} className="shrink-0" />
              <span className="tabular w-[92px] shrink-0">{fmtTime(r.b.starts_at)}–{fmtTime(r.b.ends_at)}</span>
              <span className="truncate">{r.b.reason || blockLabel(r.b)}</span>
            </button>
          ) : (
            <button onClick={() => onOpen(r.a)} className={`flex w-full items-stretch gap-3 rounded-[12px] border border-line bg-white p-3 text-left active:bg-subtle ${r.a.status === 'cancelled' ? 'opacity-50' : ''}`}>
              <span className="w-1 shrink-0 rounded-full" style={{ background: r.a.service?.color || '#8b6a48' }} />
              <span className="tabular w-[46px] shrink-0 pt-0.5 text-sm">
                <b className="block">{fmtTime(r.a.starts_at)}</b>
                <span className="text-xs text-muted">{fmtTime(r.a.ends_at)}</span>
              </span>
              <span className="min-w-0 flex-1">
                <span className={`block truncate font-semibold ${r.a.status === 'cancelled' ? 'line-through' : ''}`}>{r.a.client?.full_name || 'Sin clienta'}</span>
                <span className="block truncate text-[13px] text-muted">
                  {r.a.service?.name || 'Sin tratamiento'}
                  {r.a.room_id && s.roomsById[r.a.room_id] ? ` · ${s.roomsById[r.a.room_id].name}` : ''}
                  {r.a.staff_id && s.staffById[r.a.staff_id] ? ` · ${s.staffById[r.a.staff_id].full_name}` : ''}
                </span>
                <span className="mt-1.5 inline-block"><StatusBadge status={r.a.status} /></span>
              </span>
            </button>
          )}
        </li>
      ))}
    </ul>
  )
}
