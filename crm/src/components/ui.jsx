import { useEffect } from 'react'
import { AlertCircle, Inbox, Loader2, X } from 'lucide-react'
import { STATUSES } from '../lib/format'

export function Modal({ title, subtitle, onClose, children, footer, wide = false }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose?.()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-[#0f0e0d]/45 backdrop-blur-[3px] sm:items-start sm:p-4 sm:pt-[6vh]" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === 'string' ? title : undefined}
        className={`flex max-h-[94dvh] w-full flex-col overflow-hidden rounded-t-[20px] border border-line bg-white shadow-2xl shadow-black/15 sm:max-h-none sm:rounded-2xl ${wide === 'xl' ? 'max-w-6xl' : wide ? 'max-w-3xl' : 'max-w-xl'}`}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-line sm:hidden" />
        <div className="flex shrink-0 items-start justify-between gap-4 px-5 pt-3 pb-4 sm:px-6 sm:pt-5">
          <div>
            <h2 className="text-lg font-semibold">{title}</h2>
            {subtitle && <p className="mt-0.5 text-sm text-muted">{subtitle}</p>}
          </div>
          <button onClick={onClose} className="-mr-2 rounded-lg p-2 text-muted transition hover:bg-subtle hover:text-ink" aria-label="Cerrar"><X size={18} /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5 sm:overflow-visible sm:px-6">{children}</div>
        {footer && <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-line bg-subtle/60 px-5 py-3.5 pb-[max(14px,env(safe-area-inset-bottom))] sm:px-6 sm:pb-3.5">{footer}</div>}
      </div>
    </div>
  )
}

export function Field({ label, children, hint, className = '' }) {
  return (
    <label className={`block ${className}`}>
      <span className="label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  )
}

const STATUS_DOT = {
  pending: 'bg-amber-500', confirmed: 'bg-emerald-500', completed: 'bg-sky-500', no_show: 'bg-orange-500', cancelled: 'bg-red-500',
}
export function StatusBadge({ status }) {
  const s = STATUSES[status] || STATUSES.pending
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${s.cls}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${STATUS_DOT[status] || STATUS_DOT.pending}`} />
      {s.label}
    </span>
  )
}

export function Spinner({ label = 'Cargando…' }) {
  return (
    <div className="flex items-center gap-2.5 p-8 text-sm text-muted">
      <Loader2 size={16} className="animate-spin" />
      {label}
    </div>
  )
}

export function ErrorBox({ error }) {
  if (!error) return null
  return (
    <div className="flex items-start gap-2.5 rounded-[10px] border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800">
      <AlertCircle size={16} className="mt-0.5 shrink-0" />
      <span>{error}</span>
    </div>
  )
}

export function Notice({ tone = 'info', icon: Icon, children, onClose }) {
  const tones = {
    info: 'border-accent/20 bg-accent-soft text-[#5e4529]',
    warn: 'border-amber-200 bg-amber-50 text-amber-900',
    ok: 'border-emerald-200 bg-emerald-50 text-emerald-900',
  }
  return (
    <div className={`flex items-start gap-2.5 rounded-[10px] border px-3.5 py-2.5 text-sm ${tones[tone]}`}>
      {Icon && <Icon size={16} className="mt-0.5 shrink-0" />}
      <div className="flex-1">{children}</div>
      {onClose && <button onClick={onClose} aria-label="Cerrar aviso" className="opacity-60 hover:opacity-100"><X size={15} /></button>}
    </div>
  )
}

export function Empty({ title, children, icon: Icon = Inbox, action }) {
  return (
    <div className="flex flex-col items-center rounded-[14px] border border-dashed border-[#ddd5cb] bg-white/60 px-6 py-12 text-center">
      <span className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-subtle text-muted"><Icon size={20} /></span>
      <p className="font-medium">{title}</p>
      {children && <div className="mt-1 max-w-sm text-sm text-muted">{children}</div>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

export function PageHeader({ title, subtitle, actions, icon: Icon }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3 sm:mb-7 sm:gap-4">
      <div className="flex items-center gap-3.5">
        {Icon && <span className="hidden h-11 w-11 items-center justify-center rounded-xl border border-line bg-white text-accent sm:flex"><Icon size={20} /></span>}
        <div>
          <h1 className="text-[24px] leading-tight font-semibold sm:text-[26px]">{title}</h1>
          {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}

/** Pestañas tipo control segmentado */
export function Tabs({ tabs, value, onChange, className = '' }) {
  return (
    <div className={`mb-6 inline-flex max-w-full gap-1 overflow-x-auto rounded-[11px] border border-line bg-white p-1 ${className}`} role="tablist">
      {tabs.map(([k, label, Icon]) => (
        <button
          key={k}
          role="tab"
          aria-selected={value === k}
          onClick={() => onChange(k)}
          className={`flex items-center gap-2 rounded-[8px] px-3 py-1.5 text-sm whitespace-nowrap transition ${value === k ? 'bg-night font-medium text-white shadow-sm' : 'text-muted hover:bg-subtle hover:text-ink'}`}
        >
          {Icon && <Icon size={15} />}
          {label}
        </button>
      ))}
    </div>
  )
}

const KPI_TONES = {
  accent: 'bg-accent-soft text-accent', rose: 'bg-[#f6ede2] text-[#a77a45]', green: 'bg-emerald-50 text-emerald-600',
  amber: 'bg-amber-50 text-amber-600', sky: 'bg-sky-50 text-sky-600', slate: 'bg-subtle text-muted',
}

/** Indicador con icono (si se pasa `link`, toda la tarjeta es un enlace) */
export function Kpi({ label, value, hint, icon: Icon, tone = 'accent', link: LinkEl, warn = false }) {
  const body = (
    <>
      <div className="flex items-start justify-between gap-3">
        <p className="text-[13px] text-muted">{label}</p>
        {Icon && <span className={`flex h-8 w-8 items-center justify-center rounded-lg ${KPI_TONES[tone]}`}><Icon size={16} /></span>}
      </div>
      <p className={`tabular mt-2 text-[26px] leading-none font-semibold tracking-tight ${warn ? 'text-red-600' : ''}`}>{value}</p>
      {hint && <p className="mt-2 text-xs text-muted">{hint}</p>}
    </>
  )
  return LinkEl ? <LinkEl className="card block p-4 transition hover:border-[#d6cec4]">{body}</LinkEl> : <div className="card p-4">{body}</div>
}

export function Avatar({ name = '', color = '#8b6a48', size = 36 }) {
  const ini = name.trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('')
  return (
    <span
      className="flex shrink-0 items-center justify-center rounded-full font-semibold text-white"
      style={{ background: color, width: size, height: size, fontSize: size * 0.36 }}
      aria-hidden="true"
    >
      {ini}
    </span>
  )
}

export function SectionTitle({ icon: Icon, children, action }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <h2 className="flex items-center gap-2 text-[15px] font-semibold">{Icon && <Icon size={16} className="text-muted" />}{children}</h2>
      {action}
    </div>
  )
}
