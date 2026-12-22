import { Bot, FileSignature, Landmark, Building2, DoorOpen, Pencil, Plus, Settings, SlidersHorizontal, Sparkles, Tags, Ticket, Users, Zap } from 'lucide-react'
import { useState } from 'react'
import { Navigate } from 'react-router-dom'
import { useUrlTab } from '../lib/urlTab'
import { useAuth } from '../lib/auth'
import { useSettings } from '../lib/settings'
import { deleteRow, saveRow, saveSetting, setServiceProducts, setStaffCenters } from '../lib/data'
import { callApi } from '../lib/supabase'
import { friendlyError } from '../lib/errors'
import { ROLES, fmtMoney } from '../lib/format'
import { WEEKDAYS, formatDayHours, parseDayHours } from '../lib/hours'
import { Empty, ErrorBox, Field, Modal, PageHeader, Tabs } from '../components/ui'
import WaText from '../components/WaText'
import BillingTab from '../components/BillingSettings'
import ConsentSettings from '../components/ConsentSettings'

const TABS = [
  ['centers', 'Clínica', Building2],
  ['rooms', 'Cabinas', DoorOpen],
  ['machines', 'Máquinas', Zap],
  ['services', 'Tratamientos', Sparkles],
  ['staff', 'Equipo', Users],
  ['categories', 'Categorías', Tags],
  ['packages', 'Bonos', Ticket],
  ['consentimientos', 'Consentimientos', FileSignature],
  ['facturacion', 'Facturación', Landmark],
  ['ai', 'IA de WhatsApp', Bot],
  ['general', 'General', SlidersHorizontal],
]

export default function SettingsPage() {
  const { isAdmin } = useAuth()
  const s = useSettings()
  const [tab, setTab] = useUrlTab('centers', TABS.map((t) => t[0]))
  const [editing, setEditing] = useState(null)
  if (!isAdmin) return <Navigate to="/agenda" replace />

  return (
    <div>
      <PageHeader icon={Settings} title="Ajustes" subtitle={`${s.center?.name || ''}: datos de la clínica, cabinas, máquinas, tratamientos, equipo y bonos. Cada clínica tiene los suyos.`} />
      <Tabs tabs={TABS} value={tab} onChange={setTab} />
      {tab === 'centers' && <CentersTab onEdit={setEditing} />}
      {tab === 'rooms' && <SimpleTab table="rooms" title="cabina" onEdit={setEditing} />}
      {tab === 'machines' && <SimpleTab table="machines" title="máquina" onEdit={setEditing} />}
      {tab === 'services' && <ServicesTab onEdit={setEditing} />}
      {tab === 'staff' && <StaffTab onEdit={setEditing} />}
      {tab === 'categories' && <CategoriesTab onEdit={setEditing} />}
      {tab === 'packages' && <PackagesTab onEdit={setEditing} />}
      {tab === 'consentimientos' && <ConsentSettings />}
      {tab === 'facturacion' && <BillingTab />}
      {tab === 'ai' && <AiTab />}
      {tab === 'general' && <GeneralTab />}

      {editing?.table === 'centers' && <CenterModal row={editing.row} onClose={() => setEditing(null)} />}
      {['rooms', 'machines'].includes(editing?.table) && <SimpleModal table={editing.table} row={editing.row} onClose={() => setEditing(null)} />}
      {editing?.table === 'services' && <ServiceModal row={editing.row} onClose={() => setEditing(null)} />}
      {editing?.table === 'staff' && <StaffModal row={editing.row} onClose={() => setEditing(null)} />}
      {editing?.table === 'client_categories' && <CategoryModal row={editing.row} onClose={() => setEditing(null)} />}
      {editing?.table === 'package_types' && <PackageTypeModal row={editing.row} onClose={() => setEditing(null)} />}
    </div>
  )
}

// ── Listas ───────────────────────────────────
function ListCard({ rows, empty, onNew, newLabel, render }) {
  return (
    <div className="space-y-3">
      <button className="btn-primary" onClick={onNew}><Plus size={16} />{newLabel.replace(/^\+ /, '')}</button>
      {rows.length === 0 ? <Empty title={empty} /> : (
        <div className="card divide-y divide-line">{rows.map(render)}</div>
      )}
    </div>
  )
}

function Row({ title, subtitle, inactive, onClick }) {
  return (
    <button onClick={onClick} className="flex w-full items-center justify-between gap-4 px-5 py-3.5 text-left hover:bg-subtle/60">
      <span>
        <span className={`font-semibold ${inactive ? 'text-muted line-through' : ''}`}>{title}</span>
        {subtitle && <span className="block text-sm text-muted">{subtitle}</span>}
      </span>
      <Pencil size={15} className="text-muted" />
    </button>
  )
}

