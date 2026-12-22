/**
 * Marca de cada clínica. Cada una entra por su dirección y ve su logo y sus colores
 * desde la pantalla de acceso. Por dentro es el mismo CRM.
 * Lo que se guarde en la ficha de la clínica (centers.brand) tiene prioridad sobre esto.
 */
export const BRANDS = {
  segala: {
    slug: 'segala',
    name: 'Clíniques Segalà',
    place: 'Viladecans',
    domains: ['crm.esteticasegala.com'],
    website: 'https://www.esteticasegala.com',
    logo: '/brands/segala/logo.png',
    logoLight: '/brands/segala/logo-blanco.png',
    symbol: '/brands/segala/simbolo.png',
    symbolLight: '/brands/segala/simbolo-blanco.png',
    favicon: '/brands/segala/favicon.png',
    colors: { accent: '#8b6a48', accentSoft: '#f4ece2', sand: '#c9a882', night: '#161514', night2: '#211f1d', nightLine: '#322f2b' },
    giftPrefix: 'SG',
  },
  vela: {
    slug: 'vela',
    name: 'Clíniques Vela-Segalà',
    place: 'Sant Celoni',
    domains: ['crm.esteticavela.com'],
    website: 'https://www.esteticavela.com',
    logo: '/brands/vela/logo.png',
    logoLight: '/brands/vela/logo-blanco.png',
    symbol: '/brands/vela/simbolo.png',
    symbolLight: '/brands/vela/simbolo-blanco.png',
    favicon: '/brands/vela/favicon.png',
    colors: { accent: '#9a7355', accentSoft: '#f2ebe3', sand: '#d4c2ad', night: '#1f1814', night2: '#2a211c', nightLine: '#3b3029' },
    giftPrefix: 'VS',
  },
}

export const DEFAULT_BRAND = BRANDS.segala

/** Marca según la dirección por la que se entra (antes de iniciar sesión) */
export function brandForHost(host = typeof window !== 'undefined' ? window.location.hostname : '') {
  const h = String(host).toLowerCase()
  const forced = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('clinica') : null
  if (forced && BRANDS[forced]) return BRANDS[forced]
  return Object.values(BRANDS).find((b) => b.domains.some((d) => h === d || h.endsWith(`.${d}`))) || DEFAULT_BRAND
}

/** Marca de una clínica de la base de datos */
export function brandForCenter(center) {
  if (!center) return brandForHost()
  const base = BRANDS[center.slug] || DEFAULT_BRAND
  const b = center.brand || {}
  return {
    ...base,
    name: b.name || base.name,
    place: b.place || base.place,
    giftPrefix: b.gift_prefix || base.giftPrefix,
    colors: { ...base.colors, ...(b.colors || {}) },
  }
}

/** Pone los colores y el icono de la marca en toda la aplicación */
export function applyBrand(brand) {
  if (typeof document === 'undefined' || !brand) return
  const root = document.documentElement.style
  const c = brand.colors
  root.setProperty('--color-accent', c.accent)
  root.setProperty('--color-accent-soft', c.accentSoft)
  root.setProperty('--color-sand', c.sand)
  root.setProperty('--color-night', c.night)
  root.setProperty('--color-night-2', c.night2)
  root.setProperty('--color-night-line', c.nightLine)
  document.title = `CRM · ${brand.name}`
  const icon = document.querySelector('link[rel="icon"]')
  if (icon) icon.href = brand.favicon
  const theme = document.querySelector('meta[name="theme-color"]')
  if (theme) theme.content = c.night
  // App instalable: icono y nombre de la clínica
  const slug = brand.key || (brand.favicon || '').split('/')[2]
  if (slug) {
    const manifest = document.querySelector('link[rel="manifest"]')
    if (manifest) manifest.href = `/brands/${slug}/manifest.webmanifest`
    const touch = document.querySelector('link[rel="apple-touch-icon"]')
    if (touch) touch.href = `/brands/${slug}/apple-touch-icon.png`
    const title = document.querySelector('meta[name="apple-mobile-web-app-title"]')
    if (title) title.content = slug === 'vela' ? 'Vela CRM' : 'Segalà CRM'
  }
}
