import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { friendlyError } from '../lib/errors'
import { ErrorBox } from '../components/ui'

export default function SetPasswordPage() {
  const { passwordDone } = useAuth()
  const [password, setPassword] = useState('')
  const [repeat, setRepeat] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(e) {
    e.preventDefault()
    if (password.length < 10) return setError('Usa al menos 10 caracteres.')
    if (password !== repeat) return setError('Las dos contraseñas no coinciden.')
    setBusy(true); setError('')
    const { error } = await supabase.auth.updateUser({ password })
    setBusy(false)
    if (error) return setError(friendlyError(error))
    passwordDone()
  }

  return (
    <div className="flex min-h-full items-center justify-center p-6">
      <form onSubmit={submit} className="card w-full max-w-sm space-y-5 p-8">
        <div>
          <p className="font-display text-2xl font-semibold">Elige tu contraseña</p>
          <p className="text-sm text-muted">Mínimo 10 caracteres. La usarás para entrar al CRM.</p>
        </div>
        <label className="block">
          <span className="label">Contraseña nueva</span>
          <input className="input" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <label className="block">
          <span className="label">Repítela</span>
          <input className="input" type="password" autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} />
        </label>
        <ErrorBox error={error} />
        <button className="btn-primary w-full" disabled={busy}>{busy ? 'Guardando…' : 'Guardar y entrar'}</button>
      </form>
    </div>
  )
}
