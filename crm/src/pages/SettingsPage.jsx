import { Building2, DoorOpen, Pencil, Plus, Settings, SlidersHorizontal, Sparkles, Tags, Ticket, Users, Zap } from 'lucide-react'
import { useState } from 'react'
import { Navigate } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { useSettings } from '../lib/settings'
import { deleteRow, saveRow, saveSetting, setServiceProducts } from '../lib/data'
import { callApi } from '../lib/supabase'
import { friendlyError } from '../lib/errors'
import { ROLES, fmtMoney } from '../lib/format'
import { WEEKDAYS, formatDayHours, parseDayHours } from '../lib/hours'
import { Empty, ErrorBox, Field, Modal, PageHeader, Tabs } from '../components/ui'

const TABS = [
  ['centers', 'Centros', Building2],
  ['rooms', 'Cabinas', DoorOpen],
  ['machines', 'Máquinas', Zap],
  ['services', 'Tratamientos', Sparkles],
  ['staff', 'Equipo', Users],
  ['categories', 'Categorías', Tags],
  ['packages', 'Bonos', Ticket],
  ['general', 'General', SlidersHorizontal],
]

export default function SettingsPage() {
  const { isAdmin } = useAuth()
  const [tab, setTab] = useState('centers')
  const [editing, setEditing] = useState(null)
  if (!isAdmin) return <Navigate to="/agenda" replace />

  return (
    <div>
      <PageHeader icon={Settings} title="Ajustes" subtitle="Centros, cabinas, máquinas, tratamientos, equipo y bonos" />
      <Tabs tabs={TABS} value={tab} onChange={setTab} />
      {tab === 'centers' && <CentersTab onEdit={setEditing} />}
      {tab === 'rooms' && <SimpleTab table="rooms" title="cabina" onEdit={setEditing} />}
      {tab === 'machines' && <SimpleTab table="machines" title="máquina" onEdit={setEditing} />}
      {tab === 'services' && <ServicesTab onEdit={setEditing} />}
      {tab === 'staff' && <StaffTab onEdit={setEditing} />}
      {tab === 'categories' && <CategoriesTab onEdit={setEditing} />}
      {tab === 'packages' && <PackagesTab onEdit={setEditing} />}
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
  return (
    <ListCard
      rows={s.centers}
      empty="Crea el primer centro"
      newLabel="+ Nuevo centro"
      onNew={() => onEdit({ table: 'centers', row: null })}
      render={(c) => <Row key={c.id} title={c.name} subtitle={c.address} inactive={!c.active} onClick={() => onEdit({ table: 'centers', row: c })} />}
    />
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
          subtitle={`${x.duration_min} min · ${fmtMoney(x.price)}${x.machine_id ? ` · ${s.machinesById[x.machine_id]?.name}` : ''}`}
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
    save({ ...(row ? { id: row.id } : {}), name: form.name.trim(), address: form.address || null, phone: form.phone || null, active: form.active, opening_hours })
  }
  return (
    <Modal title={row ? 'Editar centro' : 'Nuevo centro'} onClose={onClose} footer={footer(onClose, 'center-form', busy)} wide>
      <form id="center-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field label="Nombre"><input className="input" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
        <Field label="Teléfono"><input className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></Field>
        <Field label="Dirección" className="sm:col-span-2"><input className="input" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></Field>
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
    <Modal title={row ? `Editar ${label}` : `Nueva ${label}`} onClose={onClose} footer={footer(onClose, 'simple-form', busy)}>
      <form id="simple-form" onSubmit={submit} className="grid gap-4">
        <Field label="Nombre"><input className="input" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoFocus /></Field>
        <Field label="Centro">
          <select className="input" required value={form.center_id} onChange={(e) => setForm({ ...form, center_id: e.target.value })}>
            <option value="">— Elige —</option>
            {s.centers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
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
    commission_pct: row?.commission_pct ?? '',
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
      commission_pct: form.commission_pct === '' ? null : Number(form.commission_pct),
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
        <Field label="Color en la agenda"><input type="color" className="input h-11 p-1" value={form.color} onChange={set('color')} /></Field>
        <Field label="Máquina que necesita" className="sm:col-span-2" hint="Si la eliges, la agenda no deja reservar la máquina dos veces a la vez.">
          <select className="input" value={form.machine_id} onChange={set('machine_id')}>
            <option value="">— Ninguna —</option>
            {s.machines.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </Field>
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
      </form>
      <div className="mt-4"><ErrorBox error={error} /></div>
    </Modal>
  )
}

function StaffModal({ row, onClose }) {
  const s = useSettings()
  const { staff: me } = useAuth()
  const [form, setForm] = useState({ full_name: row?.full_name || '', email: row?.email || '', role: row?.role || 'profesional', color: row?.color || '#8b6a48', active: row?.active ?? true, commission_pct: row?.commission_pct ?? 0 })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })

  async function submit(e) {
    e.preventDefault()
    if (row?.id === me.id && (form.role !== 'admin' || !form.active)) return setError('No puedes quitarte a ti misma el acceso de administración.')
    setBusy(true); setError('')
    try {
      if (row) {
        await saveRow('staff', { id: row.id, full_name: form.full_name.trim(), role: form.role, color: form.color, active: form.active, commission_pct: Number(form.commission_pct) || 0 })
        await s.reload(); onClose()
      } else {
        await callApi('/api/staff/invite', { body: { full_name: form.full_name.trim(), email: form.email.trim(), role: form.role, color: form.color } })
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
  const [form, setForm] = useState({ name: row?.name || '', service_id: row?.service_id || '', sessions: row?.sessions || 6, price: row?.price ?? '', validity_days: row?.validity_days ?? 365, active: row?.active ?? true })
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })
  return (
    <Modal title={row ? 'Editar bono' : 'Nuevo bono'} onClose={onClose} footer={footer(onClose, 'pkt-form', busy)}>
      <form id="pkt-form" onSubmit={(e) => { e.preventDefault(); save({ ...(row ? { id: row.id } : {}), name: form.name.trim(), service_id: form.service_id || null, sessions: Number(form.sessions), price: form.price === '' ? null : Number(form.price), validity_days: form.validity_days === '' ? null : Number(form.validity_days), active: form.active }) }} className="grid gap-4 sm:grid-cols-2">
        <Field label="Nombre" className="sm:col-span-2"><input className="input" required value={form.name} onChange={set('name')} autoFocus placeholder="Bono 6 sesiones láser piernas" /></Field>
        <Field label="Tratamiento" className="sm:col-span-2" hint="Si lo dejas vacío, sirve para cualquier tratamiento.">
          <select className="input" value={form.service_id} onChange={set('service_id')}>
            <option value="">— Cualquiera —</option>
            {s.services.map((x) => <option key={x.id} value={x.id}>{x.category} · {x.name}</option>)}
          </select>
        </Field>
        <Field label="Sesiones"><input type="number" min="1" className="input" required value={form.sessions} onChange={set('sessions')} /></Field>
        <Field label="Precio (€)"><input type="number" min="0" step="0.01" className="input" value={form.price} onChange={set('price')} /></Field>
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
  const [brand, setBrand] = useState(s.brand)
  const [crm, setCrm] = useState(s.crmSettings)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [error, setError] = useState('')
  async function submit(e) {
    e.preventDefault()
    setBusy(true); setError(''); setMsg('')
    try {
      await saveSetting('brand', { name: brand.name.trim() || 'Estética Vela-Segalà', color: brand.color })
      await saveSetting('crm', { inactive_days: Number(crm.inactive_days) || 90, followup_days: Number(crm.followup_days) || 2, gift_card_months: Number(crm.gift_card_months) || 12 })
      await s.reload(); setMsg('Guardado.')
    } catch (err) { setError(friendlyError(err)) }
    setBusy(false)
  }
  return (
    <form onSubmit={submit} className="card grid max-w-2xl gap-4 p-5 sm:grid-cols-2">
      <Field label="Nombre que aparece en el CRM"><input className="input" value={brand.name} onChange={(e) => setBrand({ ...brand, name: e.target.value })} /></Field>
      <Field label="Color de la marca"><input type="color" className="input h-11 p-1" value={brand.color} onChange={(e) => setBrand({ ...brand, color: e.target.value })} /></Field>
      <Field label="Días sin venir para considerarla inactiva"><input type="number" min="15" className="input" value={crm.inactive_days} onChange={(e) => setCrm({ ...crm, inactive_days: e.target.value })} /></Field>
      <Field label="Días después de la visita para el seguimiento"><input type="number" min="1" className="input" value={crm.followup_days} onChange={(e) => setCrm({ ...crm, followup_days: e.target.value })} /></Field>
      <Field label="Meses de validez de las tarjetas regalo" hint="Se puede cambiar en cada tarjeta."><input type="number" min="1" max="60" className="input" value={crm.gift_card_months} onChange={(e) => setCrm({ ...crm, gift_card_months: e.target.value })} /></Field>
      <div className="flex items-center gap-3 sm:col-span-2"><button className="btn-primary" disabled={busy}>Guardar</button>{msg && <span className="text-sm text-emerald-700">{msg}</span>}</div>
      <div className="sm:col-span-2"><ErrorBox error={error} /></div>
    </form>
  )
}
