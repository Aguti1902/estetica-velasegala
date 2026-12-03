/** Traduce los errores de la base de datos a frases que entienda recepción */
export function friendlyError(error) {
  if (!error) return ''
  const msg = error.message || String(error)
  const code = error.code
  if (code === '23P01' || msg.includes('exclusion constraint')) {
    if (msg.includes('machine')) return 'La máquina ya está ocupada a esa hora.'
    if (msg.includes('room')) return 'La cabina ya está ocupada a esa hora.'
    if (msg.includes('staff')) return 'Esa profesional ya tiene otra cita a esa hora.'
    return 'Ese hueco ya está ocupado.'
  }
  if (msg.includes('bloqueo de agenda')) return 'Ese hueco está bloqueado en la agenda (vacaciones, revisión…).'
  if (code === '23505' && msg.includes('clients_phone')) return 'Ya existe una clienta con ese teléfono.'
  if (code === '23505') return 'Ya existe un registro igual.'
  if (code === '42501' || msg.includes('row-level security')) return 'No tienes permiso para hacer esto.'
  if (msg.includes('appointments_time_ok')) return 'La hora de fin tiene que ser posterior a la de inicio.'
  if (msg.includes('Failed to fetch')) return 'Sin conexión. Revisa internet e inténtalo otra vez.'
  if (msg.includes('Invalid login')) return 'Email o contraseña incorrectos.'
  return msg
}
