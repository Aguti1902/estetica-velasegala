import { NavLink } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { useSettings } from '../lib/settings'
import { ROLES } from '../lib/format'
import { ErrorBox, Spinner } from './ui'

const NAV = [
  { to: '/inicio', label: 'Inicio', icon: '⌂' },
  { to: '/agenda', label: 'Agenda', icon: '◷' },
  { to: '/clientas', label: 'Clientas', icon: '♀' },
  { to: '/caja', label: 'Caja', icon: '€' },
  { to: '/mensajes', label: 'WhatsApp', icon: '✆' },
  { to: '/comisiones', label: 'Comisiones', icon: '%', roles: ['admin', 'profesional'] },
  { to: '/inventario', label: 'Inventario', icon: '▦' },
  { to: '/informes', label: 'Informes', icon: '▤', admin: true },
  { to: '/ajustes', label: 'Ajustes', icon: '⚙', admin: true },
  { to: '/actividad', label: 'Actividad', icon: '☰', admin: true },
]

export default function Layout({ children }) {
  const { staff, isAdmin, signOut } = useAuth()
  const settings = useSettings()

  return (
    <div className="flex min-h-full flex-col md:flex-row">
      <aside className="flex shrink-0 flex-col gap-6 border-b border-line bg-white/80 p-5 backdrop-blur md:sticky md:top-0 md:h-screen md:w-60 md:border-r md:border-b-0">
        <div>
          <p className="font-display text-xl font-semibold leading-tight">{settings.brand?.name || 'Vela-Segalà'}</p>
          <p className="text-xs tracking-wide text-muted uppercase">Estética · CRM</p>
        </div>

        {settings.activeCenters?.length > 1 && (
          <select
            className="input"
            value={settings.center?.id || ''}
            onChange={(e) => settings.setCenterId(e.target.value)}
            aria-label="Centro"
          >
            {settings.activeCenters.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        )}

        <nav className="flex gap-1 overflow-x-auto md:flex-col">
          {NAV.filter((n) => (!n.admin || isAdmin) && (!n.roles || n.roles.includes(staff.role))).map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm whitespace-nowrap transition ${
                  isActive ? 'bg-cream font-semibold text-ink ring-1 ring-line' : 'text-muted hover:bg-cream/70'
                }`
              }
            >
              <span aria-hidden className="w-4 text-center">{n.icon}</span>
              {n.label}
            </NavLink>
          ))}
        </nav>

        <div className="flex items-center justify-between gap-3 text-sm md:mt-auto md:block md:border-t md:border-line md:pt-4">
          <div>
            <p className="font-semibold">{staff.full_name}</p>
            <p className="text-xs text-muted">{ROLES[staff.role]}</p>
          </div>
          <button onClick={signOut} className="text-xs font-semibold text-gold-dark hover:underline md:mt-3">Cerrar sesión</button>
        </div>
      </aside>

      <main className="min-w-0 flex-1 p-4 md:p-8">
        {settings.error && <ErrorBox error={settings.error} />}
        {!settings.loaded && !settings.error ? <Spinner /> : children}
      </main>
    </div>
  )
}
