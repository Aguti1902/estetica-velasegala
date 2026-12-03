import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { friendlyError } from '../lib/errors'
import { ErrorBox } from '../components/ui'

export default function LoginPage() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [mode, setMode] = useState('login') // login | reset
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')

  async function submit(e) {
    e.preventDefault()
    setBusy(true); setError(''); setInfo('')
    if (mode === 'login') {
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password })
      if (error) setError(friendlyError(error))
    } else {
      const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${window.location.origin}/?nueva-clave=1` })
      if (error) setError(friendlyError(error))
      else setInfo('Si el email está dado de alta, te llegará un enlace para poner una contraseña nueva.')
    }
    setBusy(false)
  }

  return (
    <div className="flex min-h-full items-center justify-center p-6">
      <form onSubmit={submit} className="card w-full max-w-sm space-y-5 p-8">
        <div>
          <p className="font-display text-2xl font-semibold">Vela-Segalà</p>
          <p className="text-sm text-muted">{mode === 'login' ? 'Entra con tu usuario del equipo' : 'Recuperar contraseña'}</p>
        </div>
        <label className="block">
          <span className="label">Email</span>
          <input className="input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        {mode === 'login' && (
          <label className="block">
            <span className="label">Contraseña</span>
            <input className="input" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>
        )}
        <ErrorBox error={error} />
        {info && <p className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{info}</p>}
        <button className="btn-primary w-full" disabled={busy}>
          {busy ? 'Un momento…' : mode === 'login' ? 'Entrar' : 'Enviar enlace'}
        </button>
        <button type="button" className="w-full text-xs font-semibold text-gold-dark hover:underline" onClick={() => { setMode(mode === 'login' ? 'reset' : 'login'); setError(''); setInfo('') }}>
          {mode === 'login' ? '¿Has olvidado la contraseña?' : 'Volver a entrar'}
        </button>
      </form>
    </div>
  )
}
