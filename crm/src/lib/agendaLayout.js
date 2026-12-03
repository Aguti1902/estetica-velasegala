/**
 * Coloca las citas de una columna en carriles para que no se tapen
 * (solo puede pasar en la columna "Sin cabina"; en las cabinas la base de datos impide solapes).
 * Devuelve cada item con { lane, lanes }.
 */
export function assignLanes(items) {
  const sorted = [...items].sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at))
  const result = []
  let group = []
  let groupEnd = 0
  const flush = () => {
    const laneEnds = []
    for (const it of group) {
      const s = new Date(it.starts_at).getTime()
      let lane = laneEnds.findIndex((end) => end <= s)
      if (lane === -1) { lane = laneEnds.length; laneEnds.push(0) }
      laneEnds[lane] = new Date(it.ends_at).getTime()
      result.push({ ...it, lane })
    }
    const lanes = laneEnds.length
    for (let i = result.length - group.length; i < result.length; i++) result[i].lanes = lanes
    group = []
  }
  for (const it of sorted) {
    const s = new Date(it.starts_at).getTime()
    if (group.length && s >= groupEnd) flush()
    group.push(it)
    groupEnd = Math.max(groupEnd, new Date(it.ends_at).getTime())
  }
  if (group.length) flush()
  return result
}

/**
 * Rango visible del día en minutos desde medianoche, a partir del horario
 * del centro y de las citas que caigan fuera de él.
 */
export function visibleRange(hours, items, dayStart) {
  let from = hours.length ? Math.min(...hours.map((h) => h[0])) : 9 * 60
  let to = hours.length ? Math.max(...hours.map((h) => h[1])) : 21 * 60
  for (const it of items) {
    const s = (new Date(it.starts_at) - dayStart) / 60000
    const e = (new Date(it.ends_at) - dayStart) / 60000
    from = Math.min(from, Math.max(0, s))
    to = Math.max(to, Math.min(24 * 60, e))
  }
  from = Math.floor(from / 60) * 60
  to = Math.ceil(to / 60) * 60
  return [from, to]
}