function CentersTab({ onEdit }) {
  const s = useSettings()
  const { staff: me } = useAuth()
  const rows = [...s.centers].sort((a, b) => (a.id === s.center?.id ? -1 : b.id === s.center?.id ? 1 : a.name.localeCompare(b.name)))
  return (
    <div className="space-y-3">
      {me?.is_manager && <button className="btn-primary" onClick={() => onEdit({ table: 'centers', row: null })}><Plus size={16} />Nueva clínica</button>}
      <div className="card divide-y divide-line">
        {rows.map((c) => (
          <Row key={c.id} title={`${c.brand?.name || c.name}${c.id === s.center?.id ? ' · la que estás viendo' : ''}`}
            subtitle={[c.address, c.booking_enabled ? 'Reserva online activa' : 'Sin reserva online'].filter(Boolean).join(' · ')}
            inactive={!c.active} onClick={() => onEdit({ table: 'centers', row: c })} />
        ))}
      </div>
    </div>
  )
}

function SimpleTab({ table, title, onEdit }) {
  const s = useSettings()
  const centerName = (id) => s.centers.find((c) => c.id === id)?.name
  return (
    <ListCard
      rows={s[table]}
      empty={`Todavía no hay ninguna ${title}`}
      newLabel={`+ Nueva ${title}`}
      onNew={() => onEdit({ table, row: null })}
      render={(r) => <Row key={r.id} title={r.name} subtitle={centerName(r.center_id)} inactive={!r.active} onClick={() => onEdit({ table, row: r })} />}
    />
  )
}

function ServicesTab({ onEdit }) {
  const s = useSettings()
  return (
    <ListCard
      rows={s.services}
      empty="Añade los tratamientos que se pueden reservar"
      newLabel="+ Nuevo tratamiento"
      onNew={() => onEdit({ table: 'services', row: null })}
      render={(x) => (
        <Row
          key={x.id}
          title={`${x.area === 'medicina' ? 'Medicina estética' : 'Estética'} · ${x.category} · ${x.name}`}
          subtitle={`${x.duration_min} min · ${fmtMoney(x.price)}${x.machine_id ? ` · ${s.machinesById[x.machine_id]?.name}` : ''}${x.online_booking ? ' · reserva web y WhatsApp' : ''}`}
          inactive={!x.active}
          onClick={() => onEdit({ table: 'services', row: x })}
        />
      )}
    />
  )
}

function StaffTab({ onEdit }) {
  const s = useSettings()
  return (
    <ListCard
      rows={s.staff}
      empty="No hay nadie en el equipo"
      newLabel="+ Dar de alta a una persona"
      onNew={() => onEdit({ table: 'staff', row: null })}
      render={(p) => <Row key={p.id} title={p.full_name} subtitle={`${ROLES[p.role]} · ${p.email || ''}`} inactive={!p.active} onClick={() => onEdit({ table: 'staff', row: p })} />}
    />
  )
}

// ── Formularios ──────────────────────────────
function useSave(table, onClose) {
  const s = useSettings()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const save = async (row, { keepOpen = false } = {}) => {
    setBusy(true); setError('')
    let saved = null
    try {
      saved = await saveRow(table, row)
      if (!keepOpen) { await s.reload(); onClose() }
    } catch (e) { setError(friendlyError(e)) }
    setBusy(false)
    return saved
  }
  return { busy, error, setError, save }
}

const footer = (onClose, formId, busy) => (
  <>
    <button type="button" className="btn-ghost" onClick={onClose}>Cancelar</button>
    <button form={formId} className="btn-primary" disabled={busy}>{busy ? 'Guardando…' : 'Guardar'}</button>
  </>
)

