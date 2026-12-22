import { Bot, BellRing, Cake, CalendarClock, CheckCheck, ClipboardList, FileText, HeartHandshake, Megaphone, MessageCircle, MessagesSquare, Send, Sparkles, UserRoundX } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { useSettings } from '../lib/settings'
import {
  loadBirthdays, loadConversations, loadFutureClientIds, loadWaConversations, setConversationOwner, loadInactiveClients, loadSentToday, loadUpcomingAppointments,
  logManualMessage, saveRow, searchClients,
} from '../lib/data'
import { callApi } from '../lib/supabase'
import { friendlyError } from '../lib/errors'
import { addMinutes, fmtDate, fmtDateTime, fmtTime, startOfDay } from '../lib/format'
import { fillTemplate, isBirthday, varsFor, waLink } from '../lib/messages'
import CategoryBadge from '../components/CategoryBadge'
import WaText from '../components/WaText'
import { Empty, ErrorBox, Field, Modal, PageHeader, Spinner, Tabs } from '../components/ui'

export default function MensajesPage() {
  const { isAdmin } = useAuth()
  const [tab, setTab] = useState('hoy')
  const TABS = [['hoy', 'Recordatorios de hoy', BellRing], ['bandeja', 'Conversaciones', MessagesSquare], ['campana', 'Campañas', Megaphone], ...(isAdmin ? [['plantillas', 'Plantillas', FileText]] : [])]
  return (
    <div>
      <PageHeader icon={MessageCircle} title="WhatsApp" subtitle="Recordatorios, conversaciones, campañas y plantillas" />
      <Tabs tabs={TABS} value={tab} onChange={setTab} />
      {tab === 'hoy' && <TodayTab />}
      {tab === 'bandeja' && <InboxTab />}
      {tab === 'campana' && <CampaignTab />}
      {tab === 'plantillas' && <TemplatesTab />}
    </div>
  )
}

