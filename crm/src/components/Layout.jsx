import { useEffect, useState } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import {
  Activity, BarChart3, Boxes, CalendarDays, ChevronsUpDown, Gift, LayoutDashboard, LogOut, Menu, MessageCircle,
  AudioLines, FileText, MoreHorizontal, Percent, Plus, Search, Settings, Sparkles, Users, Wallet, X,
} from 'lucide-react'
import { useAuth } from '../lib/auth'
import { useSettings } from '../lib/settings'
import { ROLES } from '../lib/format'
import CommandPalette from './CommandPalette'
import BrandMark from './BrandMark'
import { Avatar, ErrorBox, Spinner } from './ui'
import { DEMO, resetDemoData } from '../lib/supabase'
import AssistantPanel from './AssistantPanel'
import VoiceCall from './VoiceCall'
import { canListen } from '../lib/voice'

const GROUPS = [
  {
    label: 'Día a día',
    items: [
      { to: '/inicio', label: 'Inicio', icon: LayoutDashboard },
      { to: '/agenda', label: 'Agenda', icon: CalendarDays },
      { to: '/clientas', label: 'Clientas', icon: Users },
      { to: '/caja', label: 'Caja', icon: Wallet },
      { to: '/facturas', label: 'Facturas', icon: FileText },
      { to: '/tarjetas-regalo', label: 'Tarjetas regalo', icon: Gift },
      { to: '/mensajes', label: 'WhatsApp', icon: MessageCircle },
    ],
  },
  {
    label: 'Gestión',
    items: [
      { to: '/comisiones', label: 'Comisiones', icon: Percent, roles: ['admin', 'profesional'] },
      { to: '/inventario', label: 'Inventario', icon: Boxes },
      { to: '/informes', label: 'Informes', icon: BarChart3, admin: true },
    ],
  },
  {
    label: 'Clínica',
    items: [
      { to: '/ajustes', label: 'Ajustes', icon: Settings, admin: true },
      { to: '/actividad', label: 'Actividad', icon: Activity, admin: true },
    ],
  },
]