function CenterModal({ row, onClose }) {
  const { busy, error, setError, save } = useSave('centers', onClose)
  const [form, setForm] = useState({
    name: row?.name || '', address: row?.address || '', phone: row?.phone || '', active: row?.active ?? true,
    slug: row?.slug || '', brand_name: row?.brand?.name || '', website: row?.website || '', email: row?.email || '',
    gift_prefix: row?.brand?.gift_prefix || '', booking_enabled: row?.booking_enabled ?? false, wa_phone_id: row?.wa_phone_id || '', review_url: row?.review_url || '',
    hours: Object.fromEntries(WEEKDAYS.map((_, i) => [String(i + 1), formatDayHours(row?.opening_hours?.[String(i + 1)] ?? (i < 5 ? [['09:00', '20:30']] : []))])),
  })
  function submit(e) {
    e.preventDefault()
    const opening_hours = {}
    try {
      for (const [k, v] of Object.entries(form.hours)) {
        const r = parseDayHours(v)
        if (r.length) opening_hours[k] = r
      }
    } catch (err) { return setError(err.message) }
    const prefix = form.gift_prefix.trim().toUpperCase()
    if (prefix && !/^[A-Z]{2}$/.test(prefix)) return setError('El prefijo de las tarjetas regalo son 2 letras, por ejemplo SG.')
    save({
      ...(row ? { id: row.id } : { slug: form.slug.trim().toLowerCase() || null }),
      name: form.name.trim(), address: form.address || null, phone: form.phone || null, active: form.active, opening_hours,
      website: form.website.trim() || null, email: form.email.trim() || null, booking_enabled: form.booking_enabled,
      wa_phone_id: form.wa_phone_id.trim() || null, review_url: form.review_url.trim() || null,
      brand: { ...(row?.brand || {}), name: form.brand_name.trim() || null, gift_prefix: prefix || null },
    })
  }
  return (
    <Modal title={row ? `Editar ${row.brand?.name || row.name}` : 'Nueva clínica'} onClose={onClose} footer={footer(onClose, 'center-form', busy)} wide>
      <form id="center-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field label="Nombre interno"><input className="input" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Viladecans" /></Field>
        <Field label="Nombre de la marca" hint="El que ven las clientas en mensajes y tickets."><input className="input" value={form.brand_name} onChange={(e) => setForm({ ...form, brand_name: e.target.value })} placeholder="Clíniques Segalà" /></Field>
        {!row && <Field label="Identificador" hint="segala o vela: decide el logo y los colores."><input className="input" value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} /></Field>}
        <Field label="Teléfono"><input className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
        <Field label="Email"><input className="input" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></Field>
        <Field label="Web"><input className="input" value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} placeholder="https://www.esteticasegala.com" /></Field>
        <Field label="Dirección" className="sm:col-span-2"><input className="input" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></Field>
        <Field label="Prefijo de las tarjetas regalo" hint="2 letras: SG-XXXX-XXXX."><input className="input uppercase" maxLength={2} value={form.gift_prefix} onChange={(e) => setForm({ ...form, gift_prefix: e.target.value })} placeholder="SG" /></Field>
        <Field label="Número de WhatsApp en Meta" hint="Lo da Meta al conectar el número oficial de la clínica."><input className="input" value={form.wa_phone_id} onChange={(e) => setForm({ ...form, wa_phone_id: e.target.value })} placeholder="Identificador del número" /></Field>
        <Field label="Enlace para dejar reseña en Google" className="sm:col-span-2" hint="Se envía a las clientas que valoran su visita con un 4 o un 5. Está en el perfil de Google de la clínica → «Pedir reseñas»."><input className="input" value={form.review_url} onChange={(e) => setForm({ ...form, review_url: e.target.value })} placeholder="https://g.page/r/…/review" /></Field>
        <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" checked={form.booking_enabled} onChange={(e) => setForm({ ...form, booking_enabled: e.target.checked })} /> Reserva online activa en la web de la clínica</label>
        <div className="sm:col-span-2">
          <span className="label">Horario</span>
          <p className="mb-2 text-xs text-muted">Ejemplo: 09:00-14:00, 16:00-20:30. Escribe «Cerrado» si no abre.</p>
          <div className="grid gap-2">
            {WEEKDAYS.map((d, i) => (
              <label key={d} className="grid grid-cols-[110px_1fr] items-center gap-3 text-sm">
                {d}
                <input className="input" value={form.hours[String(i + 1)]} onChange={(e) => setForm({ ...form, hours: { ...form.hours, [String(i + 1)]: e.target.value } })} />
              </label>
            ))}
          </div>
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} /> Activo</label>
      </form>
      <div className="mt-4"><ErrorBox error={error} /></div>
    </Modal>
  )
}

function SimpleModal({ table, row, onClose }) {
  const s = useSettings()
  const { busy, error, save } = useSave(table, onClose)
  const [form, setForm] = useState({ name: row?.name || '', center_id: row?.center_id || s.center?.id || '', active: row?.active ?? true, notes: row?.notes || '' })
  const label = table === 'rooms' ? 'cabina' : 'máquina'
  function submit(e) {
    e.preventDefault()
    save({ ...(row ? { id: row.id } : {}), name: form.name.trim(), center_id: form.center_id, active: form.active, ...(table === 'machines' ? { notes: form.notes || null } : {}) })
  }
  return (
    <Modal title={row ? `Editar ${label}` : `Nueva ${label} en ${s.center?.name || ''}`} onClose={onClose} footer={footer(onClose, 'simple-form', busy)}>
      <form id="simple-form" onSubmit={submit} className="grid gap-4">
        <Field label="Nombre"><input className="input" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoFocus /></Field>
        {table === 'machines' && <Field label="Notas"><input className="input" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Modelo, revisión…" /></Field>}
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} /> Activa</label>
      </form>
      <div className="mt-4"><ErrorBox error={error} /></div>
    </Modal>
  )
}

