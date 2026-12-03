import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { useSettings } from '../lib/settings'
import {
  loadBirthdays, loadExpiringPackages, loadFutureClientIds, loadInactiveClients, loadPayments, loadUpcomingAppointments, loadWaitlist,
} from '../lib/data'
import { friendlyError } from '../lib/errors'
import { addMinutes, fmtDate, fmtMoney, fmtTime, startOfDay } from '../lib/format'
import { isBirthday } from '../lib/messages'
import { ErrorBox, PageHeader, Spinner, StatusBadge } from '../components/ui'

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
      const paidToday = payments.filter((p) => new Date(p.paid_at) >= today).reduce((t, p) => t + Number(p.amount), 0)
      const paidMonth = payments.reduce((t, p) => t + Number(p.amount), 0)
      setData({
        todayAppts,
        tomorrowUnconfirmed: tomorrowAppts.filter((a) => a.status === 'pending' || !a.client_confirmed_at).length,
        paidToday, paidMonth,
        birthdays: birthdays.filter((c) => isBirthday(c.birth_date)),
        inactive: inactive.filter((c) => !future.has(c.id)),
        expiring,
        waitlist,
        lowStock: s.products.filter((p) => p.active && Number(p.stock) <= Number(p.min_stock)),
      })
    }).catch((e) => { if (!cancelled) setError(friendlyError(e)) })
    return () => { cancelled = true }
  }, [s.center, s.crmSettings.inactive_days, s.products])

  if (!s.center) return <PageHeader title={`Hola, ${staff.full_name.split(' ')[0]}`} subtitle="Configura el centro en Ajustes para empezar." />
  if (!data) return error ? <ErrorBox error={error} /> : <Spinner />

  const now = new Date()
  const active = data.todayAppts.filter((a) => a.status !== 'cancelled')
  const next = active.filter((a) => new Date(a.ends_at) > now)
  const done = active.filter((a) => a.status === 'completed').length
  const pending = active.filter((a) => a.status === 'pending').length

  return (
    <div>
      <PageHeader title={`Hola, ${staff.full_name.split(' ')[0]}`} subtitle={`${s.center.name} · ${new Intl.DateTimeFormat('es-ES', { dateStyle: 'full' }).format(now)}`}
        actions={<Link to="/agenda" className="btn-primary">Abrir agenda</Link>} />
      <ErrorBox error={error} />

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Citas hoy" value={active.length} hint={`${done} realizadas · ${pending} pendientes`} />
        <Kpi label="Mañana sin confirmar" value={data.tomorrowUnconfirmed} hint="Las confirma el recordatorio" to="/mensajes" />
        {isAdmin ? (
          <>
            <Kpi label="Cobrado hoy" value={fmtMoney(data.paidToday)} to="/caja" />
            <Kpi label="Cobrado este mes" value={fmtMoney(data.paidMonth)} to="/informes" />
          </>
        ) : (
          <>
            <Kpi label="Cumpleaños hoy" value={data.birthdays.length} to="/mensajes" />
            <Kpi label="Lista de espera" value={data.waitlist.length} />
          </>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <section className="card p-5">
          <h2 className="mb-3 font-display text-lg font-semibold">Próximas citas de hoy</h2>
          {next.length === 0 ? <p className="text-sm text-muted">No quedan citas hoy.</p> : (
            <ul className="divide-y divide-line">
              {next.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                  <span>
                    <b>{fmtTime(a.starts_at)}</b> · <Link className="font-semibold hover:underline" to={`/clientas/${a.client?.id}`}>{a.client?.full_name}</Link>
                    <span className="block text-muted">{a.service?.name || 'Sin tratamiento'}{a.staff_id ? ` · ${s.staffById[a.staff_id]?.full_name || ''}` : ''}{a.room_id ? ` · ${s.roomsById[a.room_id]?.name || ''}` : ''}</span>
                  </span>
                  <StatusBadge status={a.status} />
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="space-y-4">
          <Panel title="Cumpleaños de hoy" to="/mensajes" items={data.birthdays.map((c) => ({ id: c.id, text: c.full_name, link: `/clientas/${c.id}` }))} empty="Nadie cumple años hoy." />
          <Panel title={`Inactivas (más de ${s.crmSettings.inactive_days} días)`} to="/mensajes" count={data.inactive.length}
            items={data.inactive.slice(0, 5).map((c) => ({ id: c.id, text: `${c.full_name} · última visita ${fmtDate(c.last_visit_at)}`, link: `/clientas/${c.id}` }))} empty="Ninguna clienta inactiva." />
          <Panel title="Bonos que caducan en 30 días" items={data.expiring.slice(0, 5).map((p) => ({ id: p.id, text: `${p.client?.full_name} · ${p.name} · ${fmtDate(p.expires_at)}`, link: `/clientas/${p.client_id}` }))} empty="Ninguno." />
          <Panel title="Stock bajo" to="/inventario" items={data.lowStock.map((p) => ({ id: p.id, text: `${p.name} · quedan ${Number(p.stock)} ${p.unit}` }))} empty="Todo el stock está bien." />
          <Panel title="Lista de espera" items={data.waitlist.slice(0, 5).map((w) => ({ id: w.id, text: `${w.client?.full_name}${w.service ? ` · ${w.service.name}` : ''}${w.preferences ? ` · ${w.preferences}` : ''}`, link: `/clientas/${w.client_id}` }))} empty="Nadie en espera." />
        </div>
      </div>
    </div>
  )
}

function Kpi({ label, value, hint, to }) {
  const body = (
    <>
      <p className="text-xs tracking-wide text-muted uppercase">{label}</p>
      <p className="mt-1 font-display text-3xl font-semibold">{value}</p>
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </>
  )
  return to ? <Link to={to} className="card block p-5 transition hover:shadow-md">{body}</Link> : <div className="card p-5">{body}</div>
}

function Panel({ title, items, empty, to, count }) {
  return (
    <section className="card p-5">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="font-semibold">{title}{count > items.length ? ` (${count})` : ''}</h2>
        {to && <Link to={to} className="text-xs font-semibold text-gold-dark hover:underline">Ver</Link>}
      </div>
      {items.length === 0 ? <p className="text-sm text-muted">{empty}</p> : (
        <ul className="space-y-1.5 text-sm">
          {items.map((i) => <li key={i.id}>{i.link ? <Link to={i.link} className="hover:underline">{i.text}</Link> : i.text}</li>)}
        </ul>
      )}
    </section>
  )
}
