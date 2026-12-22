// Asistente del CRM: una IA (Claude) a la que el equipo le pregunta o le pide cosas.
// Trabaja con los permisos de la persona conectada (su token), en la clínica que tiene abierta:
// recepción no ve datos de salud, nadie ve ni toca otra clínica, y todo cambio queda en el registro.
import { dateKeyIn, freeRoomAt, isOverlapError, slotsForDay, staffRules, tzOf } from './booking.js'
import { zonedTime } from './availability.js'
import { callClaude } from './ai.js'

const MAX_ROUNDS = 10
const enc = encodeURIComponent
const isUuid = (s) => /^[0-9a-f-]{36}$/i.test(String(s || ''))
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''))
const ROLE = { admin: 'administración', recepcion: 'recepción', profesional: 'profesional' }
const STATUS = { pending: 'pendiente', confirmed: 'confirmada', completed: 'realizada', cancelled: 'cancelada', no_show: 'no vino' }

const fmtWhen = (d, tz) => new Intl.DateTimeFormat('es-ES', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: tz }).format(new Date(d))
const fmtDay = (d, tz) => new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long', timeZone: tz }).format(new Date(d))
const fmtTime = (d, tz) => new Intl.DateTimeFormat('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: tz }).format(new Date(d))
const dayRange = (from, to, tz) => ({ start: zonedTime(from, 0, tz).toISOString(), end: zonedTime(to, 24 * 60, tz).toISOString() })
const addDays = (key, n) => { const d = new Date(`${key}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const cleanPhone = (p) => { const d = String(p || '').replace(/[^\d+]/g, ''); if (!d) return null; return d.startsWith('+') ? d : d.length === 9 ? `+34${d}` : `+${d}` }

// ── Herramientas ──
const obj = (properties, required = []) => ({ type: 'object', properties, required })
const CONFIRM = { type: 'boolean', description: 'true solo si la persona ya ha dicho que sí a este cambio concreto' }
export const ASSISTANT_TOOLS = [
  { name: 'buscar_clientas', description: 'Busca clientas por nombre, teléfono o email.', input_schema: obj({ texto: { type: 'string' } }, ['texto']) },
  { name: 'ficha_clienta', description: 'Resumen de una clienta: datos, próximas y últimas citas, bonos, tarjetas regalo, notas, gasto y pendiente de cobro (y salud, si la persona tiene permiso).', input_schema: obj({ clienta_id: { type: 'string' } }, ['clienta_id']) },
  { name: 'agenda', description: 'Citas de la clínica entre dos días (máximo 14), opcionalmente de una profesional.', input_schema: obj({ desde: { type: 'string', description: 'AAAA-MM-DD' }, hasta: { type: 'string', description: 'AAAA-MM-DD, por defecto el mismo día' }, profesional_id: { type: 'string' } }, ['desde']) },
  { name: 'buscar_huecos', description: 'Horas libres reales para un tratamiento (cabina, máquina y horario).', input_schema: obj({ tratamiento_id: { type: 'string' }, desde: { type: 'string' }, dias: { type: 'integer', description: '1-14, por defecto 5' } }, ['tratamiento_id']) },
  { name: 'crear_clienta', description: 'Da de alta una clienta nueva.', input_schema: obj({ nombre_completo: { type: 'string' }, telefono: { type: 'string' }, email: { type: 'string' }, confirmado: CONFIRM }, ['nombre_completo', 'confirmado']) },
  { name: 'crear_cita', description: 'Crea una cita (usa una hora de buscar_huecos).', input_schema: obj({ clienta_id: { type: 'string' }, tratamiento_id: { type: 'string' }, inicio: { type: 'string', description: 'ISO de buscar_huecos' }, profesional_id: { type: 'string' }, notas: { type: 'string' }, confirmado: CONFIRM }, ['clienta_id', 'tratamiento_id', 'inicio', 'confirmado']) },
  { name: 'cambiar_cita', description: 'Mueve una cita a otra hora libre.', input_schema: obj({ cita_id: { type: 'string' }, nuevo_inicio: { type: 'string' }, confirmado: CONFIRM }, ['cita_id', 'nuevo_inicio', 'confirmado']) },
  { name: 'cancelar_cita', description: 'Cancela una cita o la marca como «no vino».', input_schema: obj({ cita_id: { type: 'string' }, motivo: { type: 'string' }, no_vino: { type: 'boolean' }, confirmado: CONFIRM }, ['cita_id', 'confirmado']) },
  { name: 'anadir_nota', description: 'Añade una anotación a la ficha de una clienta.', input_schema: obj({ clienta_id: { type: 'string' }, texto: { type: 'string' }, fijar: { type: 'boolean' }, confirmado: CONFIRM }, ['clienta_id', 'texto', 'confirmado']) },
  { name: 'cifras', description: 'Cifras de la clínica entre dos fechas: facturación, cobros, citas, clientas nuevas, por tratamiento y profesional, ocupación, etc.', input_schema: obj({ desde: { type: 'string' }, hasta: { type: 'string' } }, ['desde', 'hasta']) },
  {
    name: 'abrir_pantalla',
    description: 'Lleva a la persona a una pantalla del CRM para que lo vea mientras habláis: la agenda de un día, la ficha de una clienta (y una pestaña), la caja, WhatsApp, ajustes… Úsala cuando te pidan ir, abrir, enseñar o ver algo, y después de crear o mover una cita (la agenda de ese día).',
    input_schema: obj({
      pantalla: { type: 'string', enum: ['inicio', 'agenda', 'clientas', 'ficha_clienta', 'caja', 'facturas', 'tarjetas_regalo', 'whatsapp', 'comisiones', 'inventario', 'informes', 'ajustes', 'actividad'] },
      dia: { type: 'string', description: 'Agenda: AAAA-MM-DD' },
      vista: { type: 'string', enum: ['lista', 'cabinas'], description: 'Agenda: en lista o por cabinas' },
      clienta_id: { type: 'string', description: 'Ficha de clienta' },
      pestana: { type: 'string', description: 'Ficha de clienta: tickets, notas, resumen, expediente, salud, presupuestos, consentimientos, bonos, pagos, whatsapp. WhatsApp: hoy, bandeja, campana, plantillas. Ajustes: centers, rooms, machines, services, staff, categories, packages, consentimientos, facturacion, ai, general' },
    }, ['pantalla']),
  },
  {
    name: 'listas',
    description: 'Listas para actuar: cumpleaños (próximos días), clientas inactivas (sin venir X días), clientas en riesgo (tardan más de lo que suelen en volver), valoraciones bajas de las visitas, presupuestos pendientes, bonos que caducan, tarjetas regalo que caducan, stock bajo, tickets con cobro pendiente, lista de espera, conversaciones de WhatsApp que necesitan a recepción.',
    input_schema: obj({ tipo: { type: 'string', enum: ['cumpleanos', 'inactivas', 'en_riesgo', 'valoraciones_bajas', 'presupuestos_pendientes', 'bonos_caducan', 'tarjetas_caducan', 'stock_bajo', 'pendiente_cobro', 'lista_espera', 'whatsapp_pendiente'] }, dias: { type: 'integer' } }, ['tipo']),
  },
]

export function makeAssistantTools({ db, center, now = () => new Date(), state }) {
  const tz = tzOf(center)
  const c = enc(center.id)
  const today = () => dateKeyIn(now(), tz)
  const link = (kind, id, text) => ({ kind, id, text })
  const services = () => state.services
  const svc = (id) => services().find((s) => s.id === id)
  const myClient = async (id) => {
    if (!isUuid(id)) return null
    const [row] = await db.select('clients', `id=eq.${enc(id)}&center_id=eq.${c}&select=id,full_name,phone`)
    return row || null
  }
  const myAppt = async (id) => {
    if (!isUuid(id)) return null
    const [a] = await db.select('appointments', `id=eq.${enc(id)}&center_id=eq.${c}&select=id,starts_at,status,notes,client_id,client:clients(full_name),service:services(id,name,duration_min,machine_id)`)
    return a || null
  }
  const go = (to) => { state.navigate = to }
  const needsYes = (input) => (input.confirmado === true ? null : { error: 'Antes de hacerlo, explica el cambio y pregunta si lo haces. Vuelve a llamar con confirmado=true cuando diga que sí.' })

  return {
    async buscar_clientas({ texto }) {
      const t = String(texto || '').trim().replace(/[,()*%]/g, ' ').slice(0, 60)
      if (t.length < 2) return { error: 'Escribe al menos dos letras' }
      const digits = t.replace(/\D/g, '')
      const or = [`full_name.ilike.*${t}*`, `email.ilike.*${t}*`, ...(digits.length >= 4 ? [`phone.ilike.*${digits}*`] : [])].join(',')
      const rows = await db.select('clients', `center_id=eq.${c}&archived=is.false&or=(${enc(or)})&order=full_name&limit=12&select=id,full_name,phone,email,last_visit_at`)
      return { clientas: rows.map((r) => ({ clienta_id: r.id, nombre: r.full_name, telefono: r.phone, email: r.email, ultima_visita: r.last_visit_at ? fmtDay(r.last_visit_at, tz) : null })) }
    },

    async ficha_clienta({ clienta_id }) {
      const cl = await myClient(clienta_id)
      if (!cl) return { error: 'No encuentro esa clienta en esta clínica' }
      const id = enc(cl.id)
      const nowIso = enc(now().toISOString())
      const safe = (p) => p.catch(() => null)
      const [full, next, past, pkgs, gifts, notes, tickets, health] = await Promise.all([
        db.select('clients', `id=eq.${id}&select=full_name,phone,email,birth_date,source,created_at,last_visit_at,whatsapp_opt_in,marketing_opt_in,category:client_categories(name)`),
        db.select('appointments', `client_id=eq.${id}&starts_at=gte.${nowIso}&status=in.(pending,confirmed)&order=starts_at&limit=5&select=id,starts_at,status,service:services(name),staff:staff(full_name)`),
        db.select('appointments', `client_id=eq.${id}&starts_at=lt.${nowIso}&order=starts_at.desc&limit=6&select=starts_at,status,service:services(name)`),
        db.select('client_packages', `client_id=eq.${id}&status=eq.active&select=name,sessions_total,expires_at,uses:package_uses(id)`),
        safe(db.select('gift_cards', `buyer_client_id=eq.${id}&select=code,balance,expires_at,status`)),
        db.select('client_notes', `client_id=eq.${id}&order=pinned.desc,created_at.desc&limit=6&select=body,pinned,created_at`),
        db.select('tickets', `client_id=eq.${id}&status=eq.valido&select=total,paid,created_at`),
        safe(db.select('client_health', `client_id=eq.${id}&select=allergies,medication,contraindications`)),
      ])
      const f = full[0] || {}
      const spent = tickets.reduce((t, x) => t + Number(x.total || 0), 0)
      const pending = tickets.reduce((t, x) => t + Math.max(0, Number(x.total || 0) - Number(x.paid || 0)), 0)
      state.links.push(link('clienta', cl.id, cl.full_name))
      return {
        clienta_id: cl.id, nombre: f.full_name, telefono: f.phone, email: f.email, cumpleanos: f.birth_date, categoria: f.category?.name || null,
        clienta_desde: f.created_at ? fmtDay(f.created_at, tz) : null, ultima_visita: f.last_visit_at ? fmtDay(f.last_visit_at, tz) : null,
        acepta_whatsapp: f.whatsapp_opt_in, acepta_promociones: f.marketing_opt_in,
        gastado_total: Math.round(spent * 100) / 100, pendiente_de_cobro: Math.round(pending * 100) / 100, tickets: tickets.length,
        proximas_citas: next.map((a) => ({ cita_id: a.id, cuando: fmtWhen(a.starts_at, tz), tratamiento: a.service?.name, con: a.staff?.full_name || null, estado: STATUS[a.status] })),
        ultimas_citas: past.map((a) => ({ cuando: fmtWhen(a.starts_at, tz), tratamiento: a.service?.name, estado: STATUS[a.status] })),
        bonos: pkgs.map((p) => ({ bono: p.name, quedan: p.sessions_total - (p.uses?.length || 0), de: p.sessions_total, caduca: p.expires_at })),
        tarjetas_regalo: (gifts || []).filter((g) => g.status === 'activa' || Number(g.balance) > 0).map((g) => ({ codigo: g.code, saldo: Number(g.balance), caduca: g.expires_at })),
        notas: notes.map((n) => `${n.pinned ? '[fijada] ' : ''}${n.body}`),
        salud: health === null ? 'sin permiso para ver datos de salud' : health[0] || 'sin datos',
      }
    },

    async agenda({ desde, hasta, profesional_id }) {
      const from = isDate(desde) ? desde : today()
      let to = isDate(hasta) ? hasta : from
      if (to < from) to = from
      if (to > addDays(from, 13)) to = addDays(from, 13)
      const { start, end } = dayRange(from, to, tz)
      const who = isUuid(profesional_id) ? `&staff_id=eq.${enc(profesional_id)}` : ''
      const rows = await db.select('appointments', `center_id=eq.${c}&starts_at=gte.${enc(start)}&starts_at=lt.${enc(end)}${who}&order=starts_at&limit=300&select=id,starts_at,ends_at,status,source,client:clients(id,full_name),service:services(name),staff:staff(full_name),room:rooms(name)`)
      return {
        desde: from, hasta: to, total: rows.length,
        citas: rows.map((a) => ({ cita_id: a.id, cuando: fmtWhen(a.starts_at, tz), hasta: fmtTime(a.ends_at, tz), clienta: a.client?.full_name, clienta_id: a.client?.id, tratamiento: a.service?.name, con: a.staff?.full_name || null, cabina: a.room?.name || null, estado: STATUS[a.status], origen: a.source })),
      }
    },

    async buscar_huecos({ tratamiento_id, desde, dias = 5 }) {
      const s = svc(tratamiento_id)
      if (!s) return { error: 'Tratamiento no encontrado' }
      const first = isDate(desde) ? desde : today()
      const out = []
      for (let i = 0; i < Math.min(14, Math.max(1, Number(dias) || 5)); i++) {
        const key = addDays(first, i)
        const { slots } = await slotsForDay(center, s, key, { now: now(), rules: staffRules(center), db })
        if (slots.length) out.push({ dia: fmtDay(slots[0], tz), horas: slots.slice(0, 16).map((d) => ({ hora: fmtTime(d, tz), inicio: d.toISOString() })) })
      }
      return { tratamiento: s.name, duracion_min: s.duration_min, huecos: out }
    },

    async crear_clienta(input) {
      const no = needsYes(input); if (no) return no
      const name = String(input.nombre_completo || '').trim().replace(/\s+/g, ' ')
      if (name.length < 3) return { error: 'Falta el nombre' }
      const [row] = await db.insert('clients', { center_id: center.id, full_name: name, phone: cleanPhone(input.telefono), email: input.email?.trim() || null, source: 'recepcion' })
      state.changed = true
      state.links.push(link('clienta', row.id, row.full_name))
      state.actions.push(`Nueva clienta: ${row.full_name}`)
      return { ok: true, clienta_id: row.id }
    },

    async crear_cita(input) {
      const no = needsYes(input); if (no) return no
      const cl = await myClient(input.clienta_id)
      if (!cl) return { error: 'No encuentro esa clienta en esta clínica' }
      const s = svc(input.tratamiento_id)
      if (!s) return { error: 'Tratamiento no encontrado' }
      const start = new Date(input.inicio)
      if (Number.isNaN(start.getTime())) return { error: 'Hora no válida' }
      const roomId = await freeRoomAt(center, s, start, { now: now(), rules: staffRules(center), db })
      if (!roomId) return { error: 'Esa hora no está libre. Busca otra con buscar_huecos.' }
      try {
        const [a] = await db.insert('appointments', {
          center_id: center.id, client_id: cl.id, service_id: s.id, room_id: roomId, machine_id: s.machine_id,
          staff_id: isUuid(input.profesional_id) ? input.profesional_id : null,
          starts_at: start.toISOString(), ends_at: new Date(start.getTime() + s.duration_min * 60000).toISOString(),
          price: s.price, status: 'confirmed', source: 'recepcion', notes: input.notas?.trim() || null,
        })
        state.changed = true
        state.links.push(link('cita', a.id, `${s.name} · ${fmtWhen(start, tz)}`))
        state.actions.push(`Cita creada: ${cl.full_name}, ${s.name}, ${fmtWhen(start, tz)}`)
        go(`/agenda?dia=${dateKeyIn(start, tz)}`)
        return { ok: true, cita_id: a.id }
      } catch (err) {
        if (isOverlapError(err)) return { error: 'Choca con otra cita (cabina, máquina o profesional). Busca otra hora.' }
        throw err
      }
    },

    async cambiar_cita(input) {
      const no = needsYes(input); if (no) return no
      const a = await myAppt(input.cita_id)
      if (!a || !['pending', 'confirmed'].includes(a.status)) return { error: 'No encuentro esa cita pendiente en esta clínica' }
      const start = new Date(input.nuevo_inicio)
      if (Number.isNaN(start.getTime())) return { error: 'Hora no válida' }
      const roomId = await freeRoomAt(center, a.service, start, { ignoreAppointmentId: a.id, now: now(), rules: staffRules(center), db })
      if (!roomId) return { error: 'Esa hora no está libre. Busca otra con buscar_huecos.' }
      try {
        await db.update('appointments', `id=eq.${enc(a.id)}`, { starts_at: start.toISOString(), ends_at: new Date(start.getTime() + a.service.duration_min * 60000).toISOString(), room_id: roomId, reminder_sent_at: null })
      } catch (err) {
        if (isOverlapError(err)) return { error: 'Choca con otra cita. Busca otra hora.' }
        throw err
      }
      state.changed = true
      state.links.push(link('cita', a.id, `${a.service.name} · ${fmtWhen(start, tz)}`))
      go(`/agenda?dia=${dateKeyIn(start, tz)}`)
      state.actions.push(`Cita movida: ${a.client?.full_name}, ${a.service.name}, de ${fmtWhen(a.starts_at, tz)} a ${fmtWhen(start, tz)}`)
      return { ok: true }
    },

    async cancelar_cita(input) {
      const no = needsYes(input); if (no) return no
      const a = await myAppt(input.cita_id)
      if (!a || !['pending', 'confirmed'].includes(a.status)) return { error: 'No encuentro esa cita pendiente en esta clínica' }
      await db.update('appointments', `id=eq.${enc(a.id)}`, input.no_vino ? { status: 'no_show' } : { status: 'cancelled', cancel_reason: input.motivo?.trim() || 'Cancelada desde el asistente' })
      state.changed = true
      state.actions.push(`${input.no_vino ? 'Marcada como «no vino»' : 'Cita cancelada'}: ${a.client?.full_name}, ${a.service?.name}, ${fmtWhen(a.starts_at, tz)}`)
      return { ok: true }
    },

    async anadir_nota(input) {
      const no = needsYes(input); if (no) return no
      const cl = await myClient(input.clienta_id)
      if (!cl) return { error: 'No encuentro esa clienta en esta clínica' }
      const body = String(input.texto || '').trim().slice(0, 2000)
      if (!body) return { error: 'La nota está vacía' }
      await db.insert('client_notes', { client_id: cl.id, body, pinned: input.fijar === true })
      state.changed = true
      state.links.push(link('clienta', cl.id, cl.full_name))
      state.actions.push(`Nota añadida a ${cl.full_name}`)
      return { ok: true }
    },

    async abrir_pantalla({ pantalla, dia, vista, clienta_id, pestana }) {
      const tab = /^[a-z]{2,12}$/.test(String(pestana || '')) ? pestana : null
      const q = (o) => { const p = new URLSearchParams(Object.entries(o).filter(([, v]) => v)); const t = p.toString(); return t ? `?${t}` : '' }
      const PATHS = { inicio: '/inicio', clientas: '/clientas', caja: '/caja', facturas: '/facturas', tarjetas_regalo: '/tarjetas-regalo', comisiones: '/comisiones', inventario: '/inventario', informes: '/informes', actividad: '/actividad' }
      if (pantalla === 'agenda') go(`/agenda${q({ dia: isDate(dia) ? dia : today(), vista: ['lista', 'cabinas'].includes(vista) ? vista : null })}`)
      else if (pantalla === 'ficha_clienta') {
        const cl = await myClient(clienta_id)
        if (!cl) return { error: 'No encuentro esa clienta en esta clínica' }
        go(`/clientas/${cl.id}${q({ tab })}`)
      } else if (pantalla === 'whatsapp') go(`/mensajes${q({ tab })}`)
      else if (pantalla === 'ajustes') go(`/ajustes${q({ tab })}`)
      else if (PATHS[pantalla]) go(PATHS[pantalla])
      else return { error: 'Pantalla desconocida' }
      return { ok: true, abierta: state.navigate }
    },

    async cifras({ desde, hasta }) {
      if (!isDate(desde) || !isDate(hasta)) return { error: 'Fechas en formato AAAA-MM-DD' }
      const { start, end } = dayRange(desde, hasta < desde ? desde : hasta, tz)
      return { desde, hasta, cifras: await db.rpc('stats_for', { p_from: start, p_to: end, p_center: center.id }) }
    },

    async listas({ tipo, dias }) {
      const t = today()
      const n = Math.min(365, Math.max(1, Number(dias) || 0))
      switch (tipo) {
        case 'cumpleanos': {
          const span = n || 7
          const rows = await db.select('clients', `center_id=eq.${c}&archived=is.false&birth_date=not.is.null&select=id,full_name,phone,birth_date,whatsapp_opt_in,marketing_opt_in&limit=5000`)
          const md = new Set(Array.from({ length: span }, (_, i) => addDays(t, i).slice(5)))
          return { dias: span, clientas: rows.filter((r) => md.has(String(r.birth_date).slice(5))).map((r) => ({ clienta_id: r.id, nombre: r.full_name, cumple: String(r.birth_date).slice(5), acepta_promociones: r.marketing_opt_in })) }
        }
        case 'inactivas': {
          const since = new Date(now().getTime() - (n || 90) * 86400e3).toISOString()
          const rows = await db.select('clients', `center_id=eq.${c}&archived=is.false&last_visit_at=lt.${enc(since)}&order=last_visit_at.desc&limit=60&select=id,full_name,phone,last_visit_at,marketing_opt_in`)
          return { sin_venir_dias: n || 90, mostradas: rows.length, clientas: rows.map((r) => ({ clienta_id: r.id, nombre: r.full_name, ultima_visita: fmtDay(r.last_visit_at, tz), acepta_promociones: r.marketing_opt_in })) }
        }
        case 'en_riesgo': {
          const rows = await db.rpc('clients_at_risk', { p_center: center.id, p_limit: 40 })
          return { clientas: (rows || []).map((r) => ({ clienta_id: r.client_id, nombre: r.full_name, visitas: r.visits, solia_venir_cada_dias: r.every_days, ultima_visita: r.last_visit, dias_sin_venir: r.days_since, acepta_promociones: r.marketing_opt_in })) }
        }
        case 'valoraciones_bajas': {
          const since = new Date(now().getTime() - (n || 30) * 86400e3).toISOString()
          const rows = await db.select('visit_ratings', `center_id=eq.${c}&rating=lte.3&created_at=gte.${enc(since)}&order=created_at.desc&limit=40&select=rating,created_at,client:clients(id,full_name,phone)`)
          return { valoraciones: rows.map((r) => ({ clienta: r.client?.full_name, clienta_id: r.client?.id, nota: r.rating, cuando: fmtDay(r.created_at, tz) })) }
        }
        case 'presupuestos_pendientes': {
          const rows = await db.select('quotes', `center_id=eq.${c}&status=in.(pendiente,aceptado)&order=created_at.desc&limit=40&select=number,title,total,status,valid_until,created_at,client:clients(id,full_name)`)
          return { presupuestos: rows.map((q) => ({ numero: q.number, titulo: q.title, total: Number(q.total), estado: q.status === 'aceptado' ? 'aceptado, falta hacer el tratamiento' : 'pendiente de aceptar', valido_hasta: q.valid_until, clienta: q.client?.full_name, clienta_id: q.client?.id })) }
        }
        case 'bonos_caducan': {
          const rows = await db.select('client_packages', `status=eq.active&expires_at=lte.${addDays(t, n || 30)}&expires_at=gte.${t}&order=expires_at&limit=60&select=name,sessions_total,expires_at,uses:package_uses(id),client:clients!inner(id,full_name,center_id)&client.center_id=eq.${c}`)
          return { bonos: rows.map((p) => ({ clienta: p.client?.full_name, clienta_id: p.client?.id, bono: p.name, quedan: p.sessions_total - (p.uses?.length || 0), caduca: p.expires_at })).filter((b) => b.quedan > 0) }
        }
        case 'tarjetas_caducan': {
          const rows = await db.select('gift_cards', `center_id=eq.${c}&balance=gt.0&expires_at=lte.${addDays(t, n || 30)}&expires_at=gte.${t}&order=expires_at&limit=60&select=code,balance,expires_at,beneficiary_name`)
          return { tarjetas: rows.map((g) => ({ codigo: g.code, saldo: Number(g.balance), caduca: g.expires_at, para: g.beneficiary_name })) }
        }
        case 'stock_bajo': {
          const rows = await db.select('products', `center_id=eq.${c}&active=is.true&select=name,stock,min_stock,unit&limit=500`)
          return { productos: rows.filter((p) => Number(p.stock) <= Number(p.min_stock || 0)).map((p) => ({ producto: p.name, quedan: Number(p.stock), minimo: Number(p.min_stock || 0) })) }
        }
        case 'pendiente_cobro': {
          const rows = await db.select('tickets', `center_id=eq.${c}&status=eq.valido&order=created_at.desc&limit=500&select=number,total,paid,created_at,client:clients(id,full_name)`)
          return { tickets: rows.filter((x) => Number(x.total) - Number(x.paid) > 0.009).slice(0, 60).map((x) => ({ ticket: x.number, clienta: x.client?.full_name, clienta_id: x.client?.id, pendiente: Math.round((x.total - x.paid) * 100) / 100, fecha: fmtDay(x.created_at, tz) })) }
        }
        case 'lista_espera': {
          const rows = await db.select('waitlist', `center_id=eq.${c}&order=created_at&limit=60&select=preferences,created_at,client:clients(id,full_name),service:services(name)`)
          return { esperando: rows.map((w) => ({ clienta: w.client?.full_name, clienta_id: w.client?.id, tratamiento: w.service?.name, preferencias: w.preferences })) }
        }
        case 'whatsapp_pendiente': {
          const rows = await db.select('wa_conversations', `center_id=eq.${c}&needs_human=is.true&order=handoff_at.desc&limit=40&select=phone,handoff_reason,handoff_at,client:clients(id,full_name)`)
          return { conversaciones: rows.map((r) => ({ quien: r.client?.full_name || r.phone, clienta_id: r.client?.id || null, motivo: r.handoff_reason, desde: r.handoff_at ? fmtWhen(r.handoff_at, tz) : null })) }
        }
        default: return { error: 'Lista desconocida' }
      }
    },
  }
}

const SCREENS = [
  [/^\/agenda/, 'la agenda'], [/^\/clientas\/([0-9a-f-]{36})/, 'la ficha de una clienta (clienta_id $1)'], [/^\/clientas/, 'la lista de clientas'],
  [/^\/caja/, 'la caja'], [/^\/facturas/, 'las facturas'], [/^\/mensajes/, 'WhatsApp'], [/^\/ajustes/, 'los ajustes'], [/^\/informes/, 'los informes'], [/^\/inventario/, 'el inventario'],
  [/^\/tarjetas-regalo/, 'las tarjetas regalo'], [/^\/comisiones/, 'las comisiones'], [/^\/inicio/, 'el inicio'],
]
const describeScreen = (path) => {
  const p = String(path || '').slice(0, 200)
  for (const [re, label] of SCREENS) { const m = p.match(re); if (m) return label.replace('$1', m[1] || '') }
  return null
}

const VOICE_RULES = `
# Ahora estáis hablando en voz alta (modo conversación)
- Es una conversación hablada: contesta como lo diría una recepcionista por teléfono, en una o dos frases cortas. Nada de listas, enlaces, asteriscos ni emojis.
- Si hay muchos datos, di lo esencial (por ejemplo «tienes 12 citas; la primera, a las 9 con Laura») y pregunta si quiere más.
- Mientras hablas, enseña en pantalla lo que mencionas con abrir_pantalla (la agenda de ese día, la ficha de la clienta…), sin anunciarlo con detalle.
- Para confirmar un cambio, pregunta corto: «¿Te la reservo?», «¿La muevo?». Un «sí», «vale», «dale» o «perfecto» es un sí.
- Las horas dilas como se dicen («a las diez y media»), y los precios en euros sin céntimos si son redondos.
- Si no entiendes algo (el reconocimiento de voz a veces se equivoca con los nombres), pregunta en vez de adivinar.`

function brief({ center, staff, services, team, rooms, now }) {
  const tz = tzOf(center)
  const brand = center.brand?.name || center.name
  return `Te llamas Alba y eres la asistente del CRM de ${brand} (clínica de ${center.name}). Eres una inteligencia artificial y lo dices si te lo preguntan. Ayudas al equipo: respondes preguntas sobre clientas, agenda, cifras y listas, y haces cambios en el CRM cuando te lo piden.

Hablas con ${staff.full_name} (${staff.is_manager ? 'gerencia' : ROLE[staff.role] || staff.role}). Trabajas en la clínica de ${center.name} y con sus mismos permisos.
Ahora es ${fmtDay(now, tz)}, ${fmtTime(now, tz)} (${dateKeyIn(now, tz)}).

# Tratamientos (id · nombre · minutos · precio)
${services.map((s) => `${s.id} · ${s.name} · ${s.duration_min} min · ${s.price ?? '—'} €${s.active ? '' : ' (desactivado)'}`).join('\n') || '(ninguno)'}

# Equipo (id · nombre · puesto)
${team.map((p) => `${p.id} · ${p.full_name} · ${ROLE[p.role] || p.role}`).join('\n') || '(nadie)'}

# Cabinas
${rooms.map((r) => r.name).join(', ') || '(ninguna)'}

# Cómo trabajas
- Respuestas cortas y claras, en castellano (o en catalán si te escriben en catalán). Muchas veces te hablarán por voz y escucharán tu respuesta en voz alta: frases naturales, sin tablas, y si la lista es larga di lo importante y ofrece el resto. Usa listas cortas cuando ayuden. Cantidades en euros con formato español.
- Usa las herramientas para cualquier dato: no inventes cifras, nombres, citas ni huecos.
- Cuando nombres una clienta escribe [Nombre](/clientas/ID) con su clienta_id, para que se pueda abrir su ficha.
- Antes de crear, cambiar, cancelar o anotar algo, di exactamente qué vas a hacer y pregunta «¿Lo hago?». Hazlo solo cuando la persona diga que sí, con confirmado=true. Si pide varios cambios, puedes confirmarlos todos juntos.
- Para citas: busca huecos reales con buscar_huecos y ofrece opciones; luego crear_cita con el valor exacto.
- Si una herramienta da error de permisos, explica que con su usuario no se puede y quién podría hacerlo (administración o gerencia).
- No das consejo médico ni diagnósticos. Los datos de salud solo los usas para avisar de algo relevante para una cita (alergias, contraindicaciones) a quien tenga permiso.
- No puedes cobrar, hacer tickets, borrar clientas, enviar WhatsApp ni cambiar precios o ajustes: di dónde se hace en el CRM.
- Si te piden algo que no puedes hacer con tus herramientas, dilo claro y propone cómo hacerlo en el CRM.
- Puedes llevar a la persona a cualquier pantalla con abrir_pantalla cuando te lo pida («ábreme la agenda del viernes», «enséñame la ficha de Laura»).`
}

/**
 * Una vuelta de conversación del asistente.
 * history: [{ role: 'user'|'assistant', content: string }]
 */
export async function runCrmAssistant({ db, center, staff, history, voice = false, screen = null, now = () => new Date(), callModel = callClaude }) {
  const [services, team, rooms] = await Promise.all([
    db.select('services', `center_id=eq.${enc(center.id)}&order=area,name&select=id,name,area,duration_min,price,machine_id,active,online_booking`),
    db.select('staff', 'active=is.true&order=full_name&select=id,full_name,role,staff_centers(center_id)').catch(() => []),
    db.select('rooms', `center_id=eq.${enc(center.id)}&active=is.true&order=sort_order&select=id,name`).catch(() => []),
  ])
  const teamHere = team.filter((p) => !p.staff_centers || p.staff_centers.some((x) => x.center_id === center.id))
  const state = { services, changed: false, actions: [], links: [], navigate: null }
  const tools = makeAssistantTools({ db, center, now, state })

  const messages = []
  for (const m of history.slice(-24)) {
    const role = m.role === 'assistant' ? 'assistant' : 'user'
    const text = String(m.content || '').slice(0, 6000)
    if (!text.trim()) continue
    if (!messages.length && role === 'assistant') continue
    const last = messages[messages.length - 1]
    if (last && last.role === role) last.content += `\n${text}`
    else messages.push({ role, content: text })
  }
  if (!messages.length || messages[messages.length - 1].role !== 'user') return { reply: '', actions: [], changed: false, links: [] }

  const where = describeScreen(screen)
  const system = [
    { type: 'text', text: brief({ center, staff, services, team: teamHere, rooms, now: now() }) },
    ...(voice || where ? [{ type: 'text', text: `${voice ? VOICE_RULES : ''}${where ? `\n\nAhora mismo tiene abierta en pantalla ${where}.` : ''}`.trim() }] : []),
  ]
  let reply = ''
  for (let round = 0; round < MAX_ROUNDS; round++) {
    const res = await callModel({ system, messages, tools: ASSISTANT_TOOLS, maxTokens: voice ? 700 : 2048 })
    const content = res.content || []
    const text = content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim()
    const uses = content.filter((b) => b.type === 'tool_use')
    if (!uses.length || res.stop_reason !== 'tool_use') { reply = text; break }
    messages.push({ role: 'assistant', content })
    const results = []
    for (const u of uses) {
      let out
      try {
        out = tools[u.name] ? await tools[u.name](u.input || {}) : { error: 'Herramienta desconocida' }
      } catch (err) {
        out = { error: err.status === 403 || err.code === '42501' ? 'Sin permiso para esto con este usuario' : `No ha funcionado: ${err.message}` }
      }
      results.push({ type: 'tool_result', tool_use_id: u.id, content: JSON.stringify(out).slice(0, 60000) })
    }
    messages.push({ role: 'user', content: results })
  }
  if (!reply) reply = state.actions.length ? 'Hecho.' : 'No he podido terminarlo. ¿Me lo pides de otra forma?'
  return { reply, actions: state.actions, changed: state.changed, links: state.links, navigate: state.navigate }
}
