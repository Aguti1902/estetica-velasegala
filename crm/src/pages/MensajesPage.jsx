import { Bot, BellRing, CalendarClock, CheckCheck, FileText, HeartHandshake, Megaphone, MessageCircle, MessagesSquare, Send, Sparkles } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useUrlTab } from '../lib/urlTab'
import { useAuth } from '../lib/auth'
import { useSettings } from '../lib/settings'
import {
  loadConversations, loadFutureClientIds, loadWaConversations, setConversationOwner, loadInactiveClients, loadUpcomingReminders, loadWaStats,
  logManualMessage, saveRow, searchClients,
} from '../lib/data'
import { callApi, supabase } from '../lib/supabase'
import { friendlyError } from '../lib/errors'
import { addMinutes, fmtDate, fmtDateTime, fmtTime, startOfDay } from '../lib/format'
import { fillTemplate, varsFor, waLink } from '../lib/messages'
import { reminderAt } from '../../api/_lib/reminders.js'
import CategoryBadge from '../components/CategoryBadge'
import WaText from '../components/WaText'
import { Empty, ErrorBox, Field, Modal, PageHeader, Spinner, Tabs } from '../components/ui'

export default function MensajesPage() {
  const { isAdmin } = useAuth()
  const [tab, setTab] = useUrlTab('hoy', ['hoy', 'bandeja', 'campana', 'plantillas'])
  const TABS = [['hoy', 'Resumen', BellRing], ['bandeja', 'Conversaciones', MessagesSquare], ['campana', 'Campañas', Megaphone], ...(isAdmin ? [['plantillas', 'Plantillas', FileText]] : [])]
  return (
    <div>
      <PageHeader icon={MessageCircle} title="WhatsApp" subtitle="Recordatorios, conversaciones, campañas y plantillas" />
      <Tabs tabs={TABS} value={tab} onChange={setTab} />
      {tab === 'hoy' && <SummaryTab />}
      {tab === 'bandeja' && <InboxTab />}
      {tab === 'campana' && <CampaignTab />}
      {tab === 'plantillas' && <TemplatesTab />}
    </div>
  )
}

// ── Resumen: cifras y envíos automáticos ─────
const KIND_LABEL = {
  confirmation: 'Confirmación al reservar', reminder: 'Recordatorio de la cita', pre: 'Indicaciones antes', post: 'Cuidados después',
  followup: 'Seguimiento', waitlist: 'Lista de espera', recall: 'Retoques', review: 'Valoraciones', birthday: 'Cumpleaños', reactivation: 'Reactivación', campaign: 'Campañas', free: 'Respuestas', cancellation: 'Cancelaciones',
}
const AUTO = [
  ['pre', 'Indicaciones antes del tratamiento', 'El día antes a las 10:00, si el tratamiento tiene indicaciones.'],
  ['post', 'Cuidados después del tratamiento', 'Al terminar la cita, si el tratamiento tiene cuidados.'],
  ['followup', 'Seguimiento y valoración de la visita', 'A los días que pongas en Ajustes → General, a las 11:00. Si contesta 4 o 5 se le pide reseña en Google; si contesta 3 o menos, pasa a recepción.'],
  ['waitlist', 'Hueco libre para la lista de espera', 'Cuando alguien cancela, se ofrece el hueco a las 3 primeras de la lista de espera de ese tratamiento.'],
  ['recall', 'Recordatorio de retoque', 'A los días que pongas en cada tratamiento (Ajustes → Tratamientos), a las 11:00, si no ha pedido cita. Solo con promociones aceptadas.'],
  ['birthday', 'Felicitación de cumpleaños', 'El día de su cumpleaños a las 10:00. Solo a quien acepta promociones.'],
  ['reactivation', 'Reactivación', 'Los martes a las 11:00, a quien no viene hace tiempo y no tiene cita (máx. 25). Solo con promociones aceptadas.'],
]
const PERIODS = [['hoy', 'Hoy', 0], ['7', '7 días', 7], ['30', '30 días', 30]]
const pct = (a, b) => (b ? `${Math.round((a / b) * 100)} %` : '—')

