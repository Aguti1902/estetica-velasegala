import { useEffect, useState } from 'react'
import { DEMO_PASSWORD, DEMO_USERS } from './users'
import { demoWarmUp } from '../lib/supabase'

const ROLE = { admin: 'Administración', recepcion: 'Recepción', profesional: 'Profesional' }

/** En la versión de prueba: elegir con quién entrar, sin escribir nada */
export default function DemoLogin({ onPick, busy }) {
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState('')
  useEffect(() => {
    demoWarmUp().then(() => setReady(true)).catch((e) => setFailed(e.message || 'No se ha podido preparar la base de datos'))
  }, [])

  return (
    <div className="rounded-[12px] border border-line bg-white p-4">
      <p className="text-sm font-semibold">Versión de prueba</p>
      <p className="mt-0.5 text-xs text-muted">
        {failed ? `Error: ${failed}` : ready ? 'Entra como cualquier persona del equipo para ver qué ve cada una. Los datos son inventados.' : 'Preparando las dos clínicas con datos de ejemplo… (solo la primera vez, unos segundos)'}
      </p>
      <div className="mt-3 grid gap-1.5">
        {DEMO_USERS.map((u) => (
          <button
            key={u.email}
            type="button"
            disabled={!ready || busy}
            onClick={() => onPick(u.email, DEMO_PASSWORD)}
            className="flex items-center justify-between gap-3 rounded-[9px] border border-line px-3 py-2 text-left text-sm transition hover:border-accent hover:bg-accent-soft disabled:opacity-50"
          >
            <span><span className="font-medium">{u.name}</span> <span className="text-muted">· {u.manager ? 'Gerencia' : ROLE[u.role]}</span></span>
            <span className="text-right text-xs text-muted">{u.what}</span>
          </button>
        ))}
      </div>
      <p className="mt-3 text-xs text-muted">También puedes escribir el email; la contraseña de todas es <b>{DEMO_PASSWORD}</b>.</p>
    </div>
  )
}
