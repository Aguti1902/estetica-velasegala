import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeFakeRest } from './helpers/fakeRest.js'
import { lastWeek, weekFigures, weeklyEmail } from '../api/_lib/weekly.js'

test('la semana pasada va de lunes a lunes', () => {
  // Lunes 21 de diciembre de 2026, 7:30 en Madrid
  assert.deepEqual(lastWeek(new Date('2026-12-21T06:30:00Z')), { from: '2026-12-14', to: '2026-12-21', prevFrom: '2026-12-07' })
})

test('cifras de la semana y el correo', async () => {
  const db = makeFakeRest({
    payments: [{ center_id: 'c', paid_at: '2026-12-15T10:00:00Z', amount: 100, method: 'tarjeta' }, { center_id: 'c', paid_at: '2026-12-16T10:00:00Z', amount: 50, method: 'tarjeta_regalo' }],
    appointments: [{ center_id: 'c', starts_at: '2026-12-15T09:00:00Z', status: 'completed', source: 'web', service: { name: 'Higiene facial' } }, { center_id: 'c', starts_at: '2026-12-16T09:00:00Z', status: 'no_show', source: 'recepcion' }],
    clients: [{ center_id: 'c', created_at: '2026-12-15T09:00:00Z', id: 'k' }],
    visit_ratings: [{ center_id: 'c', created_at: '2026-12-17T09:00:00Z', rating: 5 }, { center_id: 'c', created_at: '2026-12-17T10:00:00Z', rating: 4 }],
  })
  const f = await weekFigures({ id: 'c' }, '2026-12-14', '2026-12-21', { db, risk: async () => [{}, {}] })
  assert.equal(f.billed, 100) // lo pagado con tarjeta regalo ya se cobró al venderla
  assert.equal(f.visits, 1)
  assert.equal(f.noShows, 1)
  assert.equal(f.online, 1)
  assert.equal(f.rating, 4.5)
  assert.equal(f.atRisk, 2)
  const mail = weeklyEmail({ week: { from: '2026-12-14' }, clinics: [{ name: 'Viladecans', now: f, prev: { ...f, billed: 80 } }], crmUrl: 'https://crm' })
  assert.equal(mail.subject, 'Resumen de la semana del 14/12/2026')
  assert.match(mail.html, /\+25 %/)
  assert.match(mail.html, /4,5 \/ 5/)
})
