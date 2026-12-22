import { test } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import {
  appointmentParams, buttonPayloads, firstName, parsePayload, phoneToWa, replyText, waToPhone,
} from '../api/_lib/templates.js'
import { reminderAt, reminderDue, reminderLeadHours } from '../api/_lib/reminders.js'
import { validSignature } from '../api/_lib/whatsapp.js'
import { assignLanes, visibleRange } from '../src/lib/agendaLayout.js'
import { parseDayHours, formatDayHours } from '../src/lib/hours.js'
import { normalizePhone, dayHours } from '../src/lib/format.js'

const ID = '6213ddfc-b053-4088-b5a7-da4a3da62be4'

test('variables del mensaje en hora de Madrid aunque el servidor esté en UTC', () => {
  const p = appointmentParams({
    appointment: { starts_at: '2027-01-11T09:00:00Z' }, // 10:00 en Madrid (invierno)
    client: { full_name: 'Laura Pérez Gómez' },
    service: { name: 'Depilación láser' },
    center: { name: 'Viladecans', timezone: 'Europe/Madrid' },
  })
  assert.deepEqual(p, ['Laura', 'Depilación láser', 'Viladecans', 'lunes, 11 de enero', '10:00'])
  const summer = appointmentParams({ appointment: { starts_at: '2027-07-12T08:30:00Z' }, client: {}, service: null, center: null })
  assert.equal(summer[4], '10:30') // horario de verano
  assert.equal(summer[0], 'hola')
  assert.equal(summer[1], 'tu tratamiento')
})

test('botones: ida y vuelta del payload, y rechazo de payloads raros', () => {
  const payloads = buttonPayloads(ID)
  assert.deepEqual(payloads.map(parsePayload).map((x) => x.action), ['CONFIRM', 'RESCHEDULE', 'CANCEL'])
  assert.equal(parsePayload(`DELETE:${ID}`), null)
  assert.equal(parsePayload('CONFIRM:1 or 1=1'), null)
  assert.equal(parsePayload(undefined), null)
})

test('respuestas automáticas', () => {
  const p = ['Laura', 'Láser', 'Viladecans', 'lunes, 11 de enero', '10:00']
  assert.match(replyText('CONFIRM', p), /confirmada/)
  assert.match(replyText('CANCEL', p), /cancelado/)
  assert.match(replyText('RESCHEDULE', p), /recepción/)
})

test('teléfonos', () => {
  assert.equal(normalizePhone('600 11 12 22'), '+34600111222')
  assert.equal(normalizePhone('0034600111222'), '+34600111222')
  assert.equal(normalizePhone('34600111222'), '+34600111222')
  assert.equal(normalizePhone('+33 6 12 34 56 78'), '+33612345678')
  assert.equal(normalizePhone('123'), null)
  assert.equal(waToPhone('34600111222'), '+34600111222')
  assert.equal(phoneToWa('+34600111222'), '34600111222')
  assert.equal(firstName('  Ana  María '), 'Ana')
})

test('recordatorio: 24 h antes, 6 h si se reservó tarde, nada si se reservó con menos de 6 h', () => {
  const at = (h) => new Date(Date.parse('2027-01-11T10:00:00Z') - h * 3600e3).toISOString()
  const appt = (createdHoursBefore) => ({ starts_at: '2027-01-11T10:00:00Z', created_at: at(createdHoursBefore), status: 'confirmed', reminder_sent_at: null })
  // Reservada con 3 días: 24 h antes
  assert.equal(reminderLeadHours(appt(72)), 24)
  assert.equal(reminderAt(appt(72)).toISOString(), '2027-01-10T10:00:00.000Z')
  assert.equal(reminderDue(appt(72), new Date(at(25))), false)
  assert.equal(reminderDue(appt(72), new Date(at(23.9))), true)
  // Reservada con 10 h: 6 h antes
  assert.equal(reminderLeadHours(appt(10)), 6)
  assert.equal(reminderDue(appt(10), new Date(at(8))), false)
  assert.equal(reminderDue(appt(10), new Date(at(5.9))), true)
  // Reservada con 4 h: ninguno
  assert.equal(reminderLeadHours(appt(4)), null)
  assert.equal(reminderDue(appt(4), new Date(at(3))), false)
  // Ya enviado o cancelada: no
  assert.equal(reminderDue({ ...appt(72), reminder_sent_at: at(24) }, new Date(at(20))), false)
  assert.equal(reminderDue({ ...appt(72), status: 'cancelled' }, new Date(at(20))), false)
  // Si la cita ya empieza en menos de 1 h, no
  assert.equal(reminderDue(appt(72), new Date(at(0.5))), false)
})

test('firma de Meta', () => {
  const body = Buffer.from('{"entry":[]}')
  const sig = 'sha256=' + crypto.createHmac('sha256', 'secreto').update(body).digest('hex')
  assert.equal(validSignature(body, sig, 'secreto'), true)
  assert.equal(validSignature(body, sig, 'otro'), false)
  assert.equal(validSignature(body, 'sha256=abc', 'secreto'), false)
  assert.equal(validSignature(body, undefined, 'secreto'), false)
  assert.equal(validSignature(body, sig, undefined), false)
})

test('carriles de la agenda', () => {
  const a = (s, e) => ({ starts_at: `2027-01-11T${s}:00`, ends_at: `2027-01-11T${e}:00` })
  const out = assignLanes([a('10:00', '11:00'), a('10:30', '11:30'), a('11:00', '12:00'), a('13:00', '13:30')])
  assert.deepEqual(out.map((x) => [x.lane, x.lanes]), [[0, 2], [1, 2], [0, 2], [0, 1]])
})

test('rango visible amplía si hay citas fuera de horario', () => {
  const day = new Date(2027, 0, 11)
  const hours = [[540, 1230]]
  assert.deepEqual(visibleRange(hours, [], day), [540, 1260])
  const late = { starts_at: new Date(2027, 0, 11, 21, 0), ends_at: new Date(2027, 0, 11, 21, 45) }
  assert.deepEqual(visibleRange(hours, [late], day), [540, 1320])
  assert.deepEqual(visibleRange([], [], day), [540, 1260])
})

test('horario del centro', () => {
  assert.deepEqual(parseDayHours('9:00-14:00, 16:00-20:30'), [['09:00', '14:00'], ['16:00', '20:30']])
  assert.deepEqual(parseDayHours('Cerrado'), [])
  assert.deepEqual(parseDayHours(''), [])
  assert.throws(() => parseDayHours('14:00-09:00'))
  assert.throws(() => parseDayHours('09:00-14:00, 13:00-15:00'))
  assert.throws(() => parseDayHours('por la mañana'))
  assert.equal(formatDayHours([['09:00', '14:00']]), '09:00-14:00')
  // lunes 11/01/2027 → clave "1"
  assert.deepEqual(dayHours({ 1: [['09:00', '10:00']] }, new Date(2027, 0, 11)), [[540, 600]])
  assert.deepEqual(dayHours({ 1: [['09:00', '10:00']] }, new Date(2027, 0, 17)), []) // domingo
})
