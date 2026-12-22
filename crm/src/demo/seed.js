import { DEMO_SIGNATURE } from './signature.js'
/**
 * Datos de ejemplo de las dos clínicas para la versión de prueba.
 * Todo es inventado salvo los nombres y datos públicos de las clínicas.
 * Las fechas se calculan desde hoy, así la agenda siempre tiene citas de hoy y de los próximos días.
 */
import { zonedTime } from '../../api/_lib/availability.js'

import { DEMO_PASSWORD, DEMO_USERS } from './users.js'

// Generador de números al azar, siempre igual (los datos salen iguales cada vez)
function rng(seed) {
  let s = seed >>> 0
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296 }
}

const FIRST = ['Laura', 'Marta', 'Núria', 'Anna', 'Carla', 'Júlia', 'Elena', 'Cristina', 'Montse', 'Sílvia', 'Raquel', 'Mireia', 'Paula', 'Irene', 'Alba', 'Rosa', 'Lorena', 'Sandra', 'Judith', 'Eva', 'Meritxell', 'Olga', 'Patricia', 'Noelia', 'Ainhoa', 'Gemma', 'Lucía', 'Beatriz', 'Clàudia', 'Marina', 'Sara', 'Teresa', 'Pilar', 'Mónica', 'Àngels']
const LAST = ['Pérez', 'Soler', 'Vidal', 'Puig', 'Martí', 'Ruiz', 'García', 'Ferrer', 'Roca', 'Serra', 'Font', 'Casals', 'Sánchez', 'López', 'Navarro', 'Romero', 'Vila', 'Costa', 'Pujol', 'Riera', 'Bosch', 'Giménez', 'Mas', 'Prat']

const COLORS = { medicina: ['#8b6a48', '#a3765a', '#7a5d74', '#6d7f9c'], estetica: ['#c9a882', '#b98d6b', '#6f8f86', '#9bb5a5', '#c7908a'] }

function catalog(clinic) {
  const vela = clinic === 'vel'
  const p = (n) => (vela ? Math.max(0, n - 5) : n)
  return [
    ['medicina', 'Valoración', 'Primera visita de medicina estética', 30, 0, null, true, 'Valoración con la médica y plan personalizado.'],
    ['medicina', 'Rellenos', 'Labios con ácido hialurónico', 45, p(300), null, false],
    ['medicina', 'Rellenos', 'Surco nasogeniano', 45, p(320), null, false],
    ['medicina', 'Neuromoduladores', 'Toxina botulínica (tercio superior)', 30, p(320), null, true, 'Suaviza las arrugas de frente, entrecejo y patas de gallo.'],
    ['medicina', 'Neuromoduladores', 'Bruxismo', 30, p(280), null, false],
    ['medicina', 'Bioestimulación', 'Mesoterapia facial', 45, p(180), null, true, 'Vitaminas y ácido hialurónico para una piel luminosa.'],
    ['medicina', 'Bioestimulación', 'Hilos tensores', 60, p(450), null, false],
    ['medicina', 'Peelings', 'Peeling químico medio', 45, p(120), null, false],
    ['estetica', 'Facial', 'Higiene facial', 60, p(55), null, true, 'Limpieza profunda con extracción e hidratación.'],
    ['estetica', 'Facial', 'Hidratación profunda', 60, p(70), null, true, 'Recupera la hidratación y la luminosidad de la piel.'],
    ...(vela ? [] : [['estetica', 'Facial', 'Radiofrecuencia facial', 45, 70, 'rf', true, 'Reafirma y estimula el colágeno.']]),
    ['estetica', 'Láser', 'Depilación láser piernas', 45, p(90), 'laser', true, 'Láser de diodo, apto para todo tipo de piel.'],
    ['estetica', 'Láser', 'Depilación láser axilas', 20, p(35), 'laser', true, 'Sesión rápida con láser de diodo.'],
    ['estetica', 'Corporal', 'Presoterapia', 30, p(35), null, false],
    ['estetica', 'Manos y pies', 'Manicura semipermanente', 45, p(25), null, true, 'Esmaltado semipermanente con cuidado de cutículas.'],
    ['estetica', 'Manos y pies', 'Pedicura completa', 60, p(35), null, false],
  ]
}

const PRODUCTS = [
  ['Tratamiento', 'Sérum vitamina C', 39, 14, true],
  ['Tratamiento', 'Crema hidratante calmante', 35, 9, true],
  ['Tratamiento', 'Contorno de ojos', 32, 6, true],
  ['Protección solar', 'Protector solar SPF 50', 28, 18, true],
  ['Labios', 'Bálsamo labial reparador', 14, 2, true],
  ['Cabina', 'Gel conductor', null, 2, false],
  ['Cabina', 'Guantes de nitrilo (caja)', null, 12, false],
]