export default function Layout({ children }) {
  const { staff, isAdmin, signOut } = useAuth()
  const settings = useSettings()
  const nav = useNavigate()
  const location = useLocation()
  const [openFor, setOpenFor] = useState(null) // ruta en la que se abrió el menú móvil
  const [palette, setPalette] = useState(false)
  const [assistant, setAssistant] = useState(false)
  const [call, setCall] = useState(false)
  const startCall = () => { setAssistant(false); setOpenFor(null); setCall(true) }
  const open = openFor === location.pathname

  useEffect(() => {
    const onKey = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setPalette((v) => !v) }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'j') { e.preventDefault(); setAssistant((v) => !v) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const visible = (n) => (!n.admin || isAdmin) && (!n.roles || n.roles.includes(staff.role))

  const sidebar = (
    <div className="flex h-full flex-col bg-night text-night-text">
      <div className="px-5 pt-6 pb-5">
        <BrandMark height={27} />
        <p className="mt-3 flex items-center gap-2 text-xs text-night-text">
          <span className="h-1.5 w-1.5 rounded-full bg-sand shadow-[0_0_8px_rgba(201,168,130,0.8)]" />
          {settings.center ? `${settings.brand.name} · ${settings.center.name}` : 'CRM del equipo'}
        </p>
      </div>

      {settings.activeCenters?.length > 1 && (
        <label className="relative mx-3 mb-2 block">
          <span className="sr-only">Clínica</span>
          <select
            className="w-full appearance-none rounded-[9px] border border-night-line bg-night-2 py-2 pr-8 pl-3 text-sm text-white outline-none focus:border-accent"
            value={settings.center?.id || ''}
            onChange={(e) => settings.setCenterId(e.target.value)}
          >
            {settings.activeCenters.map((c) => <option key={c.id} value={c.id}>Clínica de {c.name}</option>)}
          </select>
          <ChevronsUpDown size={14} className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2" />
        </label>
      )}

      <button
        onClick={() => setPalette(true)}
        className="mx-3 mb-3 flex items-center gap-2 rounded-[9px] border border-night-line bg-night-2 px-3 py-2 text-left text-sm text-night-text transition hover:border-[#45413c] hover:text-white"
      >
        <Search size={15} />
        <span className="flex-1">Buscar…</span>
        <kbd className="rounded border border-night-line px-1.5 font-mono text-[11px]">⌘K</kbd>
      </button>
      <button
        onClick={() => setAssistant(true)}
        className="mx-3 mb-3 flex items-center gap-2 rounded-[9px] border border-sand/30 bg-sand/10 px-3 py-2 text-left text-sm text-[#e6d3b8] transition hover:border-sand/60 hover:text-white"
      >
        <Sparkles size={15} />
        <span className="flex-1">Alba · asistente</span>
        <kbd className="rounded border border-sand/30 px-1.5 font-mono text-[11px]">⌘J</kbd>
      </button>
      {canListen && (
        <button
          onClick={startCall}
          className="mx-3 mb-3 -mt-1.5 flex items-center gap-2 rounded-[9px] px-3 py-1.5 text-left text-sm text-[#e6d3b8] transition hover:bg-sand/10 hover:text-white"
        >
          <AudioLines size={15} />
          <span className="flex-1">Hablar con Alba</span>
        </button>
      )}

      <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-2">
        {GROUPS.map((g) => {
          const items = g.items.filter(visible)
          if (!items.length) return null
          return (
            <div key={g.label}>
              <p className="mb-1.5 px-2.5 text-xs font-medium text-[#6f6860]">{g.label}</p>
              <div className="space-y-0.5">
                {items.map((n) => (
                  <NavLink
                    key={n.to}
                    to={n.to}
                    className={({ isActive }) =>
                      `relative flex items-center gap-3 rounded-[9px] px-2.5 py-2 text-sm transition ${
                        isActive ? 'bg-white/[0.07] font-medium text-white' : 'hover:bg-white/[0.04] hover:text-white'
                      }`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        {isActive && <span className="absolute top-1.5 bottom-1.5 -left-3 w-[3px] rounded-r-full bg-accent shadow-[0_0_12px_2px_rgba(201,168,130,0.55)]" />}
                        <n.icon size={17} strokeWidth={isActive ? 2.2 : 1.8} className={isActive ? 'text-[#d9bf9c]' : ''} />
                        {n.label}
                      </>
                    )}
                  </NavLink>
                ))}
              </div>
            </div>
          )
        })}
      </nav>

      <div className="flex items-center gap-3 border-t border-night-line px-4 py-4">
        <Avatar name={staff.full_name} color={staff.color} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-white">{staff.full_name}</p>
          <p className="text-xs">{ROLES[staff.role]}</p>
        </div>
        <button onClick={signOut} className="rounded-lg p-2 transition hover:bg-white/[0.06] hover:text-white" aria-label="Cerrar sesión" title="Cerrar sesión">
          <LogOut size={16} />
        </button>
      </div>
    </div>
  )

  return (
    <div className="min-h-full md:pl-64">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 md:block">{sidebar}</aside>

      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-night-line bg-night px-3 pt-[max(10px,env(safe-area-inset-top))] pb-2.5 text-white md:hidden">
        <button onClick={() => setOpenFor(location.pathname)} aria-label="Abrir menú" className="rounded-lg p-1.5 hover:bg-white/10"><Menu size={20} /></button>
        <BrandMark height={20} />
        <span className="flex gap-1">
          {canListen && <button onClick={startCall} aria-label="Hablar con Alba" className="rounded-lg p-1.5 text-sand hover:bg-white/10"><AudioLines size={20} /></button>}
          <button onClick={() => setAssistant(true)} aria-label="Alba, asistente" className="rounded-lg p-1.5 text-sand hover:bg-white/10"><Sparkles size={20} /></button>
          <button onClick={() => setPalette(true)} aria-label="Buscar" className="rounded-lg p-1.5 hover:bg-white/10"><Search size={20} /></button>
        </span>
      </header>
      {open && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={() => setOpenFor(null)} />
          <aside className="absolute inset-y-0 left-0 w-[82vw] max-w-72 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] bg-night">
            {sidebar}
            <button onClick={() => setOpenFor(null)} className="absolute top-4 right-3 rounded-lg p-1.5 text-night-text hover:bg-white/10" aria-label="Cerrar menú"><X size={18} /></button>
          </aside>
        </div>
      )}

      {DEMO && (
        <div className="flex items-center justify-between gap-2 border-b border-amber-200 bg-amber-50 px-4 py-1.5 text-xs text-amber-900 md:flex-wrap md:px-8 md:py-2">
          <span><b>Versión de prueba.</b> <span className="hidden sm:inline">Datos inventados, guardados solo en este ordenador. No se envía ningún WhatsApp.</span><span className="sm:hidden">Datos inventados.</span></span>
          <button
            className="font-medium underline-offset-2 hover:underline"
            onClick={() => { if (window.confirm('¿Borrar todo lo que has probado y volver a los datos de ejemplo del principio?')) resetDemoData() }}
          ><span className="hidden sm:inline">Volver a los datos del principio</span><span className="sm:hidden">Reiniciar</span></button>
        </div>
      )}
      <main className="mx-auto max-w-[1440px] px-4 pt-5 pb-[calc(88px+env(safe-area-inset-bottom))] md:px-8 md:py-8">
        {settings.error && <ErrorBox error={settings.error} />}
        {!settings.loaded && !settings.error ? <Spinner /> : <div key={settings.center?.id || 'sin-clinica'}>{children}</div>}
      </main>

      {/* Barra inferior del móvil, como en una app */}
      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden" aria-label="Principal">
        <div className="mx-auto grid max-w-md grid-cols-5 items-end px-1">
          {[
            { to: '/inicio', label: 'Inicio', icon: LayoutDashboard },
            { to: '/agenda', label: 'Agenda', icon: CalendarDays },
          ].map((n) => <TabLink key={n.to} {...n} />)}
          <button onClick={() => (location.pathname === '/agenda' ? window.dispatchEvent(new Event('crm:new-appointment')) : nav('/agenda?nueva=1'))} className="flex flex-col items-center gap-1 pt-1.5 pb-2 text-[11px] font-medium text-accent" aria-label="Nueva cita">
            <span className="-mt-5 grid h-12 w-12 place-items-center rounded-full bg-accent text-white shadow-lg shadow-accent/35 ring-4 ring-white"><Plus size={22} /></span>
            Nueva cita
          </button>
          <TabLink to="/clientas" label="Clientas" icon={Users} />
          <button onClick={() => setOpenFor(location.pathname)} className={`flex flex-col items-center gap-1 pt-2.5 pb-2 text-[11px] font-medium ${open ? 'text-ink' : 'text-muted'}`}>
            <MoreHorizontal size={22} strokeWidth={1.8} />Más
          </button>
        </div>
      </nav>

      {palette && <CommandPalette onClose={() => setPalette(false)} />}
      {assistant && settings.center && <AssistantPanel key={settings.center.id} onClose={() => setAssistant(false)} onStartCall={canListen ? startCall : undefined} />}
      {call && settings.center && <VoiceCall key={settings.center.id} centerId={settings.center.id} onEnd={() => setCall(false)} onOpenChat={() => setAssistant(true)} />}
    </div>
  )
}

function TabLink({ to, label, icon: Icon }) {
  return (
    <NavLink to={to} className={({ isActive }) => `flex flex-col items-center gap-1 pt-2.5 pb-2 text-[11px] font-medium ${isActive ? 'text-accent' : 'text-muted'}`}>
      {({ isActive }) => <><Icon size={22} strokeWidth={isActive ? 2.2 : 1.8} />{label}</>}
    </NavLink>
  )
}
