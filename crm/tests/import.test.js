import { test } from 'node:test'
import assert from 'node:assert/strict'
const { guessMapping, buildClients, parseCsv, parseDate, normalizePhone } = await import('../src/lib/importRules.js')

test('reconoce las columnas típicas de una exportación de Gesden', () => {
  const h = ['Nº Historia', 'Apellidos', 'Nombre', 'DNI', 'Fecha Nacimiento', 'Teléfono', 'Móvil', 'E-mail', 'Dirección', 'C.P.', 'Población', 'Observaciones', 'Fecha Alta']
  const m = guessMapping(h)
  assert.equal(m.external_ref, 0)
  assert.equal(m.last_name, 1)
  assert.equal(m.first_name, 2)
  assert.equal(m.tax_id, 3)
  assert.equal(m.birth_date, 4)
  assert.equal(m.phone, 6) // el móvil antes que el fijo
  assert.equal(m.email, 7)
  assert.equal(m.postal_code, 9)
  assert.equal(m.city, 10)
  assert.equal(m.notes, 11)
  assert.equal(m.created_at, 12)
})

test('prepara las clientas: nombre, teléfono, fechas y repetidas', () => {
  const map = { full_name: 0, phone: 1, email: 2, birth_date: 3 }
  const rows = [
    ['GARCÍA LÓPEZ, MARÍA', '600 11 22 33', 'MARIA@Correo.es', '15/03/1985'],
    ['', '600112233', '', ''],
    ['laura pérez', '0034 611 22 33 44', 'mal-email', 31048],
    ['Otra', '600-11-22-33', '', '31/02/1990'],
    [null, null, null, null],
  ]
  const out = buildClients(rows, map)
  assert.equal(out.length, 4)
  assert.equal(out[0].full_name, 'María García López')
  assert.equal(out[0].phone, '+34600112233')
  assert.equal(out[0].email, 'maria@correo.es')
  assert.equal(out[0].birth_date, '1985-03-15')
  assert.equal(out[1].problem, 'Sin nombre')
  assert.equal(out[2].full_name, 'Laura Pérez')
  assert.equal(out[2].phone, '+34611223344')
  assert.equal(out[2].email, null)
  assert.equal(out[2].birth_date, '1985-01-01')
  assert.match(out[3].problem, /Repetida/)
  assert.equal(out[3].birth_date, null) // 31 de febrero no existe
})

test('lee CSV con punto y coma y comillas', () => {
  const rows = parseCsv('\uFEFFNombre;Notas\r\n"Ana";"Dice ""hola""; y adiós"\r\nEva;\r\n')
  assert.deepEqual(rows, [['Nombre', 'Notas'], ['Ana', 'Dice "hola"; y adiós'], ['Eva', '']])
  assert.equal(parseDate('2027-1-5'), '2027-01-05')
  assert.equal(normalizePhone('123'), null)
})
