import { useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { applyBrand, brandForCenter, brandForHost } from './brands'
import { loadSettings, setActiveCenter } from './data'
import { friendlyError } from './errors'
import { SettingsContext } from './settingsContext'
const CENTER_KEY = 'crm.centerId'

/**
 * Configuración de la clínica activa. Viladecans y Sant Celoni son independientes:
 * el catálogo, el equipo, las plantillas y los ajustes que se ven son solo los de la clínica elegida.
 */
export function SettingsProvider({ children }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [centerId, setCenterIdState] = useState(() => {
    try { return localStorage.getItem(CENTER_KEY) } catch { return null }
  })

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
    const hostSlug = brandForHost().slug
    const center = activeCenters.find((c) => c.id === centerId)
      || activeCenters.find((c) => c.slug === hostSlug)
      || activeCenters[0] || null
    const cid = center?.id
    // La capa de datos trabaja siempre con la clínica activa
    setActiveCenter(cid)

    const mine = (list) => (list || []).filter((x) => x.center_id === cid)
    const byId = (list) => Object.fromEntries((list || []).map((x) => [x.id, x]))
    const staffHere = new Set((data?.staffCenters || []).filter((x) => x.center_id === cid).map((x) => x.staff_id))
    const staff = (data?.staff || []).filter((x) => staffHere.has(x.id) || x.is_manager)
    const services = mine(data?.services)
    const products = mine(data?.products)
    const serviceIds = new Set(services.map((x) => x.id))
    // Ajustes: primero el modelo general y encima los de la clínica
    const settingsRows = data?.appSettingsRows || []
    const appSettings = {
      ...Object.fromEntries(settingsRows.filter((r) => r.center_id == null).map((r) => [r.key, r.value])),
      ...Object.fromEntries(settingsRows.filter((r) => r.center_id === cid).map((r) => [r.key, r.value])),
    }
    const templates = mine(data?.templates)
    const brand = brandForCenter(center)

    return {
      ...data,
      loaded: Boolean(data),
      error,
      reload,
      center,
      setCenterId,
      activeCenters,
      brand,
      rooms: mine(data?.rooms),
      machines: mine(data?.machines),
      services,
      products,
      staff,
      categories: mine(data?.categories),
      packageTypes: mine(data?.packageTypes),
      serviceProducts: (data?.serviceProducts || []).filter((x) => serviceIds.has(x.service_id)),
      templates,
      appSettings,
      centerRooms: mine(data?.rooms).filter((r) => r.active),
      centerMachines: mine(data?.machines).filter((m) => m.active),
      activeServices: services.filter((s) => s.active),
      activeStaff: staff.filter((s) => s.active),
      servicesById: byId(data?.services),
      staffById: byId(data?.staff),
      roomsById: byId(data?.rooms),
      machinesById: byId(data?.machines),
      categoriesById: byId(data?.categories),
      productsById: byId(data?.products),
      templatesByKey: Object.fromEntries(templates.map((t) => [t.key, t])),
      crmSettings: { inactive_days: 90, followup_days: 2, gift_card_months: 12, ...(appSettings.crm || {}) },
    }
  }, [data, error, reload, centerId])

  // Colores, icono y título de la clínica
  useEffect(() => { applyBrand(value.brand) }, [value.brand])

  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>
}

export const useSettings = () => useContext(SettingsContext)
