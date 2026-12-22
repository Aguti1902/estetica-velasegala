import { Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider, useAuth } from './lib/auth'
import { SettingsProvider } from './lib/settings'
import { supabaseConfigured } from './lib/supabase'
import Layout from './components/Layout'
import { Spinner } from './components/ui'
import LoginPage from './pages/LoginPage'
import SetPasswordPage from './pages/SetPasswordPage'
import AgendaPage from './pages/AgendaPage'
import ClientsPage from './pages/ClientsPage'
import ClientDetailPage from './pages/ClientDetailPage'
import SettingsPage from './pages/SettingsPage'
import ActivityPage from './pages/ActivityPage'
import InicioPage from './pages/InicioPage'
import CajaPage from './pages/CajaPage'
import GiftCardsPage from './pages/GiftCardsPage'
import ComisionesPage from './pages/ComisionesPage'
import InventarioPage from './pages/InventarioPage'
import MensajesPage from './pages/MensajesPage'
import InformesPage from './pages/InformesPage'
import FacturasPage from './pages/FacturasPage'

export default function App() {
  if (!supabaseConfigured) {
    return (
      <div className="mx-auto max-w-lg p-10">
        <h1 className="font-display text-2xl font-semibold">Falta conectar la base de datos</h1>
        <p className="mt-2 text-sm text-muted">
          Añade VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY en las variables de entorno y vuelve a publicar.
        </p>
      </div>
    )
  }
  return (
    <AuthProvider>
      <Gate />
    </AuthProvider>
  )
}

function Gate() {
  const { session, staff, loading, signOut, needsPassword } = useAuth()
  if (loading) return <Spinner />
  if (!session) return <LoginPage />
  if (needsPassword) return <SetPasswordPage />
  if (!staff || !staff.active) {
    return (
      <div className="mx-auto max-w-lg p-10">
        <h1 className="font-display text-2xl font-semibold">Tu usuario no tiene acceso</h1>
        <p className="mt-2 text-sm text-muted">
          Has entrado como {session.user.email}, pero no estás dado de alta en el equipo o tu acceso está desactivado.
          Pide a administración que te dé de alta.
        </p>
        <button className="btn-ghost mt-6" onClick={signOut}>Salir</button>
      </div>
    )
  }
  return (
    <SettingsProvider>
      <Layout>
        <Routes>
          <Route path="/" element={<Navigate to="/inicio" replace />} />
          <Route path="/inicio" element={<InicioPage />} />
          <Route path="/agenda" element={<AgendaPage />} />
          <Route path="/caja" element={<CajaPage />} />
          <Route path="/tarjetas-regalo" element={<GiftCardsPage />} />
          <Route path="/mensajes" element={<MensajesPage />} />
          <Route path="/comisiones" element={<ComisionesPage />} />
          <Route path="/inventario" element={<InventarioPage />} />
          <Route path="/informes" element={<InformesPage />} />
          <Route path="/facturas" element={<FacturasPage />} />
          <Route path="/clientas" element={<ClientsPage />} />
          <Route path="/clientas/:id" element={<ClientDetailPage />} />
          <Route path="/ajustes" element={<SettingsPage />} />
          <Route path="/actividad" element={<ActivityPage />} />
          <Route path="*" element={<Navigate to="/inicio" replace />} />
        </Routes>
      </Layout>
    </SettingsProvider>
  )
}
