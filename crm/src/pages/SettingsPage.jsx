import { useState } from 'react'
import { Navigate } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { useSettings } from '../lib/settings'
import { saveRow } from '../lib/data'
import { callApi } from '../lib/supabase'
import { friendlyError } from '../lib/errors'
import { ROLES, fmtMoney } from '../lib/format'
import { WEEKDAYS, formatDayHours, parseDayHours } from '../lib/hours'
import { Empty, ErrorBox, Field, Modal, PageHeader } from '../components/ui'

const TABS = [
  { id: 'centers', label: 'Centros' },
  { id: 'rooms', label: 'Cabinas' },
  { id: 'machines', label: 'Máquinas' },
  { id: 'services', label: 'Tratamientos' },
  { id: 'staff', label: 'Equipo' },
]

export default function SettingsPage() {
  const { isAdmin } = useAuth()
  const [tab, setTab] = useState('centers')
  const [editing, setEditing] = useState(null)
  if (!isAdmin) return <Navigate to="/agenda" replace />

  return (
    <div>
      <PageHeader title="Ajustes" subtitle="Centros, cabinas, máquinas, tratamientos y equipo" />
      <div className="mb-5 flex flex-wrap gap-2">
        {TABS.map((t) => (
          <button key={t.id} onClick={() => setTab(t.id)} className={`rounded-full px-4 py-2 text-sm font-semibold ${tab === t.id ? 'bg-ink text-white' : 'bg-white text-muted ring-1 ring-line hover:text-ink'}`}>
            {t.label}
          </button>
        ))}
      </div>
      {tab === 'centers' && <CentersTab onEdit={setEditing} />}
      {tab === 'rooms' && <SimpleTab table="rooms" title="cabina" onEdit={setEditing} />}
      {tab === 'machines' && <SimpleTab table="machines" title="máquina" onEdit={setEditing} />}
      {tab === 'services' && <ServicesTab onEdit={setEditing} />}
      {tab === 'staff' && <StaffTab onEdit={setEditing} />}

      {editing?.table === 'centers' && <CenterModal row={editing.row} onClose={() => setEditing(null)} />}
      {['rooms', 'machines'].includes(editing?.table) && <SimpleModal table={editing.table} row={editing.row} onClose={() => setEditing(null)} />}
      {editing?.table === 'services' && <ServiceModal row={editing.row} onClose={() => setEditing(null)} />}
      {editing?.table === 'staff' && <StaffModal row={editing.row} onClose={() => setEditing(null)} />}
    </div>
  )
}

// ── Listas ───────────────────────────────────
function ListCard({ rows, empty, onNew, newLabel, render }) {
  return (
    <div className="space-y-3">
      <button className="btn-primary" onClick={onNew}>{newLabel}</button>
      {rows.length === 0 ? <Empty title={empty} /> : (
        <div className="card divide-y divide-line">{rows.map(render)}</div>
      )}
    </div>
  )
}

function Row({ title, subtitle, inactive, onClick }) {
  return (
    <button onClick={onClick} className="flex w-full items-center justify-between gap-4 px-5 py-3.5 text-left hover:bg-cream/60">
      <span>
        <span className={`font-semibold ${inactive ? 'text-muted line-through' : ''}`}>{title}</span>
        {subtitle && <span className="block text-sm text-muted">{subtitle}</span>}
      </span>
      <span className="text-sm font-semibold text-gold-dark">Editar</span>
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
          title={`${x.category} · ${x.name}`}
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
  const save = async (row) => {
    setBusy(true); setError('')
    try { await saveRow(table, row); await s.reload(); onClose() } catch (e) { setError(friendlyError(e)) }
    setBusy(false)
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
  const { busy, error, save } = useSave('services', onClose)
  const [form, setForm] = useState({
    name: row?.name || '', category: row?.category || 'Facial', duration_min: row?.duration_min || 60,
    price: row?.price ?? '', machine_id: row?.machine_id || '', color: row?.color || '#c9a882',
    booksy_service_id: row?.booksy_service_id || '', active: row?.active ?? true,
  })
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })
  function submit(e) {
    e.preventDefault()
    save({
      ...(row ? { id: row.id } : {}),
      name: form.name.trim(), category: form.category.trim() || 'General', duration_min: Number(form.duration_min),
      price: form.price === '' ? null : Number(form.price), machine_id: form.machine_id || null, color: form.color,
      booksy_service_id: form.booksy_service_id || null, active: form.active,
    })
  }
  return (
    <Modal title={row ? 'Editar tratamiento' : 'Nuevo tratamiento'} onClose={onClose} footer={footer(onClose, 'service-form', busy)}>
      <form id="service-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field label="Nombre" className="sm:col-span-2"><input className="input" required value={form.name} onChange={set('name')} autoFocus /></Field>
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
        <Field label="Código del servicio en Booksy" className="sm:col-span-2" hint="Se rellena al conectar Booksy."><input className="input" value={form.booksy_service_id} onChange={set('booksy_service_id')} /></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.active} onChange={set('active')} /> Se puede reservar</label>
      </form>
      <div className="mt-4"><ErrorBox error={error} /></div>
    </Modal>
  )
}

function StaffModal({ row, onClose }) {
  const s = useSettings()
  const { staff: me } = useAuth()
  const [form, setForm] = useState({ full_name: row?.full_name || '', email: row?.email || '', role: row?.role || 'profesional', color: row?.color || '#c9a882', active: row?.active ?? true })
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
        await saveRow('staff', { id: row.id, full_name: form.full_name.trim(), role: form.role, color: form.color, active: form.active })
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
          {row && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.active} onChange={set('active')} /> Puede entrar al CRM</label>}
        </form>
      )}
      <div className="mt-4"><ErrorBox error={error} /></div>
    </Modal>
  )
}