function ServiceModal({ row, onClose }) {
  const s = useSettings()
  const { busy, error, setError, save } = useSave('services', onClose)
  const [form, setForm] = useState({
    name: row?.name || '', area: row?.area || 'estetica', category: row?.category || 'Facial', duration_min: row?.duration_min || 60,
    price: row?.price ?? '', machine_id: row?.machine_id || '', color: row?.color || '#8b6a48',
    booksy_service_id: row?.booksy_service_id || '', active: row?.active ?? true,
    pre_instructions: row?.pre_instructions || '', post_instructions: row?.post_instructions || '',
    online_booking: row?.online_booking ?? true, online_description: row?.online_description || '',
    commission_pct: row?.commission_pct ?? '', vat_rate: String(row?.vat_rate ?? 21), recall_days: row?.recall_days ?? '',
  })
  const [items, setItems] = useState(() => (row ? s.serviceProducts.filter((x) => x.service_id === row.id).map((x) => ({ product_id: x.product_id, qty: x.qty })) : []))
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })
  async function submit(e) {
    e.preventDefault()
    const saved = await save({
      ...(row ? { id: row.id } : {}),
      name: form.name.trim(), area: form.area, category: form.category.trim() || 'General', duration_min: Number(form.duration_min),
      price: form.price === '' ? null : Number(form.price), machine_id: form.machine_id || null, color: form.color,
      booksy_service_id: form.booksy_service_id || null, active: form.active,
      pre_instructions: form.pre_instructions || null, post_instructions: form.post_instructions || null,
      online_booking: form.online_booking, online_description: form.online_description.trim() || null,
      commission_pct: form.commission_pct === '' ? null : Number(form.commission_pct), vat_rate: Number(form.vat_rate),
      recall_days: form.recall_days === '' ? null : Number(form.recall_days),
    }, { keepOpen: true })
    if (saved) {
      try { await setServiceProducts(saved.id, items); await s.reload(); onClose() } catch (err) { setError(friendlyError(err)) }
    }
  }
  return (
    <Modal title={row ? 'Editar tratamiento' : 'Nuevo tratamiento'} onClose={onClose} footer={footer(onClose, 'service-form', busy)}>
      <form id="service-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field label="Nombre" className="sm:col-span-2"><input className="input" required value={form.name} onChange={set('name')} autoFocus /></Field>
        <Field label="Área" hint="Decide en qué desplegable sale al hacer un ticket.">
          <select className="input" value={form.area} onChange={set('area')}>
            <option value="medicina">Medicina estética</option>
            <option value="estetica">Estética</option>
          </select>
        </Field>
        <Field label="Categoría"><input className="input" value={form.category} onChange={set('category')} placeholder="Facial, Corporal, Láser…" /></Field>
        <Field label="Duración (min)"><input type="number" min="5" step="5" className="input" required value={form.duration_min} onChange={set('duration_min')} /></Field>
        <Field label="Precio (€)"><input type="number" min="0" step="0.01" className="input" value={form.price} onChange={set('price')} /></Field>
        <Field label="IVA" hint="Lo confirma la gestoría: la estética va al 21 %; algunos tratamientos médicos pueden ir exentos."><select className="input" value={form.vat_rate} onChange={set('vat_rate')}>
            <option value="21">21 % (general)</option>
            <option value="10">10 %</option>
            <option value="4">4 %</option>
            <option value="0">Exento (0 %)</option>
          </select></Field>
        <Field label="Color en la agenda"><input type="color" className="input h-11 p-1" value={form.color} onChange={set('color')} /></Field>
        <Field label="Máquina que necesita" className="sm:col-span-2" hint="Si la eliges, la agenda no deja reservar la máquina dos veces a la vez.">
          <select className="input" value={form.machine_id} onChange={set('machine_id')}>
            <option value="">— Ninguna —</option>
            {s.machines.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </Field>
        <Field label="Recordar volver a los… (días)" hint="Ej.: toxina 120, rellenos 365. Ese día le llega un WhatsApp para pedir cita. Vacío = no se recuerda."><input type="number" min="7" max="730" className="input" value={form.recall_days} onChange={set('recall_days')} /></Field>
        <Field label="Comisión (%)" hint="Si lo dejas vacío, se usa el % de cada profesional."><input type="number" min="0" max="100" step="0.5" className="input" value={form.commission_pct} onChange={set('commission_pct')} /></Field>
        <Field label="Código en Booksy" hint="Se rellena al conectar Booksy."><input className="input" value={form.booksy_service_id} onChange={set('booksy_service_id')} /></Field>
        <Field label="Indicaciones antes del tratamiento" className="sm:col-span-2" hint="Se mandan por WhatsApp el día antes."><textarea className="input min-h-16" value={form.pre_instructions} onChange={set('pre_instructions')} placeholder="Ej.: rasurar la zona 24 h antes, no tomar el sol…" /></Field>
        <Field label="Indicaciones después del tratamiento" className="sm:col-span-2"><textarea className="input min-h-16" value={form.post_instructions} onChange={set('post_instructions')} placeholder="Ej.: crema hidratante, evitar el sol 48 h…" /></Field>
        <div className="sm:col-span-2">
          <span className="label">Productos que gasta (se descuentan del stock al marcarla como realizada)</span>
          <div className="space-y-2">
            {items.map((it, i) => (
              <div key={i} className="flex gap-2">
                <select className="input" value={it.product_id} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, product_id: e.target.value } : x)))}>
                  <option value="">— Producto —</option>
                  {s.products.filter((p) => p.active).map((p) => <option key={p.id} value={p.id}>{p.name} ({p.unit})</option>)}
                </select>
                <input type="number" min="0" step="0.1" className="input w-28" value={it.qty} onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, qty: e.target.value } : x)))} />
                <button type="button" className="btn-ghost" onClick={() => setItems(items.filter((_, j) => j !== i))} aria-label="Quitar">✕</button>
              </div>
            ))}
            <button type="button" className="text-xs font-semibold text-accent hover:underline" onClick={() => setItems([...items, { product_id: '', qty: 1 }])}>+ Añadir producto</button>
          </div>
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.active} onChange={set('active')} /> Se puede reservar</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.online_booking} onChange={set('online_booking')} /> Se puede reservar desde la web y por WhatsApp (IA)</label>
        {form.online_booking && <Field label="Descripción para la web" className="sm:col-span-2" hint="Una frase corta que ve la clienta al elegir el tratamiento."><input className="input" value={form.online_description} onChange={set('online_description')} placeholder="Limpieza profunda con extracción e hidratación." /></Field>}
      </form>
      <div className="mt-4"><ErrorBox error={error} /></div>
    </Modal>
  )
}

