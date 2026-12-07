import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { loadSettings } from './data'
import { friendlyError } from './errors'

const SettingsContext = createContext(null)
const CENTER_KEY = 'crm.centerId'

export function SettingsProvider({ children }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [centerId, setCenterIdState] = useState(() => {
    try { return localStorage.getItem(CENTER_KEY) } catch { return null }
  })

  // Recarga la configuración; devuelve una promesa para poder esperar a que termine
  const reload = useCallback(
    () => loadSettings().then((d) => { setData(d); setError('') }).catch((e) => setError(friendlyError(e))),
    [],
  )

  useEffect(() => {
    let cancelled = false
    loadSettings()
      .then((d) => { if (!cancelled) setData(d) })
      .catch((e) => { if (!cancelled) setError(friendlyError(e)) })
    return () => { cancelled = true }
  }, [])

  const setCenterId = (id) => {
    setCenterIdState(id)
    try { localStorage.setItem(CENTER_KEY, id) } catch { /* sin almacenamiento */ }
  }

  const value = useMemo(() => {
    const activeCenters = data?.centers.filter((c) => c.active) || []
    const center = activeCenters.find((c) => c.id === centerId) || activeCenters[0] || null
    const byId = (list) => Object.fromEntries((list || []).map((x) => [x.id, x]))
    return {
      ...data,
      loaded: Boolean(data),
      error,
      reload,
      center,
      setCenterId,
      activeCenters,
      centerRooms: (data?.rooms || []).filter((r) => r.active && r.center_id === center?.id),
      centerMachines: (data?.machines || []).filter((m) => m.active && m.center_id === center?.id),
      activeServices: (data?.services || []).filter((s) => s.active),
      activeStaff: (data?.staff || []).filter((s) => s.active),
      servicesById: byId(data?.services),
      staffById: byId(data?.staff),
      roomsById: byId(data?.rooms),
      machinesById: byId(data?.machines),
      categoriesById: byId(data?.categories),
      productsById: byId(data?.products),
      templatesByKey: Object.fromEntries((data?.templates || []).map((t) => [t.key, t])),
      crmSettings: { inactive_days: 90, followup_days: 2, gift_card_months: 12, ...(data?.appSettings?.crm || {}) },
      brand: { name: 'Estética Vela-Segalà', color: '#8b6a48', ...(data?.appSettings?.brand || {}) },
    }
  }, [data, error, reload, centerId])

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>
}

export const useSettings = () => useContext(SettingsContext)
