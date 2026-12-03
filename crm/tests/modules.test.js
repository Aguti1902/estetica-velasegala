import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fillTemplate, isBirthday, varsFor, waLink } from '../src/lib/messages.js'
import { occupancy, openMinutes, pct, presetRange } from '../src/lib/stats.js'
import { toCsvString } from '../src/lib/csv.js'

test('plantillas de WhatsApp', () => {
  const v = { ...varsFor({ client: { full_name: 'Laura Pérez' }, center: { name: 'Viladecans' } }), indicaciones: 'evita el sol' }
  assert.equal(fillTemplate('Hola {nombre}, en {centro}: {indicaciones}', v), 'Hola Laura, en Viladecans: evita el sol')
  // sin indicaciones no deja "{indicaciones}" a la vista
  assert.equal(fillTemplate('Recuerda: {indicaciones}', { indicaciones: '' }).includes('{'), false)
  // variable desconocida se deja tal cual para que se vea el error
  assert.equal(fillTemplate('Hola {apodo}', v), 'Hola {apodo}')
  assert.equal(waLink('+34 600 111 222', 'Hola Laura'), 'https://wa.me/34600111222?text=Hola%20Laura')
})

test('cumpleaños', () => {
  const today = new Date(2026, 11, 3)
  assert.equal(isBirthday('1990-12-03', today), true)
  assert.equal(isBirthday('1990-12-04', today), false)
  assert.equal(isBirthday(null, today), false)
})

test('ocupación', () => {
  const hours = { 1: [['09:00', '14:00'], ['16:00', '20:00']] } // solo lunes, 9 h
  const from = new Date(2027, 0, 11) // lunes
  const to = new Date(2027, 0, 18)   // lunes siguiente (excluido)
  assert.equal(openMinutes(hours, from, to), 540)
  assert.equal(occupancy(540, 540, 2), 50)
  assert.equal(occupancy(0, 0, 2), 0)
  assert.equal(occupancy(2000, 540, 1), 100)
  assert.equal(pct(1, 3), 33.3)
})

test('periodos', () => {
  const now = new Date(2026, 11, 3)
  const [a, b] = presetRange('mes_pasado', now)
  assert.equal(a.getMonth(), 10); assert.equal(b.getMonth(), 11)
  const [c, d] = presetRange('anio', now)
  assert.equal(c.getFullYear(), 2026); assert.equal(d.getFullYear(), 2027)
  const [e, f] = presetRange('trimestre', now)
  assert.equal(e.getMonth(), 9); assert.equal(f.getMonth(), 0)
})

test('CSV para Excel en español', () => {
  const csv = toCsvString([{ label: 'Nombre', value: (r) => r.n }, { label: 'Importe', value: (r) => r.i }], [{ n: 'Ana; "la rubia"', i: 12.5 }])
  assert.equal(csv, 'Nombre;Importe\r\n"Ana; ""la rubia""";12,5')
})
