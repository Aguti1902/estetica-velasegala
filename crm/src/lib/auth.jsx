import { createContext, useContext, useEffect, useState } from 'react'
import { supabase } from './supabase'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [session, setSession] = useState(undefined) // undefined = cargando
  const [staff, setStaff] = useState(null)
  // Al llegar desde un enlace de invitación o de recuperar contraseña, pedimos una contraseña nueva
  const [needsPassword, setNeedsPassword] = useState(() =>
    new URLSearchParams(window.location.search).has('nueva-clave'),
  )

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      if (event === 'PASSWORD_RECOVERY') setNeedsPassword(true)
      setSession(s)
    })
    return () => sub.subscription.unsubscribe()
  }, [])

  const passwordDone = () => {
    setNeedsPassword(false)
    window.history.replaceState({}, '', window.location.pathname)
  }

  const userId = session?.user?.id
  const [loadedFor, setLoadedFor] = useState(null)
  useEffect(() => {
    if (!userId) return
    let cancelled = false
    supabase.from('staff').select('*').eq('id', userId).maybeSingle().then(({ data }) => {
      if (!cancelled) { setStaff(data); setLoadedFor(userId) }
    })
    return () => { cancelled = true }
  }, [userId])
  const staffLoading = Boolean(userId) && loadedFor !== userId

  const value = {
    session,
    staff: userId ? staff : null,
    loading: session === undefined || staffLoading,
    isAdmin: staff?.role === 'admin',
    canSeeHealth: staff?.role === 'admin' || staff?.role === 'profesional',
    needsPassword,
    passwordDone,
    signOut: () => supabase.auth.signOut(),
  }
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export const useAuth = () => useContext(AuthContext)
