import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { Link } from 'react-router-dom'
import {
  ArrowUpRight, Cake, CalendarCheck2, CalendarClock, Clock3, Euro, Hourglass, PackageX, Ticket, TrendingUp, UserRoundX, Users, HeartCrack,
} from 'lucide-react'
import { useAuth } from '../lib/auth'
import { useSettings } from '../lib/settings'
import {
  loadBirthdays, loadExpiringPackages, loadFutureClientIds, loadInactiveClients, loadPayments, loadUpcomingAppointments, loadWaitlist,
} from '../lib/data'
import { friendlyError } from '../lib/errors'
import { addMinutes, fmtDate, fmtMoney, fmtTime, startOfDay } from '../lib/format'
import { isBirthday } from '../lib/messages'
import { Avatar, ErrorBox, Kpi, Spinner, StatusBadge } from '../components/ui'
import { DayOpportunities } from '../components/Suggestions'

export default function InicioPage() {
  const s = useSettings()
  const { staff, isAdmin } = useAuth()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!s.center) return
    let cancelled = false
    const today = startOfDay(new Date())
    const tomorrow = addMinutes(today, 24 * 60)
    const dayAfter = addMinutes(today, 48 * 60)
    const monthStart = new Date(today.getFullYear(), today.getMonth(), 1)
    Promise.all([
      loadUpcomingAppointments({ centerId: s.center.id, from: today, to: dayAfter }),
      loadPayments({ centerId: s.center.id, from: monthStart, to: tomorrow }),
      loadBirthdays(),
      loadInactiveClients(s.crmSettings.inactive_days),
      loadFutureClientIds(),
      loadExpiringPackages(30),
      loadWaitlist(),
    ]).then(([appts, payments, birthdays, inactive, future, expiring, waitlist]) => {
      if (cancelled) return
      const todayAppts = appts.filter((a) => new Date(a.starts_at) < tomorrow)
      const tomorrowAppts = appts.filter((a) => new Date(a.starts_at) >= tomorrow)
      setData({
        todayAppts,
        tomorrowCount: tomorrowAppts.length,
        tomorrowUnconfirmed: tomorrowAppts.filter((a) => a.status === 'pending' || !a.client_confirmed_at).length,
        paidToday: payments.filter((p) => new Date(p.paid_at) >= today).reduce((t, p) => t + Number(p.amount), 0),
        paidMonth: payments.reduce((t, p) => t + Number(p.amount), 0),
        birthdays: birthdays.filter((c) => isBirthday(c.birth_date)),
        inactive: inactive.filter((c) => !future.has(c.id)),
        expiring,
        waitlist,
        lowStock: s.products.filter((p) => p.active && Number(p.stock) <= Number(p.min_stock)),
      })
    }).catch((e) => { if (!cancelled) setError(friendlyError(e)) })
    return () => { cancelled = true }
  }, [s.center, s.crmSettings.inactive_days, s.products])

  const first = staff.full_name.split(' ')[0]
  if (!s.center) return <h1 className="text-2xl font-semibold">Hola, {first}. Configura el centro en Ajustes para empezar.</h1>
  if (!data) return error ? <ErrorBox error={error} /> : <Spinner />

  const now = new Date()
  const active = data.todayAppts.filter((a) => a.status !== 'cancelled')
  const next = active.filter((a) => new Date(a.ends_at) > now)
  const done = active.filter((a) => a.status === 'completed').length
  const hour = now.getHours()
  const hello = hour < 14 ? 'Buenos días' : hour < 21 ? 'Buenas tardes' : 'Buenas noches'

  return (
    <div>
      <div className="relative mb-7 overflow-hidden rounded-[18px] bg-night px-6 py-7 text-white md:px-8">
        <div className="pointer-events-none absolute -top-24 -right-16 h-64 w-64 rounded-full bg-accent/40 blur-3xl" />
        <div className="pointer-events-none absolute right-40 -bottom-24 h-48 w-48 rounded-full bg-sand/30 blur-3xl" />
        <div className="relative flex flex-wrap items-end justify-between gap-6">
          <div>
            <p className="text-sm text-night-text first-letter:uppercase">{new Intl.DateTimeFormat('es-ES', { dateStyle: 'full' }).format(now)}, {s.center.name}</p>
            <h1 className="mt-1 text-[30px] leading-tight font-semibold">{hello}, {first}</h1>
            <p className="mt-2 text-[15px] text-[#d4ccc2]">
              Hoy hay <b className="text-white">{active.length} citas</b>{next.length ? ` y quedan ${next.length}` : ''}. Mañana, {data.tomorrowCount}.
            </p>
          </div>
          <div className="flex gap-2">
            <Link to="/agenda" className="btn bg-white text-ink hover:bg-white/90"><CalendarClock size={16} />Abrir agenda</Link>
            <Link to="/agenda?nueva=1" className="btn-primary">Nueva cita</Link>
          </div>
        </div>
      </div>
      <ErrorBox error={error} />

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Citas de hoy" value={active.length} hint={`${done} realizadas`} icon={CalendarCheck2} />
        <Kpi label="Mañana sin confirmar" value={data.tomorrowUnconfirmed} hint="El recordatorio pide confirmación" icon={Clock3} tone="amber" link={(p) => <Link to="/mensajes" {...p} />} />
        {isAdmin ? (
          <>
            <Kpi label="Cobrado hoy" value={fmtMoney(data.paidToday)} icon={Euro} tone="green" link={(p) => <Link to="/caja" {...p} />} />
            <Kpi label="Cobrado este mes" value={fmtMoney(data.paidMonth)} icon={TrendingUp} tone="sky" link={(p) => <Link to="/informes" {...p} />} />
          </>
        ) : (
          <>
            <Kpi label="Cumpleaños hoy" value={data.birthdays.length} icon={Cake} tone="rose" link={(p) => <Link to="/mensajes" {...p} />} />
            <Kpi label="En lista de espera" value={data.waitlist.length} icon={Hourglass} tone="slate" />
          </>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
        <div className="space-y-6 self-start">
        <section className="card overflow-hidden">
          <div className="flex items-center justify-between border-b border-line px-5 py-4">
            <h2 className="flex items-center gap-2 text-[15px] font-semibold"><CalendarClock size={16} className="text-muted" />Lo que queda de hoy</h2>
            <Link to="/agenda" className="flex items-center gap-1 text-[13px] font-medium text-accent hover:underline">Agenda<ArrowUpRight size={14} /></Link>
          </div>
          {next.length === 0 ? <p className="px-5 py-10 text-center text-sm text-muted">No quedan citas hoy.</p> : (
            <ul className="divide-y divide-line">
              {next.map((a) => {
                const staffMember = a.staff_id ? s.staffById[a.staff_id] : null
                const isNow = new Date(a.starts_at) <= now
                return (
                  <li key={a.id} className="flex items-center gap-4 px-5 py-3">
                    <div className={`tabular w-16 shrink-0 rounded-lg px-2 py-1.5 text-center text-sm font-semibold ${isNow ? 'bg-accent text-white' : 'bg-subtle'}`}>
                      {fmtTime(a.starts_at)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <Link className="font-medium hover:underline" to={`/clientas/${a.client?.id}`}>{a.client?.full_name}</Link>
                      <p className="truncate text-[13px] text-muted">{a.service?.name || 'Sin tratamiento'}{a.room_id ? ` en ${s.roomsById[a.room_id]?.name || ''}` : ''}</p>
                    </div>
                    {staffMember && <Avatar name={staffMember.full_name} color={staffMember.color} size={28} />}
                    <StatusBadge status={a.status} />
                  </li>
                )
              })}
            </ul>
          )}
        </section>
        <DayOpportunities />
        </div>

        <div className="space-y-3">
          <Panel icon={Cake} tone="rose" title="Cumpleaños de hoy" to="/mensajes" items={data.birthdays.map((c) => ({ id: c.id, text: c.full_name, link: `/clientas/${c.id}` }))} empty="Nadie cumple años hoy." />
          <Panel icon={UserRoundX} tone="amber" title={`Sin venir más de ${s.crmSettings.inactive_days} días`} to="/mensajes" count={data.inactive.length}
            items={data.inactive.slice(0, 4).map((c) => ({ id: c.id, text: c.full_name, meta: fmtDate(c.last_visit_at), link: `/clientas/${c.id}` }))} empty="Ninguna clienta inactiva." />
          <AtRiskPanel />
          <Panel icon={Ticket} tone="accent" title="Bonos que caducan en 30 días" count={data.expiring.length} items={data.expiring.slice(0, 4).map((p) => ({ id: p.id, text: p.client?.full_name || p.name, meta: fmtDate(p.expires_at), link: `/clientas/${p.client_id}` }))} empty="Ninguno." />
          <Panel icon={PackageX} tone="slate" title="Stock bajo" to="/inventario" items={data.lowStock.map((p) => ({ id: p.id, text: p.name, meta: `${Number(p.stock)} ${p.unit}` }))} empty="Todo el stock está bien." />
          <Panel icon={Users} tone="sky" title="Lista de espera" items={data.waitlist.slice(0, 4).map((w) => ({ id: w.id, text: w.client?.full_name, meta: w.service?.name, link: `/clientas/${w.client_id}` }))} empty="Nadie en espera." />
        </div>
      </div>
    </div>
  )
}

const TONES = { rose: 'bg-[#f6ede2] text-[#a77a45]', amber: 'bg-amber-50 text-amber-600', accent: 'bg-accent-soft text-accent', slate: 'bg-subtle text-muted', sky: 'bg-sky-50 text-sky-600' }

function Panel({ icon: Icon, tone, title, items, empty, to, count }) {
  return (
    <section className="card p-4">
      <div className="mb-2 flex items-center gap-2.5">
        <span className={`flex h-7 w-7 items-center justify-center rounded-lg ${TONES[tone]}`}><Icon size={15} /></span>
        <h2 className="flex-1 text-sm font-semibold">{title}{count > items.length ? <span className="ml-1 font-normal text-muted">({count})</span> : ''}</h2>
        {to && <Link to={to} className="text-muted hover:text-accent" aria-label={`Ver ${title}`}><ArrowUpRight size={16} /></Link>}
      </div>
      {items.length === 0 ? <p className="text-[13px] text-muted">{empty}</p> : (
        <ul className="space-y-1">
          {items.map((i) => (
            <li key={i.id} className="flex justify-between gap-3 text-sm">
              {i.link ? <Link to={i.link} className="truncate hover:underline">{i.text}</Link> : <span className="truncate">{i.text}</span>}
              {i.meta && <span className="tabular shrink-0 text-[13px] text-muted">{i.meta}</span>}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

/** Clientas que tardan bastante más de lo que suelen en volver: llamarlas antes de perderlas */
function AtRiskPanel() {
  const s = useSettings()
  const [rows, setRows] = useState(null)
  useEffect(() => {
    let off = false
    supabase.rpc('clients_at_risk', { p_center: s.center.id, p_limit: 30 }).then(({ data }) => { if (!off) setRows(Array.isArray(data) ? data : []) })
    return () => { off = true }
  }, [s.center.id])
  if (!rows) return null
  return (
    <Panel icon={HeartCrack} tone="rose" title="En riesgo de perderse" count={rows.length}
      items={rows.slice(0, 4).map((c) => ({ id: c.client_id, text: c.full_name, meta: `solía venir cada ${c.every_days} d`, link: `/clientas/${c.client_id}` }))}
      empty="Todas vienen a su ritmo." />
  )
}