function StaffModal({ row, onClose }) {
  const s = useSettings()
  const { staff: me } = useAuth()
  const [form, setForm] = useState({ full_name: row?.full_name || '', email: row?.email || '', role: row?.role || 'profesional', color: row?.color || '#8b6a48', active: row?.active ?? true, commission_pct: row?.commission_pct ?? 0, is_manager: row?.is_manager ?? false })
  // Clínicas que puede gestionar quien edita (gerencia: todas; administración: las suyas)
  const manageable = s.activeCenters.map((c) => c.id)
  const [centerIds, setCenterIds] = useState(() => (row ? (s.staffCenters || []).filter((x) => x.staff_id === row.id).map((x) => x.center_id) : [s.center?.id].filter(Boolean)))
  const toggleCenter = (id) => setCenterIds((v) => (v.includes(id) ? v.filter((x) => x !== id) : [...v, id]))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })

  async function submit(e) {
    e.preventDefault()
    if (row?.id === me.id && (form.role !== 'admin' || !form.active)) return setError('No puedes quitarte a ti misma el acceso de administración.')
    if (!form.is_manager && centerIds.length === 0) return setError('Elige al menos una clínica.')
    setBusy(true); setError('')
    try {
      if (row) {
        await saveRow('staff', { id: row.id, full_name: form.full_name.trim(), role: form.role, color: form.color, active: form.active, commission_pct: Number(form.commission_pct) || 0, ...(me.is_manager ? { is_manager: form.is_manager } : {}) })
        await setStaffCenters(row.id, centerIds, manageable)
        await s.reload(); onClose()
      } else {
        await callApi('/api/staff/invite', { body: { full_name: form.full_name.trim(), email: form.email.trim(), role: form.role, color: form.color, center_ids: centerIds, is_manager: form.is_manager } })
        await s.reload()
        setDone(`Hemos enviado una invitación a ${form.email}. Al abrirla elegirá su contraseña.`)
      }
    } catch (err) { setError(friendlyError(err)) }
    setBusy(false)
  }

  return (
    <Modal title={row ? 'Editar persona' : 'Dar de alta a una persona'} onClose={onClose} footer={done ? <button className="btn-primary" onClick={onClose}>Hecho</button> : footer(onClose, 'staff-form', busy)}>
      {done ? <p className="text-sm">{done}</p> : (
        <form id="staff-form" onSubmit={submit} className="grid gap-4">
          <Field label="Nombre"><input className="input" required value={form.full_name} onChange={set('full_name')} autoFocus /></Field>
          <Field label="Email" hint={row ? 'El email no se puede cambiar aquí.' : 'Le llegará una invitación a este email.'}>
            <input className="input" type="email" required disabled={Boolean(row)} value={form.email} onChange={set('email')} />
          </Field>
          <Field label="Permisos" hint="Recepción no ve los datos de salud. Solo administración cambia los ajustes.">
            <select className="input" value={form.role} onChange={set('role')}>
              {Object.entries(ROLES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Field>
          <Field label="Clínicas en las que trabaja" hint="Solo verá las clientas, la agenda y la caja de estas clínicas.">
            <div className="flex flex-wrap gap-2">
              {s.activeCenters.map((c) => (
                <label key={c.id} className={`flex cursor-pointer items-center gap-2 rounded-[9px] border px-3 py-2 text-sm ${centerIds.includes(c.id) ? 'border-accent bg-accent-soft' : 'border-line'}`}>
                  <input type="checkbox" checked={centerIds.includes(c.id)} onChange={() => toggleCenter(c.id)} />{c.brand?.name || c.name}
                </label>
              ))}
            </div>
          </Field>
          {me.is_manager && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.is_manager} onChange={set('is_manager')} /> Gerencia: ve y gestiona todas las clínicas</label>}
          <Field label="Color en la agenda"><input type="color" className="input h-11 p-1" value={form.color} onChange={set('color')} /></Field>
          {row && <Field label="Comisión por defecto (%)" hint="Se usa en los tratamientos que no tienen su propio %."><input type="number" min="0" max="100" step="0.5" className="input" value={form.commission_pct} onChange={set('commission_pct')} /></Field>}
          {row && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.active} onChange={set('active')} /> Puede entrar al CRM</label>}
        </form>
      )}
      <div className="mt-4"><ErrorBox error={error} /></div>
    </Modal>
  )
}