// ── Centro de recordatorios ──────────────────
function TodayTab() {
  const s = useSettings()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(new Set())

  useEffect(() => {
    if (!s.center) return
    let cancelled = false
    const today = startOfDay(new Date())
    const followFrom = addMinutes(today, -s.crmSettings.followup_days * 24 * 60)
    Promise.all([
      loadUpcomingAppointments({ centerId: s.center.id, from: followFrom, to: addMinutes(today, 48 * 60) }),
      loadBirthdays(),
      loadInactiveClients(s.crmSettings.inactive_days),
      loadFutureClientIds(),
      loadSentToday(['reminder', 'pre', 'post', 'followup', 'birthday', 'reactivation']),
    ]).then(([appts, birthdays, inactive, future, sentToday]) => {
      if (cancelled) return
      const tomorrow = addMinutes(today, 24 * 60)
      const followDay = followFrom
      setSent(new Set(sentToday.map((m) => `${m.kind}:${m.appointment_id || m.client_id}`)))
      setData({
        tomorrow: appts.filter((a) => new Date(a.starts_at) >= tomorrow && ['confirmed', 'pending'].includes(a.status)),
        doneToday: appts.filter((a) => new Date(a.starts_at) >= today && new Date(a.starts_at) < tomorrow && a.status === 'completed'),
        followUp: appts.filter((a) => new Date(a.starts_at) >= followDay && new Date(a.starts_at) < addMinutes(followDay, 24 * 60) && a.status === 'completed'),
        birthdays: birthdays.filter((c) => isBirthday(c.birth_date)),
        inactive: inactive.filter((c) => !future.has(c.id) && c.marketing_opt_in),
      })
    }).catch((e) => { if (!cancelled) setError(friendlyError(e)) })
    return () => { cancelled = true }
  }, [s.center, s.crmSettings])

  if (!data) return error ? <ErrorBox error={error} /> : <Spinner />

  const tpl = (k) => s.templatesByKey[k]
  const apptItem = (kind, a, extra = {}) => ({
    key: `${kind}:${a.id}`, kind, clientId: a.client?.id, appointmentId: a.id, name: a.client?.full_name, phone: a.client?.phone,
    detail: `${fmtDate(a.starts_at)} ${fmtTime(a.starts_at)} · ${a.service?.name || 'Sin tratamiento'}`,
    text: fillTemplate(tpl(kind)?.body, { ...varsFor({ client: a.client, appointment: a, service: a.service, center: s.center }), ...extra }),
    auto: kind === 'reminder' ? Boolean(a.reminder_sent_at) : false,
  })

  const sections = [
    {
      icon: CalendarClock,
      title: 'Recordatorio de las citas de mañana',
      hint: 'Con WhatsApp conectado, salen solos (con botones de confirmar). Aquí ves si ya se han enviado.',
      items: data.tomorrow.map((a) => ({
        ...apptItem('reminder', a),
        text: `Hola ${(a.client?.full_name || '').split(' ')[0]}, te recordamos tu cita de ${a.service?.name || 'tratamiento'} en ${s.center.name} mañana a las ${fmtTime(a.starts_at)}. ¿Nos confirmas que vienes?`,
        confirmed: Boolean(a.client_confirmed_at),
      })),
    },
    {
      icon: ClipboardList,
      title: 'Indicaciones antes del tratamiento (citas de mañana)',
      hint: 'Solo tratamientos con indicaciones previas (Ajustes → Tratamientos).',
      items: data.tomorrow.filter((a) => a.service?.pre_instructions).map((a) => apptItem('pre', a, { indicaciones: a.service.pre_instructions })),
    },
    {
      icon: Sparkles,
      title: 'Indicaciones después del tratamiento (realizadas hoy)',
      items: data.doneToday.filter((a) => a.service?.post_instructions).map((a) => apptItem('post', a, { indicaciones: a.service.post_instructions })),
    },
    {
      icon: HeartHandshake,
      title: `Seguimiento (visitas de hace ${s.crmSettings.followup_days} días)`,
      items: data.followUp.map((a) => apptItem('followup', a)),
    },
    {
      icon: Cake,
      title: 'Cumpleaños de hoy',
      items: data.birthdays.map((c) => ({
        key: `birthday:${c.id}`, kind: 'birthday', clientId: c.id, name: c.full_name, phone: c.phone, detail: '',
        text: fillTemplate(tpl('birthday')?.body, varsFor({ client: c, center: s.center })),
      })),
    },
    {
      icon: UserRoundX,
      title: `Reactivación (sin venir más de ${s.crmSettings.inactive_days} días y sin cita)`,
      hint: 'Solo clientas que han aceptado recibir promociones.',
      items: data.inactive.slice(0, 30).map((c) => ({
        key: `reactivation:${c.id}`, kind: 'reactivation', clientId: c.id, name: c.full_name, phone: c.phone,
        detail: `Última visita ${fmtDate(c.last_visit_at)}`,
        text: fillTemplate(tpl('reactivation')?.body, varsFor({ client: c, center: s.center })),
      })),
    },
  ]

  async function sendManual(item) {
    window.open(waLink(item.phone, item.text), '_blank', 'noopener')
    try {
      await logManualMessage({ clientId: item.clientId, appointmentId: item.appointmentId, kind: item.kind, body: item.text, phone: item.phone })
      setSent((prev) => new Set(prev).add(item.key))
    } catch (e) { setError(friendlyError(e)) }
  }

  return (
    <div className="space-y-6">
      <ErrorBox error={error} />
      {sections.map((sec) => (
        <section key={sec.title} className="card p-5">
          <h2 className="flex items-center gap-2.5 font-semibold"><span className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent-soft text-accent"><sec.icon size={15} /></span>{sec.title}<span className="rounded-full bg-subtle px-2 py-0.5 text-xs font-medium text-muted">{sec.items.length}</span></h2>
          {sec.hint && <p className="mb-2 text-xs text-muted">{sec.hint}</p>}
          {sec.items.length === 0 ? <p className="mt-2 text-sm text-muted">Nada pendiente.</p> : (
            <ul className="mt-2 divide-y divide-line">
              {sec.items.map((it) => {
                const done = sent.has(it.key) || it.auto
                return (
                  <li key={it.key} className="flex flex-wrap items-start justify-between gap-3 py-3 text-sm">
                    <div className="min-w-0 flex-1">
                      <Link to={`/clientas/${it.clientId}`} className="font-semibold hover:underline">{it.name}</Link>
                      {it.detail && <span className="text-muted"> · {it.detail}</span>}
                      {it.confirmed && <span className="ml-2 text-xs font-semibold text-emerald-700">Ha confirmado</span>}
                      <p className="mt-1 whitespace-pre-line text-muted">{it.text}</p>
                    </div>
                    {!it.phone ? <span className="text-[13px] text-muted">Sin teléfono</span> : done ? (
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700"><CheckCheck size={14} />Enviado</span>
                    ) : (
                      <button className="btn-ghost" onClick={() => sendManual(it)}><Send size={15} />Enviar por WhatsApp</button>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      ))}
    </div>
  )
}

// ── Conversaciones ──────────────────────────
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
