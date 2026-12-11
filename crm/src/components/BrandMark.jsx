import { useContext } from 'react'
import { SettingsContext } from '../lib/settingsContext'
import { brandForCenter, brandForHost } from '../lib/brands'

/**
 * Logo de la clínica activa (Clíniques Segalà o Clíniques Vela-Segalà).
 * - variant "white" para fondos oscuros y "black" para fondos claros.
 * - symbol: solo el símbolo (guion, círculo y sonrisa), para espacios pequeños.
 * - brand: para forzar una marca (por ejemplo, en la pantalla de acceso).
 */
export default function BrandMark({ variant = 'white', symbol = false, height, className = '', brand }) {
  const settings = useContext(SettingsContext)
  const b = brand || (settings?.center ? brandForCenter(settings.center) : brandForHost())
  const src = symbol ? (variant === 'white' ? b.symbolLight : b.symbol) : (variant === 'white' ? b.logoLight : b.logo)
  const h = height || (symbol ? 16 : 28)
  return <img src={src} alt={`${b.name} · Medicina estètica`} style={{ height: h }} className={`block w-auto shrink-0 ${className}`} />
}