// ── Categorías de clientas ────────────────────
function CategoriesTab({ onEdit }) {
  const s = useSettings()
  return (
    <ListCard
      rows={s.categories}
      empty="Crea categorías como Oro, Plata o Bronce (o las que uséis)"
      newLabel="+ Nueva categoría"
      onNew={() => onEdit({ table: 'client_categories', row: null })}
      render={(c) => (
        <button key={c.id} onClick={() => onEdit({ table: 'client_categories', row: c })} className="flex w-full items-center justify-between gap-4 px-5 py-3.5 text-left hover:bg-subtle/60">
          <span className="flex items-center gap-3"><span className="h-4 w-4 rounded-full" style={{ background: c.color }} /><span><b>{c.name}</b>{c.description && <span className="block text-sm text-muted">{c.description}</span>}</span></span>
          <span className="text-sm font-semibold text-accent">Editar</span>
        </button>
      )}
    />
  )
}

function CategoryModal({ row, onClose }) {
  const s = useSettings()
  const { busy, error, setError, save } = useSave('client_categories', onClose)
  const [form, setForm] = useState({ name: row?.name || '', color: row?.color || '#8b6a48', description: row?.description || '', sort_order: row?.sort_order ?? s.categories.length })
  async function remove() {
    if (!confirm('¿Borrar esta categoría? Las clientas que la tengan se quedarán sin categoría.')) return
    try { await deleteRow('client_categories', row.id); await s.reload(); onClose() } catch (e) { setError(friendlyError(e)) }
  }
  return (
    <Modal title={row ? 'Editar categoría' : 'Nueva categoría'} onClose={onClose} footer={<>{row && <button className="btn-danger mr-auto" onClick={remove}>Borrar</button>}{footer(onClose, 'cat-form', busy)}</>}>
      <form id="cat-form" onSubmit={(e) => { e.preventDefault(); save({ ...(row ? { id: row.id } : {}), name: form.name.trim(), color: form.color, description: form.description || null, sort_order: Number(form.sort_order) || 0 }) }} className="grid gap-4 sm:grid-cols-2">
        <Field label="Nombre"><input className="input" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoFocus /></Field>
        <Field label="Color"><input type="color" className="input h-11 p-1" value={form.color} onChange={(e) => setForm({ ...form, color: e.target.value })} /></Field>
        <Field label="Descripción" className="sm:col-span-2"><input className="input" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Ej.: más de 10 visitas al año" /></Field>
        <Field label="Orden"><input type="number" className="input" value={form.sort_order} onChange={(e) => setForm({ ...form, sort_order: e.target.value })} /></Field>
      </form>
      <div className="mt-4"><ErrorBox error={error} /></div>
    </Modal>
  )
}

// ── Tipos de bono ─────────────────────────────
function PackagesTab({ onEdit }) {
  const s = useSettings()
  return (
    <ListCard
      rows={s.packageTypes}
      empty="Crea los bonos que vendéis (p. ej. 6 sesiones de láser)"
      newLabel="+ Nuevo bono"
      onNew={() => onEdit({ table: 'package_types', row: null })}
      render={(t) => <Row key={t.id} title={t.name} subtitle={`${t.sessions} sesiones · ${fmtMoney(t.price)}${t.service_id ? ` · ${s.servicesById[t.service_id]?.name}` : ''}${t.validity_days ? ` · válido ${t.validity_days} días` : ''}`} inactive={!t.active} onClick={() => onEdit({ table: 'package_types', row: t })} />}
    />
  )
}

function PackageTypeModal({ row, onClose }) {
  const s = useSettings()
  const { busy, error, save } = useSave('package_types', onClose)
  const [form, setForm] = useState({ name: row?.name || '', service_id: row?.service_id || '', sessions: row?.sessions || 6, price: row?.price ?? '', validity_days: row?.validity_days ?? 365, active: row?.active ?? true, vat_rate: String(row?.vat_rate ?? 21) })
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })
  return (
    <Modal title={row ? 'Editar bono' : 'Nuevo bono'} onClose={onClose} footer={footer(onClose, 'pkt-form', busy)}>
      <form id="pkt-form" onSubmit={(e) => { e.preventDefault(); save({ ...(row ? { id: row.id } : {}), name: form.name.trim(), service_id: form.service_id || null, sessions: Number(form.sessions), price: form.price === '' ? null : Number(form.price), validity_days: form.validity_days === '' ? null : Number(form.validity_days), active: form.active, vat_rate: Number(form.vat_rate) }) }} className="grid gap-4 sm:grid-cols-2">
        <Field label="Nombre" className="sm:col-span-2"><input className="input" required value={form.name} onChange={set('name')} autoFocus placeholder="Bono 6 sesiones láser piernas" /></Field>
        <Field label="Tratamiento" className="sm:col-span-2" hint="Si lo dejas vacío, sirve para cualquier tratamiento.">
          <select className="input" value={form.service_id} onChange={set('service_id')}>
            <option value="">— Cualquiera —</option>
            {s.services.map((x) => <option key={x.id} value={x.id}>{x.category} · {x.name}</option>)}
          </select>
        </Field>
        <Field label="Sesiones"><input type="number" min="1" className="input" required value={form.sessions} onChange={set('sessions')} /></Field>
        <Field label="Precio (€)"><input type="number" min="0" step="0.01" className="input" value={form.price} onChange={set('price')} /></Field>
        <Field label="IVA"><select className="input" value={form.vat_rate} onChange={set('vat_rate')}>
            <option value="21">21 % (general)</option>
            <option value="10">10 %</option>
            <option value="4">4 %</option>
            <option value="0">Exento (0 %)</option>
          </select></Field>
        <Field label="Validez (días)" hint="Vacío = no caduca."><input type="number" min="1" className="input" value={form.validity_days} onChange={set('validity_days')} /></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.active} onChange={set('active')} /> Se puede vender</label>
      </form>
      <div className="mt-4"><ErrorBox error={error} /></div>
    </Modal>
  )
}