function SummaryTab() {
  const s = useSettings()
  const { isAdmin } = useAuth()
  const [period, setPeriod] = useState('7')
  const [stats, setStats] = useState(null)
  const [upcoming, setUpcoming] = useState(null)
  const [error, setError] = useState('')
  const connected = Boolean(s.center?.wa_phone_id)

  useEffect(() => {
    if (!s.center) return
    let cancelled = false
    const days = PERIODS.find((p) => p[0] === period)[2]
    const from = addMinutes(startOfDay(new Date()), -days * 24 * 60)
    loadWaStats({ from }).then((r) => { if (!cancelled) setStats(r) }).catch((e) => { if (!cancelled) setError(friendlyError(e)) })
    return () => { cancelled = true }
  }, [s.center, period])

  useEffect(() => {
    if (!s.center) return
    let cancelled = false
    const now = new Date()
    loadUpcomingReminders({ centerId: s.center.id, from: now, to: addMinutes(now, 48 * 60) })
      .then((r) => { if (!cancelled) setUpcoming(r) }).catch((e) => { if (!cancelled) setError(friendlyError(e)) })
    return () => { cancelled = true }
  }, [s.center])

  const k = useMemo(() => {
    if (!stats) return null
    const out = stats.messages.filter((m) => m.direction === 'out')
    const auto = out.filter((m) => m.channel !== 'manual' && !m.by_ai && m.kind !== 'free')
    const okSent = auto.filter((m) => m.status !== 'failed')
    const read = okSent.filter((m) => m.status === 'read')
    const reminders = okSent.filter((m) => m.kind === 'reminder')
    const replies = stats.messages.filter((m) => m.direction === 'in' && m.kind === 'reply')
    const change = replies.filter((m) => /cambi|cancel/i.test(m.body || ''))
    const remindedIds = new Set(reminders.map((m) => m.appointment_id))
    const answered = new Set(replies.map((m) => m.appointment_id))
    const byKind = {}
    for (const m of auto) {
      const x = (byKind[m.kind] ||= { sent: 0, read: 0, failed: 0 })
      if (m.status === 'failed') x.failed++
      else { x.sent++; if (m.status === 'read') x.read++ }
    }
    return {
      sent: okSent.length, read: read.length, failed: auto.length - okSent.length,
      reminders: reminders.length, confirmed: stats.confirmed, change: change.length,
      noAnswer: [...remindedIds].filter((id) => !answered.has(id)).length,
      aiReplies: out.filter((m) => m.by_ai).length, aiBooked: stats.aiBooked, handoffs: stats.handoffs,
      incoming: stats.messages.filter((m) => m.direction === 'in').length,
      byKind,
    }
  }, [stats])

  async function toggleAuto(key, value) {
    try {
      await saveRow('centers', { id: s.center.id, wa_auto: { ...(s.center.wa_auto || {}), [key]: value } })
      await s.reload()
    } catch (e) { setError(friendlyError(e)) }
  }

  return (
    <div className="space-y-5">
      <ErrorBox error={error} />
      {!connected && (
        <p className="rounded-[12px] border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <b>El WhatsApp de esta clínica todavía no está conectado.</b> Cuando lo conectemos, todo lo de aquí sale solo: no hay que enviar nada a mano.
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">Cómo va WhatsApp</h2>
        <div className="flex rounded-[10px] border border-line bg-white p-0.5">
          {PERIODS.map(([key, label]) => (
            <button key={key} onClick={() => setPeriod(key)} className={`h-8 rounded-[8px] px-3 text-sm ${period === key ? 'bg-night font-medium text-white' : 'text-muted'}`}>{label}</button>
          ))}
        </div>
      </div>

      {!k ? <Spinner /> : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi icon={Send} label="Mensajes enviados solos" value={k.sent} note={k.failed ? `${k.failed} con error` : 'sin errores'} warn={k.failed > 0} />
            <Kpi icon={CheckCheck} label="Leídos" value={pct(k.read, k.sent)} note={`${k.read} de ${k.sent}`} />
            <Kpi icon={BellRing} label="Citas confirmadas por la clienta" value={k.confirmed} note={`de ${k.reminders} recordatorios`} />
            <Kpi icon={CalendarClock} label="Piden cambiar o cancelar" value={k.change} note={`${k.noAnswer} sin responder`} />
            <Kpi icon={Bot} label="Respuestas de la IA" value={k.aiReplies} note={`${k.incoming} mensajes recibidos`} />
            <Kpi icon={Sparkles} label="Citas reservadas por la IA" value={k.aiBooked} note="por WhatsApp" />
            <Kpi icon={HeartHandshake} label="Pasadas a recepción" value={k.handoffs} note="lo que la IA no debe contestar" />
            <Kpi icon={MessageCircle} label="Tasa de confirmación" value={pct(k.confirmed, k.reminders)} note="confirmadas / recordatorios" />
          </div>

          <section className="card p-5">
            <h3 className="font-semibold">Por tipo de mensaje</h3>
            {Object.keys(k.byKind).length === 0 ? <p className="mt-2 text-sm text-muted">Todavía no se ha enviado nada en este periodo.</p> : (
              <ul className="mt-3 space-y-3">
                {Object.entries(k.byKind).sort((a, b) => b[1].sent - a[1].sent).map(([kind, x]) => {
                  const max = Math.max(...Object.values(k.byKind).map((v) => v.sent), 1)
                  return (
                    <li key={kind} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 text-sm sm:grid-cols-[200px_minmax(0,1fr)_150px]">
                      <span className="font-medium">{KIND_LABEL[kind] || kind}</span>
                      <span className="order-3 col-span-2 h-2 overflow-hidden rounded-full bg-subtle sm:order-none sm:col-span-1"><span className="block h-full rounded-full bg-gradient-to-r from-sand to-accent" style={{ width: `${(x.sent / max) * 100}%` }} /></span>
                      <span className="tabular text-right text-muted"><b className="text-ink">{x.sent}</b> · {pct(x.read, x.sent)} leídos{x.failed ? <span className="text-red-600"> · {x.failed} error</span> : ''}</span>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        </>
      )}

      <section className="card p-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="font-semibold">Recordatorios de las próximas 48 h</h3>
            <p className="mt-0.5 text-[13px] text-muted">Salen solos 24 h antes de la cita (6 h antes si se reservó con menos de 24 h). Si se reservó con menos de 6 h, no se envía: ya le llegó la confirmación.</p>
          </div>
        </div>
        {!upcoming ? <Spinner /> : upcoming.length === 0 ? <p className="mt-3 text-sm text-muted">No hay citas en las próximas 48 h.</p> : (
          <ul className="mt-3 divide-y divide-line">
            {upcoming.map((a) => {
              const st = reminderState(a, connected)
              return (
                <li key={a.id} className="flex items-center gap-3 py-3 text-sm">
                  <span className="tabular w-[52px] shrink-0 text-center"><b className="block">{fmtTime(a.starts_at)}</b><span className="text-[11px] text-muted">{fmtDate(a.starts_at).slice(0, 5)}</span></span>
                  <span className="min-w-0 flex-1">
                    <Link to={`/clientas/${a.client?.id}`} className="block truncate font-medium hover:underline">{a.client?.full_name}</Link>
                    <span className="block truncate text-[13px] text-muted">{a.service?.name || 'Sin tratamiento'}</span>
                  </span>
                  <span className={`shrink-0 rounded-full px-2.5 py-1 text-[12px] font-medium ${st.cls}`}>{st.text}</span>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <RatingsCard days={Number(PERIODS.find((x) => x[0] === period)?.[2]) || 1} />

      <section className="card p-5">
        <h3 className="font-semibold">Envíos automáticos</h3>
        <p className="mt-0.5 text-[13px] text-muted">Además del recordatorio y la confirmación, que salen siempre. Con plantillas aprobadas por Meta y solo a quien lo ha aceptado.</p>
        <ul className="mt-3 divide-y divide-line">
          {AUTO.map(([key, title, hint]) => {
            const on = (s.center?.wa_auto || {})[key] ?? key !== 'reactivation'
            return (
              <li key={key} className="flex items-center justify-between gap-4 py-3">
                <span className="min-w-0"><b className="block text-sm">{title}</b><span className="text-[13px] text-muted">{hint}</span></span>
                <button type="button" role="switch" aria-checked={on} disabled={!isAdmin} onClick={() => toggleAuto(key, !on)}
                  className={`relative h-7 w-12 shrink-0 rounded-full transition disabled:opacity-60 ${on ? 'bg-accent' : 'bg-line'}`} aria-label={title}>
                  <span className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-all ${on ? 'left-6' : 'left-1'}`} />
                </button>
              </li>
            )
          })}
        </ul>
      </section>
    </div>
  )
}

function Kpi({ icon: Icon, label, value, note, warn }) {
  return (
    <div className="card p-4">
      <div className="flex items-start justify-between gap-2">
        <span className="text-[13px] leading-snug text-muted">{label}</span>
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-[9px] bg-accent-soft text-accent"><Icon size={15} /></span>
      </div>
      <p className="tabular mt-2 text-[26px] leading-none font-semibold">{value}</p>
      {note && <p className={`mt-1.5 text-[12px] ${warn ? 'text-red-600' : 'text-muted'}`}>{note}</p>}
    </div>
  )
}

/** Estado del recordatorio de una cita, en palabras */
function reminderState(a, connected) {
  const reply = [...a.messages].reverse().find((m) => m.direction === 'in')
  const rem = [...a.messages].reverse().find((m) => m.kind === 'reminder' && m.direction === 'out')
  if (a.status === 'cancelled') return { text: 'Cancelada', cls: 'bg-red-50 text-red-700' }
  if (a.client_confirmed_at) return { text: 'Ha confirmado', cls: 'bg-emerald-50 text-emerald-700' }
  if (reply && /cambi/i.test(reply.body || '')) return { text: 'Pide cambiarla', cls: 'bg-amber-50 text-amber-800' }
  if (rem?.status === 'failed') return { text: 'Error al enviar', cls: 'bg-red-50 text-red-700' }
  if (rem) return { text: rem.status === 'read' ? 'Leído, sin responder' : 'Enviado', cls: 'bg-sky-50 text-sky-800' }
  if (!a.client?.phone) return { text: 'Sin teléfono', cls: 'bg-subtle text-muted' }
  if (!a.client?.whatsapp_opt_in) return { text: 'No quiere WhatsApp', cls: 'bg-subtle text-muted' }
  const at = reminderAt(a)
  if (!at) return { text: 'Reservada hace poco: sin recordatorio', cls: 'bg-subtle text-muted' }
  if (!connected) return { text: 'Saldrá al conectar WhatsApp', cls: 'bg-subtle text-muted' }
  return { text: at <= new Date() ? 'Sale en unos minutos' : `Sale ${fmtDate(at).slice(0, 5)} a las ${fmtTime(at)}`, cls: 'bg-subtle text-ink' }
}

function InboxTab() {
  const settings = useSettings()
  const aiOn = Boolean(settings.center?.ai_enabled)
  const [rows, setRows] = useState(null)
  const [convs, setConvs] = useState([])
  const [selected, setSelected] = useState(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let cancelled = false
    Promise.all([loadConversations(), loadWaConversations().catch(() => [])])
      .then(([r, c]) => { if (!cancelled) { setRows(r); setConvs(c) } })
      .catch((e) => { if (!cancelled) setError(friendlyError(e)) })
    return () => { cancelled = true }
  }, [version])

  const threads = useMemo(() => {
    const byPhone = new Map(convs.map((c) => [c.phone, c]))
    const m = new Map()
    for (const msg of rows || []) {
      const key = msg.phone || msg.client_id
      if (!key) continue
      if (!m.has(key)) m.set(key, { key, client: msg.client, phone: msg.phone, messages: [], unanswered: false, conv: byPhone.get(msg.phone) || null })
      const t = m.get(key)
      if (!t.client && msg.client) t.client = msg.client
      t.messages.push(msg)
    }
    for (const t of m.values()) t.unanswered = t.messages[0]?.direction === 'in'
    // Primero las que necesitan a recepción
    return [...m.values()].sort((a, b) => Number(Boolean(b.conv?.needs_human)) - Number(Boolean(a.conv?.needs_human)))
  }, [rows, convs])

  const thread = threads.find((t) => t.key === selected) || null
  const owner = ownerOf(thread?.conv, aiOn)

  async function reply(e) {
    e.preventDefault()
    if (!thread || !text.trim()) return
    setBusy(true); setError('')
    try {
      await callApi('/api/whatsapp/send', { body: thread.client ? { clientId: thread.client.id, text } : { phone: thread.phone, centerId: settings.center?.id, text } })
      setText(''); setVersion((v) => v + 1)
    } catch (err) { setError(err.message) }
    setBusy(false)
  }

  async function setOwner(who) {
    if (!thread?.conv) return
    setBusy(true); setError('')
    try { await setConversationOwner(thread.conv.id, who, settings.center?.ai_settings?.pause_hours || 12); setVersion((v) => v + 1) } catch (err) { setError(friendlyError(err)) }
    setBusy(false)
  }

  if (!rows) return error ? <ErrorBox error={error} /> : <Spinner />
  if (threads.length === 0) return <Empty icon={MessagesSquare} title="Todavía no hay conversaciones">Aparecerán aquí cuando WhatsApp esté conectado.</Empty>
  const pending = threads.filter((t) => t.conv?.needs_human).length
  return (
    <div className="space-y-3">
      {pending > 0 && (
        <p className="rounded-[10px] border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
          <b>{pending === 1 ? '1 conversación necesita' : `${pending} conversaciones necesitan`} a recepción.</b> La IA las ha pasado y no contesta hasta que lo hagáis vosotras.
        </p>
      )}
      <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
        <div className="card max-h-[70vh] divide-y divide-line overflow-y-auto">
          {threads.map((t) => (
            <button key={t.key} onClick={() => setSelected(t.key)} className={`block w-full px-4 py-3 text-left text-sm hover:bg-subtle/60 ${selected === t.key ? 'bg-subtle' : ''}`}>
              <span className="flex items-center justify-between gap-2">
                <b className="truncate">{t.client?.full_name || t.phone}</b>
                {t.conv?.needs_human
                  ? <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-900">Para recepción</span>
                  : t.unanswered && <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-emerald-500" title="Sin responder" />}
              </span>
              <span className="block truncate text-muted">{t.messages[0].by_ai && <Bot size={12} className="mr-1 inline -translate-y-px" />}{t.messages[0].body?.replace(/[*_~]/g, '')}</span>
              <span className="text-[11px] text-muted">{fmtDateTime(t.messages[0].created_at)}</span>
            </button>
          ))}
        </div>
        <div className="card flex max-h-[70vh] flex-col p-4">
          {!thread ? <p className="m-auto text-sm text-muted">Elige una conversación.</p> : (
            <>
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
                <div>
                  <p className="font-semibold">{thread.client ? <Link to={`/clientas/${thread.client.id}`} className="hover:underline">{thread.client.full_name}</Link> : 'Número sin ficha'}</p>
                  <p className="text-[13px] text-muted">{thread.phone}</p>
                </div>
                {thread.phone && <a className="btn-ghost" href={waLink(thread.phone, '')} target="_blank" rel="noreferrer">Abrir en WhatsApp</a>}
              </div>
              {aiOn && thread.conv && (
                <div className={`mb-3 flex flex-wrap items-center justify-between gap-2 rounded-[10px] px-3 py-2 text-[13px] ${owner.tone}`}>
                  <span className="flex items-start gap-2"><Bot size={15} className="mt-0.5 shrink-0" /><span><b>{owner.title}</b>{owner.detail && <span className="block opacity-80">{owner.detail}</span>}</span></span>
                  <span className="flex gap-1.5">
                    {owner.key !== 'ai' && <button className="btn-ghost h-8 px-3 text-[13px]" disabled={busy} onClick={() => setOwner('ai')}>Devolver a la IA</button>}
                    {owner.key !== 'staff' && <button className="btn-ghost h-8 px-3 text-[13px]" disabled={busy} onClick={() => setOwner('staff')}>Contesto yo</button>}
                  </span>
                </div>
              )}
              <ul className="flex flex-1 flex-col-reverse gap-2 overflow-y-auto">
                {thread.messages.map((m) => (
                  <li key={m.id} className={`max-w-[80%] rounded-xl px-3 py-2 text-sm ${m.direction === 'out' ? (m.by_ai ? 'ml-auto bg-sky-50' : 'ml-auto bg-emerald-50') : 'bg-subtle'}`}>
                    <p className="whitespace-pre-line"><WaText text={m.body} /></p>
                    <p className="mt-1 text-[11px] text-muted">{m.by_ai && <span className="font-medium text-sky-800">IA · </span>}{fmtDateTime(m.created_at)}{m.status === 'failed' ? ` · error: ${m.error}` : ''}</p>
                  </li>
                ))}
              </ul>
              <form onSubmit={reply} className="mt-3 flex gap-2 border-t border-line pt-3">
                <input className="input" placeholder={aiOn ? 'Escribe una respuesta (la IA dejará de contestar unas horas)…' : 'Escribe una respuesta…'} value={text} onChange={(e) => setText(e.target.value)} />
                <button className="btn-primary" disabled={busy || !text.trim()}><Send size={15} />Enviar</button>
              </form>
              <div className="mt-2"><ErrorBox error={error} /></div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

/** Quién lleva la conversación ahora mismo */
function ownerOf(conv, aiOn) {
  if (!conv || !aiOn) return { key: 'none' }
  if (conv.needs_human) return { key: 'human', title: 'Necesita a recepción', detail: conv.handoff_reason, tone: 'bg-amber-50 text-amber-900' }
  if (conv.ai_paused_until && new Date(conv.ai_paused_until) > new Date()) {
    return { key: 'staff', title: 'La lleva recepción', detail: `La IA no contesta hasta el ${fmtDateTime(conv.ai_paused_until)}`, tone: 'bg-subtle text-ink' }
  }
  return { key: 'ai', title: 'La lleva la IA', detail: 'Contesta sola. Si escribes tú, se aparta unas horas.', tone: 'bg-sky-50 text-sky-900' }
}

// ── Campañas (envío uno a uno, con consentimiento) ──
function CampaignTab() {
  const s = useSettings()
  const [categoryId, setCategoryId] = useState('')
  const [audience, setAudience] = useState('categoria')
  const [templateKey, setTemplateKey] = useState('reactivation')
  const [custom, setCustom] = useState('')
  const [rows, setRows] = useState(null)
  const [sent, setSent] = useState(new Set())
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    const load = audience === 'inactivas'
      ? Promise.all([loadInactiveClients(s.crmSettings.inactive_days), loadFutureClientIds()]).then(([r, f]) => r.filter((c) => !f.has(c.id)))
      : searchClients('', { limit: 1000 })
    load.then((r) => { if (!cancelled) setRows(r) }).catch((e) => { if (!cancelled) setError(friendlyError(e)) })
    return () => { cancelled = true }
  }, [audience, s.crmSettings.inactive_days])

  const list = (rows || []).filter((c) => c.marketing_opt_in && c.phone && (audience !== 'categoria' || !categoryId || c.category_id === categoryId))
  const body = templateKey === 'custom' ? custom : s.templatesByKey[templateKey]?.body || ''

  async function send(c) {
    const text = fillTemplate(body, varsFor({ client: c, center: s.center }))
    window.open(waLink(c.phone, text), '_blank', 'noopener')
    try { await logManualMessage({ clientId: c.id, kind: 'campaign', body: text, phone: c.phone }); setSent((p) => new Set(p).add(c.id)) } catch (e) { setError(friendlyError(e)) }
  }

  return (
    <div className="space-y-4">
      <div className="card grid gap-4 p-5 md:grid-cols-3">
        <Field label="A quién">
          <select className="input" value={audience} onChange={(e) => setAudience(e.target.value)}>
            <option value="categoria">Por categoría</option>
            <option value="inactivas">Inactivas sin cita</option>
          </select>
        </Field>
        {audience === 'categoria' && (
          <Field label="Categoría">
            <select className="input" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">Todas</option>
              {s.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
        )}
        <Field label="Mensaje">
          <select className="input" value={templateKey} onChange={(e) => setTemplateKey(e.target.value)}>
            {s.templates.filter((t) => t.active).map((t) => <option key={t.key} value={t.key}>{t.name}</option>)}
            <option value="custom">Escribir uno nuevo</option>
          </select>
        </Field>
        {templateKey === 'custom' && (
          <Field label="Texto" className="md:col-span-3" hint="Puedes usar {nombre} y {centro}.">
            <textarea className="input min-h-20" value={custom} onChange={(e) => setCustom(e.target.value)} />
          </Field>
        )}
        <p className="text-xs text-muted md:col-span-3">Solo aparecen clientas con teléfono que han aceptado recibir promociones. Cada mensaje se abre en WhatsApp para que lo revises y lo envíes.</p>
      </div>
      <ErrorBox error={error} />
      {!rows ? <Spinner /> : list.length === 0 ? <Empty title="Nadie cumple estos filtros" /> : (
        <div className="card divide-y divide-line">
          {list.map((c) => (
            <div key={c.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-sm">
              <span className="flex items-center gap-2"><Link to={`/clientas/${c.id}`} className="font-semibold hover:underline">{c.full_name}</Link><CategoryBadge small category={s.categoriesById[c.category_id]} /></span>
              {sent.has(c.id) ? <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700"><CheckCheck size={14} />Enviado</span>
                : <button className="btn-ghost" disabled={!body.trim()} onClick={() => send(c)}><Send size={15} />Enviar por WhatsApp</button>}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ── Plantillas ──────────────────────────────
function TemplatesTab() {
  const s = useSettings()
  const [editing, setEditing] = useState(null)
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted">Variables: {'{nombre} {tratamiento} {centro} {dia} {hora} {indicaciones}'}. La confirmación y el recordatorio automáticos usan las plantillas aprobadas por Meta.</p>
      <div className="card divide-y divide-line">
        {s.templates.map((t) => (
          <button key={t.id} onClick={() => setEditing(t)} className="block w-full px-5 py-3.5 text-left hover:bg-subtle/60">
            <span className={`font-semibold ${t.active ? '' : 'text-muted line-through'}`}>{t.name}</span>
            <span className="mt-0.5 block text-sm text-muted">{t.body}</span>
          </button>
        ))}
      </div>
      {editing && <TemplateModal row={editing} onClose={() => setEditing(null)} />}
    </div>
  )
}

function TemplateModal({ row, onClose }) {
  const s = useSettings()
  const [form, setForm] = useState({ name: row.name, body: row.body, active: row.active })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(e) {
    e.preventDefault()
    setBusy(true); setError('')
    try { await saveRow('message_templates', { id: row.id, name: form.name, body: form.body, active: form.active }); await s.reload(); onClose() } catch (err) { setError(friendlyError(err)) }
    setBusy(false)
  }
  const preview = fillTemplate(form.body, { nombre: 'Laura', tratamiento: 'Higiene facial', centro: s.brand.name, dia: 'lunes, 11 de enero', hora: '10:00', indicaciones: 'evita el sol 48 h' })
  return (
    <Modal title="Editar plantilla" onClose={onClose} footer={<><button className="btn-ghost" onClick={onClose}>Cancelar</button><button form="tpl-form" className="btn-primary" disabled={busy}>Guardar</button></>}>
      <form id="tpl-form" onSubmit={submit} className="grid gap-4">
        <Field label="Nombre"><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
        <Field label="Texto"><textarea className="input min-h-28" value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} /></Field>
        <div className="rounded-xl bg-emerald-50 p-3 text-sm"><span className="label">Vista previa</span>{preview}</div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} /> Activa</label>
        <ErrorBox error={error} />
      </form>
    </Modal>
  )
}

/** Cómo valoran las clientas su visita (respuesta al seguimiento por WhatsApp) */
function RatingsCard({ days }) {
  const s = useSettings()
  const [rows, setRows] = useState(null)
  useEffect(() => {
    let off = false
    const from = new Date(Date.now() - Math.max(days, 1) * 86400e3)
    supabase.from('visit_ratings').select('id, rating, review_asked, created_at, client:clients(id, full_name)').eq('center_id', s.center.id)
      .gte('created_at', from.toISOString()).order('created_at', { ascending: false }).limit(500)
      .then(({ data }) => { if (!off) setRows(data || []) })
    return () => { off = true }
  }, [days, s.center.id])
  if (!rows) return null
  const avg = rows.length ? rows.reduce((t, r) => t + r.rating, 0) / rows.length : 0
  const low = rows.filter((r) => r.rating <= 3)
  return (
    <section className="card p-5">
      <h3 className="font-semibold">Valoración de las visitas</h3>
      {rows.length === 0 ? <p className="mt-1 text-[13px] text-muted">Aún no hay valoraciones en este periodo. Llegan cuando las clientas contestan del 1 al 5 al mensaje de seguimiento.{!s.center?.review_url ? ' Pon el enlace de reseñas de Google en Ajustes → Clínica para pedírselas a las contentas.' : ''}</p> : (
        <div className="mt-3 grid gap-4 sm:grid-cols-3">
          <div><p className="text-[13px] text-muted">Nota media</p><p className="text-2xl font-semibold tabular">{avg.toLocaleString('es-ES', { maximumFractionDigits: 1 })} <span className="text-base text-muted">/ 5</span></p><p className="text-xs text-muted">{rows.length} valoraciones</p></div>
          <div><p className="text-[13px] text-muted">Reseñas pedidas en Google</p><p className="text-2xl font-semibold tabular">{rows.filter((r) => r.review_asked).length}</p></div>
          <div><p className="text-[13px] text-muted">Para llamar (3 o menos)</p>
            {low.length === 0 ? <p className="text-2xl font-semibold">0</p> : (
              <ul className="mt-1 space-y-0.5 text-sm">{low.slice(0, 4).map((r) => <li key={r.id}><Link to={`/clientas/${r.client?.id}`} className="hover:underline">{r.client?.full_name}</Link> <span className="text-red-600">· {r.rating}</span></li>)}</ul>
            )}
          </div>
        </div>
      )}
    </section>
  )
}
