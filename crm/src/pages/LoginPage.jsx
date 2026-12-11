import { ArrowRight, CalendarDays, KeyRound, Mail, MessageCircle, ShieldCheck } from 'lucide-react'
import BrandMark from '../components/BrandMark'
import { brandForHost } from '../lib/brands'
import { useState } from 'react'
import { DEMO, supabase } from '../lib/supabase'
import DemoLogin from '../demo/DemoLogin'
import { friendlyError } from '../lib/errors'
import { ErrorBox } from '../components/ui'

export default function LoginPage() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [mode, setMode] = useState('login') // login | reset
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')

  async function signIn(mail, pass) {
    setBusy(true); setError(''); setInfo('')
    const { error } = await supabase.auth.signInWithPassword({ email: mail.trim(), password: pass })
    if (error) setError(friendlyError(error))
    setBusy(false)
  }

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
    <div className="grid min-h-full lg:grid-cols-[1.1fr_1fr]">
      <aside className="relative hidden overflow-hidden bg-night p-12 text-white lg:flex lg:flex-col">
        <div className="pointer-events-none absolute -top-32 -left-24 h-96 w-96 rounded-full bg-accent/45 blur-[110px]" />
        <div className="pointer-events-none absolute right-0 bottom-0 h-80 w-80 rounded-full bg-sand/35 blur-[110px]" />
        <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(rgba(255,255,255,0.035)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,0.035)_1px,transparent_1px)] bg-[size:44px_44px]" />
        <div className="relative"><BrandMark height={34} /></div>
        <div className="relative mt-auto max-w-md">
          <BrandMark symbol height={40} className="mb-8 opacity-90" />
          <h1 className="text-[40px] leading-[1.05] font-semibold">Toda la clínica, en un solo sitio.</h1>
          <p className="mt-4 text-[15px] leading-relaxed text-[#d4ccc2]">Agenda por cabina, fichas con fotos, bonos, caja y WhatsApp para el equipo de {brandForHost().name} en {brandForHost().place}.</p>
          <div className="mt-8 flex flex-wrap gap-2 text-sm text-[#d4ccc2]">
            {[[CalendarDays, 'Agenda sin solapes'], [MessageCircle, 'Recordatorios'], [ShieldCheck, 'Datos protegidos']].map(([Icon, t]) => (
              <span key={t} className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1.5"><Icon size={14} />{t}</span>
            ))}
          </div>
        </div>
      </aside>

      <div className="flex items-center justify-center p-6">
        <form onSubmit={submit} className={`w-full ${DEMO ? 'max-w-md py-6' : 'max-w-sm'} space-y-5`}>
          <div className="lg:hidden"><BrandMark variant="black" height={30} /></div>
          <div>
            <h2 className="text-[26px] font-semibold">{mode === 'login' ? 'Entra en el CRM' : 'Recupera tu contraseña'}</h2>
            <p className="mt-1 text-sm text-muted">{mode === 'login' ? 'Usa el email con el que te dieron de alta.' : 'Te enviaremos un enlace para poner una nueva.'}</p>
          </div>
          <label className="block">
            <span className="label">Email</span>
            <div className="relative"><Mail size={16} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" /><input className="input h-11 pl-9" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></div>
          </label>
          {mode === 'login' && (
            <label className="block">
              <span className="label">Contraseña</span>
              <div className="relative"><KeyRound size={16} className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted" /><input className="input h-11 pl-9" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></div>
            </label>
          )}
          <ErrorBox error={error} />
          {info && <p className="rounded-[10px] border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-800">{info}</p>}
          <button className="btn-primary h-11 w-full" disabled={busy}>
            {busy ? 'Un momento…' : mode === 'login' ? <>Entrar<ArrowRight size={16} /></> : 'Enviar enlace'}
          </button>
          <button type="button" className="w-full text-sm font-medium text-accent hover:underline" onClick={() => { setMode(mode === 'login' ? 'reset' : 'login'); setError(''); setInfo('') }}>
            {mode === 'login' ? '¿Has olvidado la contraseña?' : 'Volver a entrar'}
          </button>
          {DEMO && mode === 'login' && <DemoLogin busy={busy} onPick={signIn} />}
        </form>
      </div>
    </div>
  )
}