// ── General ───────────────────────────────────
function GeneralTab() {
  const s = useSettings()
  const [crm, setCrm] = useState(s.crmSettings)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [error, setError] = useState('')
  async function submit(e) {
    e.preventDefault()
    setBusy(true); setError(''); setMsg('')
    try {
      await saveSetting('crm', { inactive_days: Number(crm.inactive_days) || 90, followup_days: Number(crm.followup_days) || 2, gift_card_months: Number(crm.gift_card_months) || 12 })
      await s.reload(); setMsg('Guardado.')
    } catch (err) { setError(friendlyError(err)) }
    setBusy(false)
  }
  return (
    <form onSubmit={submit} className="card grid max-w-2xl gap-4 p-5 sm:grid-cols-2">
      <p className="text-sm text-muted sm:col-span-2">Estos ajustes son solo de {s.center?.brand?.name || s.center?.name}. El nombre, el logo y la reserva online se cambian en la pestaña Clínica.</p>
      <Field label="Días sin venir para considerarla inactiva"><input type="number" min="15" className="input" value={crm.inactive_days} onChange={(e) => setCrm({ ...crm, inactive_days: e.target.value })} /></Field>
      <Field label="Días después de la visita para el seguimiento"><input type="number" min="1" className="input" value={crm.followup_days} onChange={(e) => setCrm({ ...crm, followup_days: e.target.value })} /></Field>
      <Field label="Meses de validez de las tarjetas regalo" hint="Se puede cambiar en cada tarjeta."><input type="number" min="1" max="60" className="input" value={crm.gift_card_months} onChange={(e) => setCrm({ ...crm, gift_card_months: e.target.value })} /></Field>
      <div className="flex items-center gap-3 sm:col-span-2"><button className="btn-primary" disabled={busy}>Guardar</button>{msg && <span className="text-sm text-emerald-700">{msg}</span>}</div>
      <div className="sm:col-span-2"><ErrorBox error={error} /></div>
    </form>
  )
}

// ── IA de WhatsApp ───────────────────────────
const AI_INFO_EXAMPLE = `Formas de pago: tarjeta, efectivo y Bizum.
Parking: zona azul en la calle; gratis a partir de las 20:00.
Cancelaciones: avisar con 24 h de antelación.
La primera visita de medicina estética es una valoración gratuita con la doctora.
Tarjetas regalo: se compran en la clínica o en la web.`

