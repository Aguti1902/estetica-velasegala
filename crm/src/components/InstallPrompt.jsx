import { Download, Share, SquarePlus, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { brandForHost } from '../lib/brands'

const KEY = 'crm.install.dismissed'
const DAYS = 14

const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true
const isMobile = () => window.matchMedia?.('(max-width: 900px)').matches && ('ontouchstart' in window || navigator.maxTouchPoints > 0)
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const dismissedRecently = () => {
  try { return Date.now() - Number(localStorage.getItem(KEY) || 0) < DAYS * 86400e3 } catch { return false }
}

/** Aviso para instalar el CRM como app en el móvil (Android: botón; iPhone: cómo hacerlo) */
export default function InstallPrompt() {
  const [event, setEvent] = useState(null)
  const [show, setShow] = useState(false)
  const [ios] = useState(() => typeof window !== 'undefined' && isIOS())
  const [steps, setSteps] = useState(false)

  useEffect(() => {
    if (isStandalone() || !isMobile() || dismissedRecently()) return
    const onPrompt = (e) => { e.preventDefault(); setEvent(e); setShow(true) }
    window.addEventListener('beforeinstallprompt', onPrompt)
    const onInstalled = () => setShow(false)
    window.addEventListener('appinstalled', onInstalled)
    let t
    if (isIOS()) t = setTimeout(() => setShow(true), 1500)
    return () => { clearTimeout(t); window.removeEventListener('beforeinstallprompt', onPrompt); window.removeEventListener('appinstalled', onInstalled) }
  }, [])

  if (!show) return null
  const brand = brandForHost()
  const close = () => { try { localStorage.setItem(KEY, String(Date.now())) } catch { /* nada */ } setShow(false) }
  async function install() {
    if (ios) { setSteps(true); return }
    if (!event) return
    event.prompt()
    const { outcome } = await event.userChoice.catch(() => ({}))
    if (outcome === 'accepted') setShow(false)
    setEvent(null)
  }

  return (
    <div className="fixed inset-x-0 bottom-0 z-[60] px-3 pb-[max(12px,env(safe-area-inset-bottom))]" role="dialog" aria-label="Instalar la app">
      <div className="mx-auto max-w-md rounded-[18px] bg-night p-4 text-white shadow-2xl shadow-black/40 ring-1 ring-white/10">
        {!steps ? (
          <div className="flex items-center gap-3">
            <img src={brand.favicon.replace('favicon.png', 'apple-touch-icon.png')} alt="" className="h-12 w-12 shrink-0 rounded-[12px] ring-1 ring-white/15" />
            <div className="min-w-0 flex-1">
              <p className="text-[15px] font-semibold leading-tight">Instala el CRM en tu móvil</p>
              <p className="mt-0.5 text-[13px] leading-snug text-night-text">Se abre como una app, a pantalla completa, desde tu pantalla de inicio.</p>
            </div>
            <button onClick={close} className="self-start rounded-lg p-1 text-night-text hover:bg-white/10" aria-label="Ahora no"><X size={18} /></button>
          </div>
        ) : (
          <div>
            <div className="flex items-start justify-between gap-3">
              <p className="text-[15px] font-semibold">Añádelo a tu pantalla de inicio</p>
              <button onClick={close} className="rounded-lg p-1 text-night-text hover:bg-white/10" aria-label="Cerrar"><X size={18} /></button>
            </div>
            <ol className="mt-3 space-y-2.5 text-[14px]">
              <li className="flex items-center gap-3"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-[9px] bg-white/10"><Share size={16} /></span><span>Pulsa <b>Compartir</b> en la barra de Safari</span></li>
              <li className="flex items-center gap-3"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-[9px] bg-white/10"><SquarePlus size={16} /></span><span>Elige <b>Añadir a pantalla de inicio</b></span></li>
              <li className="flex items-center gap-3"><span className="grid h-8 w-8 shrink-0 place-items-center rounded-[9px] bg-white/10 text-[13px] font-semibold">OK</span><span>Pulsa <b>Añadir</b>. Ya lo tienes como app</span></li>
            </ol>
          </div>
        )}
        {!steps && (
          <div className="mt-3 flex gap-2">
            <button onClick={close} className="h-10 flex-1 rounded-[11px] border border-white/15 text-sm font-medium text-night-text">Ahora no</button>
            <button onClick={install} className="flex h-10 flex-[1.4] items-center justify-center gap-2 rounded-[11px] bg-sand text-sm font-semibold text-[#1b1a18]"><Download size={16} />{ios ? 'Cómo instalarla' : 'Instalar'}</button>
          </div>
        )}
      </div>
    </div>
  )
}
