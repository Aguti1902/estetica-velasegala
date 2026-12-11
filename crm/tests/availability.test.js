import { test } from 'node:test'
import assert from 'node:assert/strict'
import { freeSlots, isoWeekday, pickRoom, zonedTime } from '../api/_lib/availability.js'

const HOURS = { 1: [['09:00', '14:00'], ['16:00', '20:00']], 2: [['10:00', '13:00']] }
const hhmm = (d) => new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit' }).format(d)
const NOW = new Date('2026-12-10T08:00:00Z')

test('hora de Madrid, también en verano', () => {
  assert.equal(zonedTime('2026-12-15', 600).toISOString(), '2026-12-15T09:00:00.000Z')
  assert.equal(zonedTime('2027-07-15', 600).toISOString(), '2027-07-15T08:00:00.000Z')
  assert.equal(isoWeekday('2026-12-14'), 1)
  assert.equal(isoWeekday('2026-12-20'), 7)
})

test('huecos dentro del horario, de 15 en 15', () => {
  const s = freeSlots({ date: '2026-12-15', openingHours: HOURS, duration: 60, roomIds: ['r1'], now: NOW })
  assert.deepEqual(s.map(hhmm), ['10:00', '10:15', '10:30', '10:45', '11:00', '11:15', '11:30', '11:45', '12:00'])
})

test('cerrado: sin huecos', () => {
  assert.deepEqual(freeSlots({ date: '2026-12-20', openingHours: HOURS, duration: 30, roomIds: ['r1'], now: NOW }), [])
})

test('con dos cabinas, una cita no quita el hueco; con las dos ocupadas, sí', () => {
  const busy = [{ start: zonedTime('2026-12-15', 600), end: zonedTime('2026-12-15', 660), room_id: 'r1' }]
  const one = freeSlots({ date: '2026-12-15', openingHours: HOURS, duration: 60, roomIds: ['r1', 'r2'], busy, now: NOW })
  assert.ok(one.map(hhmm).includes('10:00'))
  const both = [...busy, { start: zonedTime('2026-12-15', 600), end: zonedTime('2026-12-15', 660), room_id: 'r2' }]
  const none = freeSlots({ date: '2026-12-15', openingHours: HOURS, duration: 60, roomIds: ['r1', 'r2'], busy: both, now: NOW })
  assert.ok(!none.map(hhmm).includes('10:00'))
  assert.ok(!none.map(hhmm).includes('10:45'))
  assert.ok(none.map(hhmm).includes('11:00'))
})

test('la máquina ocupada en otra cabina también quita el hueco', () => {
  const busy = [{ start: zonedTime('2026-12-15', 660), end: zonedTime('2026-12-15', 720), room_id: 'r2', machine_id: 'laser' }]
  const s = freeSlots({ date: '2026-12-15', openingHours: HOURS, duration: 30, roomIds: ['r1', 'r2'], machineId: 'laser', busy, now: NOW })
  assert.ok(!s.map(hhmm).includes('11:00'))
  assert.ok(s.map(hhmm).includes('12:00'))
})

test('bloqueo de toda la clínica y antelación mínima', () => {
  const busy = [{ start: zonedTime('2026-12-14', 540), end: zonedTime('2026-12-14', 840), wholeCenter: true }]
  const now = new Date('2026-12-14T15:00:00Z') // 16:00 en Madrid
  const s = freeSlots({ date: '2026-12-14', openingHours: HOURS, duration: 60, roomIds: ['r1'], busy, now, rules: { min_notice_minutes: 120 } })
  assert.equal(hhmm(s[0]), '18:00')
  assert.equal(hhmm(s.at(-1)), '19:00')
})

test('no más allá de los días permitidos', () => {
  assert.deepEqual(freeSlots({ date: '2027-06-15', openingHours: HOURS, duration: 30, roomIds: ['r1'], now: NOW, rules: { max_days_ahead: 30 } }), [])
})

test('elige la primera cabina libre', () => {
  const busy = [{ start: zonedTime('2026-12-15', 600), end: zonedTime('2026-12-15', 660), room_id: 'r1' }]
  assert.equal(pickRoom({ start: zonedTime('2026-12-15', 630), duration: 30, roomIds: ['r1', 'r2'], busy }), 'r2')
  assert.equal(pickRoom({ start: zonedTime('2026-12-15', 660), duration: 30, roomIds: ['r1', 'r2'], busy }), 'r1')
})
