// POST /api/staff/invite  { full_name, email, role, color } — solo administración
import { dbConfigured, insert, inviteUser, staffFromRequest } from '../_lib/db.js'

const ROLES = ['admin', 'recepcion', 'profesional']

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Método no permitido' })
  if (!dbConfigured()) return res.status(503).json({ error: 'Base de datos no configurada' })

  const me = await staffFromRequest(req)
  if (!me) return res.status(401).json({ error: 'Sesión caducada. Vuelve a entrar.' })
  if (me.role !== 'admin') return res.status(403).json({ error: 'Solo administración puede dar de alta al equipo' })

  const { full_name, email, role = 'profesional', color = '#c9a882' } = req.body || {}
  const cleanEmail = String(email || '').trim().toLowerCase()
  if (!full_name?.trim() || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cleanEmail)) {
    return res.status(400).json({ error: 'Revisa el nombre y el email' })
  }
  if (!ROLES.includes(role)) return res.status(400).json({ error: 'Permisos no válidos' })
  if (!/^#[0-9a-f]{6}$/i.test(color)) return res.status(400).json({ error: 'Color no válido' })

  const crmUrl = process.env.CRM_URL || `https://${req.headers.host}`
  try {
    const user = await inviteUser(cleanEmail, `${crmUrl}/?nueva-clave=1`, { full_name: full_name.trim() })
    const [row] = await insert('staff', { id: user.id, full_name: full_name.trim(), email: cleanEmail, role, color })
    return res.status(201).json(row)
  } catch (err) {
    if (err.status === 422 || /already/i.test(err.message)) {
      return res.status(409).json({ error: 'Ese email ya tiene usuario. Si es del equipo, edítalo en la lista.' })
    }
    console.error('invite', err)
    return res.status(500).json({ error: 'No se ha podido enviar la invitación' })
  }
}