export async function seedDemo(db) {
  const r = rng(20261211)
  const pick = (arr) => arr[Math.floor(r() * arr.length)]
  const madridKey = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(d)
  const today = madridKey(new Date())
  const addDays = (key, n) => { const d = new Date(`${key}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
  const weekday = (key) => new Date(`${key}T12:00:00Z`).getUTCDay() // 0 = domingo
  const ids = {}
  const uuid = () => crypto.randomUUID()
  const one = async (sql, params = []) => (await db.query(sql, params)).rows[0]

  // ── Clínicas ──
  const hours = (to) => ({ 1: [['09:00', to]], 2: [['09:00', to]], 3: [['09:00', to]], 4: [['09:00', to]], 5: [['09:00', to]], 6: [['09:00', '14:00']] })
  ids.seg = (await one(`insert into public.centers (name, slug, address, phone, email, website, opening_hours, brand, booking_enabled, domains)
    values ('Viladecans', 'segala', 'Viladecans (Barcelona)', '930 00 00 00', 'estetica@esteticasegala.com', 'https://www.esteticasegala.com', $1, $2, true, '{crm.esteticasegala.com}') returning id`,
  [JSON.stringify(hours('20:30')), JSON.stringify({ name: 'Clíniques Segalà', gift_prefix: 'SG' })])).id
  ids.vel = (await one(`insert into public.centers (name, slug, address, phone, email, website, opening_hours, brand, booking_enabled, domains)
    values ('Sant Celoni', 'vela', 'Plaça 1 d''Octubre, 6 · 08470 Sant Celoni', '938 67 58 22', 'vela@velasegala.com', 'https://www.esteticavela.com', $1, $2, true, '{crm.esteticavela.com}') returning id`,
  [JSON.stringify(hours('20:00')), JSON.stringify({ name: 'Clíniques Vela-Segalà', gift_prefix: 'VS' })])).id

  // ── Equipo ──
  const staffColors = ['#8b6a48', '#c9a882', '#6f8f86', '#7a5d74', '#b98d6b', '#6d7f9c', '#a3765a', '#c7908a', '#9bb5a5']
  for (const [i, u] of DEMO_USERS.entries()) {
    const id = uuid(); u.id = id
    await db.query('insert into auth.users (id, email, password) values ($1, $2, $3)', [id, u.email, DEMO_PASSWORD])
    await db.query('insert into public.staff (id, full_name, email, role, color, is_manager, commission_pct) values ($1,$2,$3,$4,$5,$6,$7)',
      [id, u.name, u.email, u.role, staffColors[i], Boolean(u.manager), u.role === 'profesional' ? 10 : 0])
    for (const c of u.centers) await db.query('insert into public.staff_centers (staff_id, center_id) values ($1, $2)', [id, ids[c]])
  }
  const S = Object.fromEntries(DEMO_USERS.map((u) => [u.email.split('@')[0], u.id]))
  const manager = S.gerencia

  // ── Cabinas, máquinas, tratamientos, productos, bonos, categorías ──
  const clinics = {}
  for (const c of ['seg', 'vel']) {
    const center = ids[c]
    const machines = {}
    machines.laser = (await one(`insert into public.machines (center_id, name, notes) values ($1, 'Láser diodo', 'Revisión anual en marzo') returning id`, [center])).id
    if (c === 'seg') machines.rf = (await one(`insert into public.machines (center_id, name) values ($1, 'Radiofrecuencia') returning id`, [center])).id
    const roomNames = c === 'seg' ? ['Cabina 1', 'Cabina 2', 'Cabina láser', 'Consulta médica'] : ['Cabina 1', 'Cabina 2', 'Consulta médica']
    const rooms = {}
    for (const [i, n] of roomNames.entries()) rooms[n] = (await one('insert into public.rooms (center_id, name, sort_order) values ($1,$2,$3) returning id', [center, n, i])).id
    const services = []
    for (const [i, [area, category, name, dur, price, machine, , desc]] of catalog(c).entries()) {
      const row = await one(`insert into public.services (center_id, area, category, name, duration_min, price, machine_id, color, online_booking, online_description, pre_instructions, post_instructions, commission_pct)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) returning id`, [center, area, category, name, dur, price, machine ? machines[machine] : null,
        COLORS[area][i % COLORS[area].length], true, desc || null,
        machine === 'laser' ? 'Rasura la zona 24 h antes y evita el sol estos días.' : area === 'medicina' ? 'Evita el alcohol y los antiinflamatorios las 24 h previas.' : null,
        machine === 'laser' ? 'Nada de sol, sauna ni deporte intenso durante 48 h.' : area === 'medicina' ? 'No masajees la zona y evita el ejercicio intenso hoy.' : 'Usa protector solar los próximos días.',
        area === 'medicina' ? 5 : null])
      services.push({ id: row.id, area, name, dur, price, machine: machine ? machines[machine] : null, laser: machine === 'laser' })
    }
    const products = []
    for (const [category, name, price, stock, sale] of PRODUCTS) {
      const row = await one('insert into public.products (center_id, category, name, sale_price, cost, stock, min_stock, for_sale, unit) values ($1,$2,$3,$4,$5,$6,3,$7,$8) returning id',
        [center, category, name, price, price ? Math.round(price * 0.45) : 15, stock + (sale ? 22 : 0) + (c === 'vel' ? 3 : 0), sale, 'ud'])
      products.push({ id: row.id, name, price, sale })
    }
    const cats = {}
    for (const [i, [n, col, d]] of [['Oro', '#b8913f', 'Gasta más de 800 € al año'], ['Plata', '#9aa1a8', 'Viene cada mes'], ['Bronce', '#a7714a', 'Clienta habitual']].entries()) {
      cats[n] = (await one('insert into public.client_categories (center_id, name, color, description, sort_order) values ($1,$2,$3,$4,$5) returning id', [center, n, col, d, i])).id
    }
    const laserLegs = services.find((s) => s.name === 'Depilación láser piernas')
    const higiene = services.find((s) => s.name === 'Higiene facial')
    const bonoLaser = (await one('insert into public.package_types (center_id, name, service_id, sessions, price, validity_days) values ($1,$2,$3,6,$4,365) returning id', [center, 'Bono 6 sesiones láser piernas', laserLegs.id, c === 'seg' ? 450 : 420])).id
    const bonoHig = (await one('insert into public.package_types (center_id, name, service_id, sessions, price, validity_days) values ($1,$2,$3,5,$4,365) returning id', [center, 'Bono 5 higienes faciales', higiene.id, c === 'seg' ? 250 : 230])).id
    clinics[c] = { center, rooms, machines, services, products, cats, bonoLaser, bonoHig, laserLegs, higiene }
  }

  // ── Clientas ──
  const usedNames = new Set()
  for (const c of ['seg', 'vel']) {
    const k = clinics[c]
    k.clients = []
    for (let i = 0; i < 34; i++) {
      let name
      do { name = `${pick(FIRST)} ${pick(LAST)} ${pick(LAST)}` } while (usedNames.has(name))
      usedNames.add(name)
      const birthday = i === 0 ? `19${80 + Math.floor(r() * 15)}${today.slice(4)}` : `19${60 + Math.floor(r() * 40)}-${String(1 + Math.floor(r() * 12)).padStart(2, '0')}-${String(1 + Math.floor(r() * 28)).padStart(2, '0')}`
      const cat = i < 4 ? k.cats.Oro : i < 10 ? k.cats.Plata : i < 18 ? k.cats.Bronce : null
      const row = await one(`insert into public.clients (center_id, full_name, phone, email, birth_date, source, whatsapp_opt_in, marketing_opt_in, privacy_accepted_at, category_id, created_at)
        values ($1,$2,$3,$4,$5,$6,true,$7, now() - interval '200 days', $8, now() - ($9 || ' days')::interval) returning id`,
      [k.center, name, `+346${c === 'seg' ? '1' : '2'}${String(1000000 + i * 7919).slice(0, 7)}`, r() < 0.6 ? `${name.split(' ')[0].toLowerCase().normalize('NFD').replace(/[^a-z]/g, '')}${i}@correo.es` : null,
        birthday, pick(['recepcion', 'telefono', 'instagram', 'web', 'booksy', 'presencial', 'google']), r() < 0.7, cat, String(30 + Math.floor(r() * 600))])
      k.clients.push(row.id)
    }
  }
  // La misma persona en las dos clínicas: dos fichas separadas
  await db.query(`insert into public.clients (center_id, full_name, phone, source, marketing_opt_in) values ($1, 'Rosa Martí Serra', '+34600999888', 'recepcion', true), ($2, 'Rosa Martí Serra', '+34600999888', 'web', false)`, [ids.seg, ids.vel])

  // ── Citas: cinco semanas atrás y diez días adelante ──
  const now = Date.now()
  const plan = {
    seg: [['Cabina 1', S.laia, 'estetica'], ['Cabina 2', S.judit, 'estetica'], ['Cabina láser', S.nati, 'laser'], ['Consulta médica', S['dra.sara'], 'medicina']],
    vel: [['Cabina 1', S.clara, 'estetica'], ['Cabina 2', S.anna, 'mix'], ['Consulta médica', S['dra.sara'], 'medicina']],
  }
  const appts = []
  for (let d = -35; d <= 10; d++) {
    const key = addDays(today, d)
    const wd = weekday(key)
    if (wd === 0) continue
    for (const c of ['seg', 'vel']) {
      const k = clinics[c]
      const lastHour = wd === 6 ? 13 : c === 'seg' ? 19 : 19
      for (const [roomName, staffId, kind] of plan[c]) {
        // La doctora: Viladecans lunes, miércoles, viernes y sábado; Sant Celoni martes y jueves
        if (kind === 'medicina' && ((c === 'seg' && [2, 4].includes(wd)) || (c === 'vel' && ![2, 4].includes(wd)))) continue
        for (let h = 9; h <= lastHour; h++) {
          if (h === 14 || h === 15) continue
          const fill = d < 0 ? 0.55 : d === 0 ? 0.62 : Math.max(0.12, 0.5 - d * 0.04)
          if (r() > fill) continue
          const pool = k.services.filter((s) => (kind === 'medicina' ? s.area === 'medicina'
            : kind === 'laser' ? s.laser
              : kind === 'mix' ? s.area === 'estetica'
                : s.area === 'estetica' && !s.laser && !s.machine))
          const svc = pick(pool)
          const start = zonedTime(key, h * 60 + (svc.dur <= 30 && r() < 0.3 ? 30 : 0))
          const end = new Date(start.getTime() + svc.dur * 60000)
          let status = 'confirmed'
          if (end.getTime() < now) { const x = r(); status = x < 0.05 ? 'no_show' : x < 0.11 ? 'cancelled' : 'completed' } else if (d > 0 && r() < 0.18) status = 'pending'
          appts.push({ c, center: k.center, client: pick(k.clients), service: svc, staff: staffId, room: k.rooms[roomName], start, end, status,
            source: pick(['recepcion', 'recepcion', 'telefono', 'whatsapp', 'web', 'booksy', 'instagram']) })
        }
      }
    }
  }
  // Una sola consulta por grupo para que vaya rápido
  for (let i = 0; i < appts.length; i += 60) {
    const chunk = appts.slice(i, i + 60)
    const params = []
    const values = chunk.map((a) => {
      a.id = uuid()
      params.push(a.id, a.center, a.client, a.service.id, a.staff, a.room, a.service.machine, a.start.toISOString(), a.end.toISOString(), a.status, a.source, a.service.price,
        a.status === 'cancelled' ? 'Cancelada por la clienta' : null, a.start.getTime() - 3 * 86400e3 < now ? new Date(a.start.getTime() - 3 * 86400e3).toISOString() : new Date().toISOString())
      const b = params.length - 14
      return `($${b + 1},$${b + 2},$${b + 3},$${b + 4},$${b + 5},$${b + 6},$${b + 7},$${b + 8},$${b + 9},$${b + 10},$${b + 11},$${b + 12},$${b + 13},$${b + 14})`
    })
    await db.query(`insert into public.appointments (id, center_id, client_id, service_id, staff_id, room_id, machine_id, starts_at, ends_at, status, source, price, cancel_reason, created_at) values ${values.join(',')}`, params)
  }

  // ── Las funciones del CRM se usan como gerencia ──
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [manager])

  // Tarjetas regalo vendidas hace semanas
  const gift = { seg: [], vel: [] }
  for (const c of ['seg', 'vel']) {
    const k = clinics[c]
    for (const [i, amount] of [50, 100, 100, 150, 200, 60].entries()) {
      const t = (await one('select public.create_ticket($1::jsonb) as id', [JSON.stringify({
        center_id: k.center, client_id: k.clients[20 + i],
        lines: [{ kind: 'tarjeta_regalo', unit_price: amount, gift: { beneficiary_name: `${pick(FIRST)} ${pick(LAST)}`, message: i % 2 ? '¡Feliz cumpleaños! Date un capricho.' : null } }],
        payments: [{ method: pick(['tarjeta', 'efectivo', 'bizum']), amount }],
      })])).id
      const when = new Date(now - (10 + i * 9) * 86400e3).toISOString()
      await db.query('update public.tickets set created_at = $2 where id = $1', [t, when])
      await db.query('update public.payments set paid_at = $2 where ticket_id = $1', [t, when])
      await db.query('update public.gift_cards set issued_at = $2 where ticket_id = $1', [t, when])
      gift[c].push((await one('select code from public.gift_cards where ticket_id = $1', [t])).code)
    }
  }

  // Tickets de las citas realizadas
  let n = 0
  for (const a of appts.filter((x) => x.status === 'completed')) {
    const k = clinics[a.c]
    const lines = [{ kind: a.service.area, service_id: a.service.id, unit_price: a.service.price, staff_id: a.staff, discount_pct: r() < 0.1 ? 10 : 0 }]
    if (r() < 0.22) { const p = pick(k.products.filter((x) => x.sale)); lines.push({ kind: 'producto', product_id: p.id, unit_price: p.price, qty: r() < 0.2 ? 2 : 1 }) }
    const total = lines.reduce((t, l) => t + (l.qty || 1) * l.unit_price * (1 - (l.discount_pct || 0) / 100), 0)
    const payments = []
    n++
    if (n % 37 === 0 && gift[a.c].length) {
      const code = gift[a.c][n % gift[a.c].length]
      const bal = Number((await one('select balance from public.gift_cards where code = $1', [code])).balance)
      const use = Math.min(bal, total)
      if (use > 0) payments.push({ method: 'tarjeta_regalo', amount: use, gift_code: code })
      if (total - use > 0) payments.push({ method: 'tarjeta', amount: Math.round((total - use) * 100) / 100 })
    } else if (n % 23 === 0) {
      payments.push({ method: 'efectivo', amount: Math.round(total * 0.5 * 100) / 100 }) // queda pendiente
    } else if (total > 0) {
      payments.push({ method: pick(['tarjeta', 'tarjeta', 'tarjeta', 'efectivo', 'bizum']), amount: Math.round(total * 100) / 100 })
    }
    await db.exec('savepoint t')
    try {
      await db.query('select public.create_ticket($1::jsonb)', [JSON.stringify({
        center_id: a.center, client_id: a.client, appointment_id: a.id, lines, payments,
        notes: r() < 0.08 ? pick(['Muy contenta con el resultado.', 'Revisión en 15 días.', 'Piel algo sensible, usar producto sin perfume.']) : null,
      })])
      await db.exec('release savepoint t')
    } catch { await db.exec('rollback to savepoint t') /* se salta */ }
  }
  await db.query(`update public.tickets t set created_at = a.ends_at from public.appointments a where a.id = t.appointment_id`)
  await db.query(`update public.payments p set paid_at = t.created_at from public.tickets t where p.ticket_id = t.id and t.appointment_id is not null`)
  await db.query(`update public.stock_moves m set created_at = t.created_at from public.tickets t where m.ticket_id = t.id`)

  // Bonos
  for (const c of ['seg', 'vel']) {
    const k = clinics[c]
    for (const [i, cl] of k.clients.slice(0, 6).entries()) {
      const laser = i % 2 === 0
      const total = laser ? 6 : 5
      const bought = new Date(now - (40 + i * 20) * 86400e3)
      const pkg = await one(`insert into public.client_packages (client_id, package_type_id, name, service_id, sessions_total, price, purchased_at, expires_at)
        values ($1,$2,$3,$4,$5,$6,$7,$8) returning id`, [cl, laser ? k.bonoLaser : k.bonoHig, laser ? 'Bono 6 sesiones láser piernas' : 'Bono 5 higienes faciales',
        laser ? k.laserLegs.id : k.higiene.id, total, laser ? 450 : 250, bought.toISOString(), new Date(bought.getTime() + (i === 1 ? 70 : 365) * 86400e3).toISOString().slice(0, 10)])
      await db.query(`insert into public.payments (center_id, client_id, client_package_id, concept, amount, method, paid_at) values ($1,$2,$3,$4,$5,'tarjeta',$6)`,
        [k.center, cl, pkg.id, `Bono: ${laser ? 'láser piernas' : 'higienes faciales'}`, laser ? 450 : 250, bought.toISOString()])
      const used = [2, 4, 1, 3, 5, 2][i] % total
      for (let u = 0; u < used; u++) await db.query('insert into public.package_uses (client_package_id, used_at) values ($1, $2)', [pkg.id, new Date(bought.getTime() + (u + 1) * 30 * 86400e3).toISOString()])
    }
  }

  // Anotaciones, salud, expediente, mensajes, lista de espera
  for (const c of ['seg', 'vel']) {
    const k = clinics[c]
    const author = c === 'seg' ? S.leti : S.marta
    await db.query(`insert into public.client_notes (client_id, body, pinned, author_id, created_at) values
      ($1, 'Piel sensible: usar siempre productos sin perfume.', true, $3, now() - interval '60 days'),
      ($1, 'Prefiere cita por la tarde, a partir de las 17:00.', false, $3, now() - interval '20 days'),
      ($2, 'Interesada en hilos tensores para primavera. Darle presupuesto en la próxima visita.', false, $3, now() - interval '3 days')`, [k.clients[0], k.clients[1], author])
    await db.query(`insert into public.client_health (client_id, allergies, medication, contraindications) values ($1, 'Látex', 'Ninguna', 'Evitar el sol tras peelings'), ($2, null, 'Anticonceptivos', null)`, [k.clients[0], k.clients[2]])
    const med = appts.filter((a) => a.c === c && a.status === 'completed' && a.service.area === 'medicina').slice(0, 6)
    for (const a of med) {
      await db.query(`insert into public.treatment_records (client_id, appointment_id, service_id, staff_id, performed_at, zone, parameters, products_used, notes, aftercare)
        values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`, [a.client, a.id, a.service.id, a.staff, a.end.toISOString(), pick(['Labios', 'Frente y entrecejo', 'Tercio medio', 'Mejillas']),
        pick(['1 ml', '20 U', '2 viales', '0,5 ml por lado']), pick(['Ácido hialurónico reticulado', 'Toxina botulínica tipo A', 'Cóctel de vitaminas']), 'Buena tolerancia. Sin incidencias.', 'Frío local si hay inflamación. Revisión en 15 días.'])
    }
    const soon = appts.filter((a) => a.c === c && a.start.getTime() > now && a.start.getTime() < now + 2 * 86400e3 && a.status === 'confirmed').slice(0, 10)
    for (const a of soon) {
      await db.query(`insert into public.messages (center_id, client_id, appointment_id, direction, kind, phone, body, status, created_at)
        select $1, $2, $3, 'out', 'confirmation', c.phone, 'Tu cita está confirmada: ' || $4 || '.', 'read', now() - interval '2 days' from public.clients c where c.id = $2`, [a.center, a.client, a.id, a.service.name])
    }
    if (soon[0]) {
      await db.query(`insert into public.messages (center_id, client_id, appointment_id, direction, kind, phone, body, status, created_at)
        select $1, $2, $3, 'in', 'reply', c.phone, 'Confirmo', 'received', now() - interval '3 hours' from public.clients c where c.id = $2`, [soon[0].center, soon[0].client, soon[0].id])
    }
    await db.query(`insert into public.messages (center_id, client_id, direction, kind, phone, body, status, created_at)
      select $1, c.id, 'in', 'free', c.phone, '¡Hola! ¿Tenéis hueco esta semana para una higiene facial?', 'received', now() - interval '40 minutes' from public.clients c where c.id = $2`, [k.center, k.clients[5]])
    await db.query(`insert into public.waitlist (center_id, client_id, service_id, preferences) values ($1,$2,$3,'Tardes, a partir de las 17:00'), ($1,$4,$5,'Cualquier día por la mañana')`,
      [k.center, k.clients[7], k.laserLegs.id, k.clients[8], k.higiene.id])
  }

  // IA de WhatsApp: activada en las dos clínicas, con conversaciones de ejemplo
  const AI_INFO = `Formas de pago: tarjeta, efectivo y Bizum.
Cancelaciones: avisar con 24 h de antelación, por aquí o llamando.
La primera visita de medicina estética es una valoración gratuita con la doctora.
Tarjetas regalo: se compran en la clínica, desde 30 €.`
  for (const c of ['seg', 'vel']) {
    const k = clinics[c]
    const centerPhone = c === 'seg' ? '930 00 00 00' : '938 67 58 22'
    await db.query(`update public.centers set ai_enabled = true, ai_info = $2, ai_settings = '{"pause_hours":12}' where id = $1`, [k.center, AI_INFO])
    const cli = async (i) => (await one('select id, full_name, phone from public.clients where id = $1', [k.clients[i]]))
    const msg = (center, client, phone, dir, body, minutesAgo, byAi = false) => db.query(
      `insert into public.messages (center_id, client_id, direction, kind, phone, body, status, by_ai, created_at) values ($1,$2,$3,'free',$4,$5,$6,$7, now() - ($8 || ' minutes')::interval)`,
      [center, client, dir, phone, body, dir === 'in' ? 'received' : 'read', byAi, String(minutesAgo)])
    const conv = (phone, client, extra = {}) => db.query(
      `insert into public.wa_conversations (center_id, phone, client_id, needs_human, handoff_reason, handoff_at, last_in_at) values ($1,$2,$3,$4,$5,$6, now() - interval '5 minutes')`,
      [k.center, phone, client, Boolean(extra.needs), extra.reason || null, extra.needs ? new Date(now - 20 * 60000).toISOString() : null])

    // 1. Reserva hecha por la IA
    const a = await cli(11)
    let booked = null
    for (let d = 1; d <= 8 && !booked; d++) {
      const key = addDays(today, d)
      if ([0, 6].includes(weekday(key))) continue
      for (const h of [17, 18, 16, 12]) {
        const start = zonedTime(key, h * 60 + 30, 'Europe/Madrid')
        await db.exec('savepoint ia')
        try {
          await db.query(`insert into public.appointments (center_id, client_id, service_id, room_id, starts_at, ends_at, status, source, price, notes)
            values ($1,$2,$3,$4,$5,$6,'confirmed','whatsapp',$7,'Reservada por la IA de WhatsApp')`,
          [k.center, a.id, k.higiene.id, k.rooms['Cabina 1'], start.toISOString(), new Date(start.getTime() + 3600e3).toISOString(), k.higiene.price ?? 55])
          await db.exec('release savepoint ia')
          booked = start; break
        } catch { await db.exec('rollback to savepoint ia') }
      }
    }
    if (booked) {
      const day = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Madrid' }).format(booked)
      const time = new Intl.DateTimeFormat('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' }).format(booked)
      const first = a.full_name.split(' ')[0]
      await msg(k.center, a.id, a.phone, 'in', 'Hola! ¿Tenéis hueco para una higiene facial esta semana por la tarde?', 95)
      await msg(k.center, a.id, a.phone, 'out', `¡Hola ${first}! Sí 😊 Para la *higiene facial* (60 min, ${k.higiene.price ?? 55} €) tengo libre el ${day} a las ${time}. ¿Te va bien o prefieres que mire otro día?`, 94, true)
      await msg(k.center, a.id, a.phone, 'in', 'Perfecto, ese me va genial', 80)
      await msg(k.center, a.id, a.phone, 'out', `¡Hecho! ✅ Te he reservado la *higiene facial* el ${day} a las ${time}. El día antes te mandamos un recordatorio. ¡Hasta pronto!`, 79, true)
      await conv(a.phone, a.id)
    }

    // 2. Pregunta médica: la IA la pasa a recepción
    const b = await cli(12)
    await msg(k.center, b.id, b.phone, 'in', 'Hola, hace 3 días me hice los labios y hoy tengo un bultito en un lado, ¿es normal?', 22)
    await msg(k.center, b.id, b.phone, 'out', `Gracias por escribirnos, ${b.full_name.split(' ')[0]}. Esto tiene que valorarlo el equipo médico, así que te paso con recepción y te contestan enseguida. Si notas dolor fuerte, fiebre o mucha inflamación, llámanos ya al ${centerPhone}.`, 21, true)
    await conv(b.phone, b.id, { needs: true, reason: 'URGENTE · Bulto en el labio 3 días después del relleno' })

    // 3. Alguien que aún no es clienta pregunta un precio
    const phone = c === 'seg' ? '+34655123456' : '+34677654321'
    await msg(k.center, null, phone, 'in', 'Buenas, ¿cuánto cuesta la depilación láser de axilas?', 12)
    const axilas = k.services.find((x) => x.name === 'Depilación láser axilas')
    await msg(k.center, null, phone, 'out', `¡Hola! La *depilación láser de axilas* cuesta ${axilas.price} € la sesión y dura unos 20 minutos. También tenemos bonos de varias sesiones que salen más a cuenta. ¿Quieres que te busque hueco?`, 11, true)
    await conv(phone, null)
  }

  // Historial de WhatsApp automático (últimos 30 días y próximas 24 h), para ver las cifras
  await db.exec(`select setseed(0.42)`)
  await db.exec(`update public.centers set wa_phone_id = 'prueba-' || slug`)
  // Recordatorios: 24 h antes de cada cita con WhatsApp, leídos casi todos
  await db.exec(`
    with r as (
      select a.*, c.phone, c.full_name, s.name as sname, x.name as cname, random() as p
        from public.appointments a join public.clients c on c.id = a.client_id join public.services s on s.id = a.service_id
        join public.centers x on x.id = a.center_id
       where c.whatsapp_opt_in and c.phone is not null and a.starts_at - interval '24 hours' < now()
         and a.starts_at > now() - interval '30 days' and a.status <> 'cancelled')
    insert into public.messages (center_id, client_id, appointment_id, direction, kind, phone, body, status, created_at)
    select center_id, client_id, id, 'out', 'reminder', phone,
           'Hola ' || split_part(full_name, ' ', 1) || ', te recordamos tu cita de ' || sname || ' en ' || cname || ' mañana a las ' || to_char(starts_at at time zone 'Europe/Madrid', 'HH24:MI') || '.',
           case when p < 0.03 then 'failed' when p < 0.85 then 'read' else 'delivered' end, starts_at - interval '24 hours'
      from r`)
  await db.exec(`update public.messages set error = 'El número no tiene WhatsApp' where status = 'failed'`)
  await db.exec(`update public.appointments a set reminder_sent_at = m.created_at from public.messages m where m.appointment_id = a.id and m.kind = 'reminder' and m.status <> 'failed'`)
  // Respuestas a los botones: la mayoría confirma
  await db.exec(`
    with r as (select m.*, random() as p from public.messages m where m.kind = 'reminder' and m.status = 'read')
    insert into public.messages (center_id, client_id, appointment_id, direction, kind, phone, body, status, created_at)
    select center_id, client_id, appointment_id, 'in', 'reply', phone,
           case when p < 0.07 then 'Cambiar la cita' when p < 0.1 then 'Cancelar' else 'Confirmo' end, 'received', created_at + (p * interval '3 hours')
      from r where p < 0.78`)
  await db.exec(`update public.appointments a set client_confirmed_at = m.created_at from public.messages m where m.appointment_id = a.id and m.kind = 'reply' and m.body = 'Confirmo'`)
  // Indicaciones antes y cuidados después
  await db.exec(`
    insert into public.messages (center_id, client_id, appointment_id, direction, kind, phone, body, status, created_at)
    select a.center_id, a.client_id, a.id, 'out', 'pre', c.phone, 'Para tu cita de ' || s.name || ': ' || s.pre_instructions,
           case when random() < 0.8 then 'read' else 'delivered' end, a.starts_at - interval '22 hours'
      from public.appointments a join public.clients c on c.id = a.client_id join public.services s on s.id = a.service_id
     where s.pre_instructions is not null and c.whatsapp_opt_in and a.starts_at > now() - interval '30 days' and a.starts_at < now() + interval '20 hours' and a.status <> 'cancelled'`)
  await db.exec(`
    insert into public.messages (center_id, client_id, appointment_id, direction, kind, phone, body, status, created_at)
    select a.center_id, a.client_id, a.id, 'out', 'post', c.phone, 'Gracias por venir. Para tu ' || s.name || ': ' || s.post_instructions,
           case when random() < 0.75 then 'read' else 'delivered' end, a.ends_at + interval '30 minutes'
      from public.appointments a join public.clients c on c.id = a.client_id join public.services s on s.id = a.service_id
     where s.post_instructions is not null and c.whatsapp_opt_in and a.status = 'completed' and a.ends_at > now() - interval '30 days'`)
  // Algún cumpleaños y seguimiento
  await db.exec(`
    insert into public.messages (center_id, client_id, direction, kind, phone, body, status, created_at)
    select center_id, id, 'out', 'birthday', phone, '¡Feliz cumpleaños, ' || split_part(full_name, ' ', 1) || '!', 'read', now() - (random() * interval '25 days')
      from public.clients where marketing_opt_in and phone is not null order by random() limit 6`)

  // Caja de ayer cerrada en las dos clínicas
  for (const c of ['seg', 'vel']) {
    const y = addDays(today, -1)
    if (weekday(y) === 0) continue
    await db.query(`insert into public.cash_closings (center_id, day, totals, expected_cash, counted_cash, notes, closed_by)
      select $1, $2::date, coalesce(jsonb_object_agg(method, t), '{}'), coalesce(sum(t) filter (where method = 'efectivo'), 0), coalesce(sum(t) filter (where method = 'efectivo'), 0), 'Todo cuadra', $3
        from (select method, sum(amount) t from public.payments where center_id = $1 and (paid_at at time zone 'Europe/Madrid')::date = $2::date group by method) x`, [clinics[c].center, y, c === 'seg' ? S.nati : S.anna])
  }
  // Consentimientos: plantillas de ejemplo y algunos ya firmados
  const CONSENTS = [
    ['Consentimiento para tratamiento con toxina botulínica', /toxina/i],
    ['Consentimiento para rellenos con ácido hialurónico', /hialur|relleno|labios/i],
    ['Consentimiento para depilación láser', /láser|laser/i],
    ['Consentimiento para peeling químico', /peeling/i],
    ['Protección de datos y uso de imágenes', null],
  ]
  for (const c of ['seg', 'vel']) {
    const k = clinics[c]
    const tpl = {}
    for (const [title, re] of CONSENTS) {
      const svc = re ? k.services.filter((s) => re.test(s.name)).map((s) => s.id) : []
      const body = re
        ? `Yo, {clienta}, declaro que he sido informada de forma clara sobre ${title.replace('Consentimiento para ', '').replace('tratamiento con ', 'el tratamiento con ')}: en qué consiste, sus beneficios, sus riesgos y efectos secundarios más frecuentes (enrojecimiento, inflamación, hematomas o molestias leves y pasajeras), las alternativas y los cuidados que debo seguir después.\n\nHe podido hacer todas las preguntas que he querido y he informado de mis alergias, medicación y enfermedades. Entiendo que el resultado puede variar de una persona a otra.\n\nDoy mi consentimiento para que se me realice el tratamiento y sé que puedo revocarlo en cualquier momento antes de hacerlo.\n\n(Texto de ejemplo: la clínica lo revisa y lo adapta con su dirección médica.)`
        : 'Yo, {clienta}, autorizo a la clínica a tratar mis datos para gestionar mis citas, mi historial y la facturación, y a guardar fotos de antes y después en mi expediente, que solo verá el equipo clínico. No se usarán con fines publicitarios sin mi permiso expreso.\n\nPuedo ejercer mis derechos de acceso, rectificación y supresión escribiendo a la clínica.\n\n(Texto de ejemplo: la clínica lo revisa con su asesoría.)'
      tpl[title] = (await one('insert into public.consent_templates (center_id, title, body, service_ids) values ($1,$2,$3,$4) returning id', [k.center, title, body, svc])).id
    }
    const med = appts.filter((a) => a.c === c && a.status === 'completed' && /toxina|hialur|labios/i.test(a.service.name)).slice(0, 5)
    for (const a of med) {
      const t = tpl[/toxina/i.test(a.service.name) ? CONSENTS[0][0] : CONSENTS[1][0]]
      await db.query('select set_config($1, $2, false)', ['request.jwt.claim.sub', c === 'seg' ? S.leti : S.marta])
      await db.query(`select public.sign_consent($1, $2, $3, (select full_name from public.clients where id = $1), $4)`, [a.client, t, DEMO_SIGNATURE, a.id])
    }
    await db.query('select set_config($1, $2, false)', ['request.jwt.claim.sub', manager])
  }

  // Retoques, enlace de reseñas y valoraciones de las visitas
  await db.exec(`update public.services set recall_days = case when name ilike '%toxina%' then 120 when name ilike '%labios%' or name ilike '%hialur%' then 270 when name ilike '%mesoterapia%' then 30 else recall_days end`)
  await db.exec(`update public.centers set review_url = 'https://g.page/r/ejemplo/review'`)
  await db.exec(`
    insert into public.visit_ratings (center_id, client_id, appointment_id, rating, review_asked, created_at)
    select a.center_id, a.client_id, a.id, r, r >= 4, a.ends_at + interval '2 days'
      from (select a.*, (array[5,5,5,4,5,4,5,3,5,2])[1 + abs(hashtext(a.id::text)) % 10] as r
              from public.appointments a where a.status = 'completed' and a.ends_at > now() - interval '25 days' and a.ends_at < now() - interval '2 days'
             order by a.id limit 40) a`)

  // Unas cuantas clientas fieles que llevan tiempo sin venir (para «En riesgo de perderse»)
  for (const c of ['seg', 'vel']) {
    const k = clinics[c]
    for (const [j, cl] of k.clients.slice(-3).entries()) {
      await db.query(`delete from public.appointments where client_id = $1`, [cl])
      for (let v = 0; v < 4; v++) {
        const start = new Date(now - (200 - v * 28 + j * 9) * 86400e3); start.setUTCHours(9 + j, 0, 0, 0)
        await db.query(`insert into public.appointments (center_id, client_id, service_id, starts_at, ends_at, status, price, source)
          values ($1, $2, $3, $4, $5, 'completed', $6, 'recepcion')`, [k.center, cl, k.higiene.id, start.toISOString(), new Date(start.getTime() + 3600e3).toISOString(), k.higiene.price])
      }
    }
  }

  // Presupuestos: uno pendiente a plazos y uno aceptado y firmado en cada clínica
  for (const c of ['seg', 'vel']) {
    const k = clinics[c]
    const pick2 = (re) => k.services.find((s) => re.test(s.name))
    const line = (s, qty = 1, dto = 0) => ({ kind: s.area, service_id: s.id, name: s.name, category: s.category, qty, unit_price: Number(s.price), discount_pct: dto, total: Math.round(qty * Number(s.price) * (1 - dto / 100) * 100) / 100 })
    const a = [line(pick2(/toxina/i)), line(pick2(/mesoterapia/i), 3, 10)]
    const b = [line(pick2(/láser piernas/i), 6, 15)]
    const sum = (ls) => Math.round(ls.reduce((t, l) => t + l.total, 0) * 100) / 100
    const third = Math.round(sum(a) / 3 * 100) / 100
    const due = (m) => { const d = new Date(now); d.setMonth(d.getMonth() + m); return d.toISOString().slice(0, 10) }
    await db.query(`insert into public.quotes (center_id, client_id, title, lines, total, installments, valid_until, notes, created_at)
      values ($1,$2,'Plan de rejuvenecimiento facial',$3,$4,$5,$6,'Incluye revisión gratuita a los 15 días de la toxina.', now() - interval '3 days')`,
    [k.center, k.clients[1], JSON.stringify(a), sum(a), JSON.stringify([0, 1, 2].map((m) => ({ due: due(m), amount: m < 2 ? third : Math.round((sum(a) - third * 2) * 100) / 100 }))), due(1)])
    await db.query(`insert into public.quotes (center_id, client_id, title, lines, total, valid_until, status, accepted_at, accepted_name, signature, created_at)
      values ($1,$2,'Bono láser piernas a medida',$3,$4,$5,'aceptado', now() - interval '1 day', (select full_name from public.clients where id = $2), $6, now() - interval '6 days')`,
    [k.center, k.clients[2], JSON.stringify(b), sum(b), due(1), DEMO_SIGNATURE])
  }

  // Facturación: una empresa de ejemplo por clínica y las facturas de lo vendido, por orden de fecha
  for (const [c, name, nif, city] of [['seg', 'Clíniques Segalà, S.L. (datos de ejemplo)', 'B65543217', 'Viladecans'], ['vel', 'Clíniques Vela-Segalà, S.L. (datos de ejemplo)', 'B66123456', 'Sant Celoni']]) {
    const e = await one(`insert into public.billing_entities (legal_name, nif, address, postal_code, city, province, auto_invoice, invoice_note)
      values ($1, $2, 'Calle de ejemplo, 1', $3, $4, 'Barcelona', true, 'Datos fiscales de ejemplo: se cambian en Ajustes → Facturación.') returning id`,
    [name, nif, c === 'seg' ? '08840' : '08470', city])
    await db.query('update public.centers set billing_entity_id = $1 where id = $2', [e.id, clinics[c].center])
  }
  const sold = (await db.query(`
    select 't' as k, id, created_at as at from public.tickets
    union all select 'p', id, purchased_at from public.client_packages where price > 0
    order by at`)).rows
  for (const x of sold) {
    await db.query(x.k === 't' ? 'select public.invoice_for_ticket($1, $2)' : 'select public.invoice_for_package($1, $2)', [x.id, x.at])
  }
  // Un par de clientas con sus datos fiscales
  for (const c of ['seg', 'vel']) await db.query(`update public.clients set tax_id = '12345678Z', billing_address = 'Calle Mayor, 10 · 08840 Viladecans' where id = $1`, [clinics[c].clients[3]])

  await db.query(`select set_config('request.jwt.claim.sub', '', false)`)
  // El registro de cambios empieza limpio
  await db.query('delete from public.audit_log')
}