function AiTab() {
  const s = useSettings()
  const c = s.center || {}
  const [form, setForm] = useState({
    ai_enabled: Boolean(c.ai_enabled), ai_info: c.ai_info || '',
    pause_hours: c.ai_settings?.pause_hours ?? 12, privacy_url: c.ai_settings?.privacy_url || '',
  })
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [error, setError] = useState('')
  const bookable = s.services.filter((x) => x.active && x.online_booking)

  async function submit(e) {
    e.preventDefault()
    setBusy(true); setError(''); setMsg('')
    try {
      await saveRow('centers', {
        id: c.id, ai_enabled: form.ai_enabled, ai_info: form.ai_info.trim() || null,
        ai_settings: { ...(c.ai_settings || {}), pause_hours: Math.min(72, Math.max(1, Number(form.pause_hours) || 12)), privacy_url: form.privacy_url.trim() || null },
      })
      await s.reload(); setMsg('Guardado.')
    } catch (err) { setError(friendlyError(err)) }
    setBusy(false)
  }

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_420px]">
      <form onSubmit={submit} className="card grid content-start gap-4 p-5">
        <div>
          <p className="font-semibold">Una recepcionista que contesta el WhatsApp de {c.brand?.name || c.name} a cualquier hora</p>
          <p className="mt-1 text-sm text-muted">Responde dudas con la información de aquí y de los tratamientos, busca huecos y reserva, cambia o cancela las citas de quien le escribe. Lo médico, las quejas, los descuentos y lo que no sepa lo pasa a recepción, y lo veréis en Mensajes → Conversaciones.</p>
        </div>
        <label className="flex items-start gap-3 rounded-[10px] border border-line p-3 text-sm">
          <input type="checkbox" className="mt-0.5" checked={form.ai_enabled} onChange={(e) => setForm({ ...form, ai_enabled: e.target.checked })} />
          <span><b>Activar la IA en el WhatsApp de esta clínica</b><span className="block text-muted">Si la desactivas, los mensajes llegan a Conversaciones como siempre y no contesta nadie automáticamente.</span></span>
        </label>
        <Field label="Lo que tiene que saber además de los tratamientos" hint="Formas de pago, parking, política de cancelación, promociones vigentes… Con frases sencillas. Solo dirá lo que ponga aquí, en los tratamientos y en los datos de la clínica.">
          <textarea className="input min-h-[180px] py-2" value={form.ai_info} onChange={(e) => setForm({ ...form, ai_info: e.target.value })} placeholder={AI_INFO_EXAMPLE} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Horas que se aparta si contesta recepción" hint="Si alguien del equipo escribe en una conversación, la IA no contesta en ella durante este tiempo.">
            <input type="number" min="1" max="72" className="input" value={form.pause_hours} onChange={(e) => setForm({ ...form, pause_hours: e.target.value })} />
          </Field>
          <Field label="Enlace a la política de privacidad" hint="Se lo da a quien todavía no es clienta antes de reservar.">
            <input className="input" value={form.privacy_url} onChange={(e) => setForm({ ...form, privacy_url: e.target.value })} placeholder={`${c.website || 'https://…'}/privacidad`} />
          </Field>
        </div>
        <div className="rounded-[10px] bg-subtle px-4 py-3 text-sm">
          <b>Puede reservar por WhatsApp {bookable.length === 1 ? '1 tratamiento' : `${bookable.length} tratamientos`}: todos los del catálogo.</b>{' '}
          <span className="text-muted">Si alguno no se quiere ofrecer, se desmarca en Tratamientos («Se puede reservar desde la web y por WhatsApp»). Esos los explica y los pasa a recepción.</span>
        </div>
        <div className="flex items-center gap-3"><button className="btn-primary" disabled={busy}>Guardar</button>{msg && <span className="text-sm text-emerald-700">{msg}</span>}</div>
        <ErrorBox error={error} />
      </form>
      <AiTester />
    </div>
  )
}

/** Probar la IA como si fueras una clienta: mira la agenda de verdad, pero no reserva nada */
function AiTester() {
  const s = useSettings()
  const [msgs, setMsgs] = useState([])
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function send(e) {
    e.preventDefault()
    const body = text.trim()
    if (!body || busy) return
    const next = [...msgs, { direction: 'in', body }]
    setMsgs(next); setText(''); setBusy(true); setError('')
    try {
      const r = await callApi('/api/ai/test', { body: { centerId: s.center?.id, messages: next.map(({ direction, body: b }) => ({ direction, body: b })) } })
      setMsgs([...next, { direction: 'out', body: r.reply, note: [r.actions?.length ? r.actions.join(' · ') : null, r.handoff ? `Pasaría a recepción: ${r.handoff.reason}` : null].filter(Boolean).join(' · ') }])
    } catch (err) { setError(err.message) }
    setBusy(false)
  }
  return (
    <div className="card flex max-h-[720px] min-h-[480px] flex-col p-4">
      <div className="mb-3 flex items-center justify-between gap-2 border-b border-line pb-3">
        <div><p className="font-semibold">Probar la IA</p><p className="text-[13px] text-muted">Escribe como una clienta nueva. Mira la agenda real, pero no reserva ni cambia nada.</p></div>
        {msgs.length > 0 && <button className="btn-ghost h-8 px-3 text-[13px]" onClick={() => { setMsgs([]); setError('') }}>Empezar de nuevo</button>}
      </div>
      <ul className="flex flex-1 flex-col gap-2 overflow-y-auto">
        {msgs.length === 0 && (
          <li className="m-auto max-w-[280px] text-center text-sm text-muted">
            Prueba con «¿Cuánto cuesta una higiene facial?», «¿Tenéis hueco el jueves por la tarde?» o «¿Me puedo poner bótox si estoy embarazada?».
          </li>
        )}
        {msgs.map((m, i) => (
          <li key={i} className={`max-w-[85%] rounded-xl px-3 py-2 text-sm ${m.direction === 'in' ? 'ml-auto bg-emerald-50' : 'bg-sky-50'}`}>
            <p className="whitespace-pre-line"><WaText text={m.body} /></p>
            {m.note && <p className="mt-1 text-[11px] font-medium text-sky-800">{m.note}</p>}
          </li>
        ))}
        {busy && <li className="rounded-xl bg-sky-50 px-3 py-2 text-sm text-muted">Escribiendo…</li>}
      </ul>
      <form onSubmit={send} className="mt-3 flex gap-2 border-t border-line pt-3">
        <input className="input" placeholder="Escribe como si fueras una clienta…" value={text} onChange={(e) => setText(e.target.value)} />
        <button className="btn-primary" disabled={busy || !text.trim()}>Enviar</button>
      </form>
      <div className="mt-2"><ErrorBox error={error} /></div>
    </div>
  )
}
