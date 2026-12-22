import { Eraser } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

/** Recuadro para firmar con el dedo, el lápiz o el ratón. onChange recibe la firma en PNG (o null si está vacía). */
export default function SignaturePad({ onChange, height = 180 }) {
  const canvas = useRef(null)
  const drawing = useRef(false)
  const last = useRef(null)
  const ink = useRef(0)
  const [empty, setEmpty] = useState(true)

  useEffect(() => {
    const c = canvas.current
    let width = 0
    const fit = () => {
      const ratio = Math.max(window.devicePixelRatio || 1, 1)
      const w = c.offsetWidth
      // En el móvil la barra del navegador cambia el alto al hacer scroll: si el ancho no cambia, la firma se queda
      if (w === width) return
      width = w
      c.width = w * ratio
      c.height = height * ratio
      const ctx = c.getContext('2d')
      ctx.scale(ratio, ratio)
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.strokeStyle = '#1b1a18'
      ctx.lineWidth = 2.4
      ink.current = 0
      setEmpty(true)
      onChange?.(null)
    }
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [height])

  const point = (e) => {
    const r = canvas.current.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  function down(e) {
    e.preventDefault()
    canvas.current.setPointerCapture?.(e.pointerId)
    drawing.current = true
    last.current = point(e)
  }
  function move(e) {
    if (!drawing.current) return
    e.preventDefault()
    const p = point(e)
    const ctx = canvas.current.getContext('2d')
    ctx.beginPath()
    ctx.moveTo(last.current.x, last.current.y)
    ctx.lineTo(p.x, p.y)
    ctx.stroke()
    ink.current += Math.hypot(p.x - last.current.x, p.y - last.current.y)
    last.current = p
  }
  function up() {
    if (!drawing.current) return
    drawing.current = false
    // Una firma de verdad tiene algo de trazo: un toque suelto no cuenta
    const enough = ink.current > 60
    setEmpty(!enough)
    onChange?.(enough ? canvas.current.toDataURL('image/png') : null)
  }
  function clear() {
    const c = canvas.current
    c.getContext('2d').clearRect(0, 0, c.width, c.height)
    ink.current = 0
    setEmpty(true)
    onChange?.(null)
  }

  return (
    <div>
      <div className="relative rounded-xl border-2 border-dashed border-line bg-white">
        <canvas ref={canvas} style={{ height, touchAction: 'none' }} className="block w-full cursor-crosshair rounded-xl"
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={up} onPointerCancel={up} aria-label="Recuadro para firmar" />
        {empty && <span className="pointer-events-none absolute inset-0 grid place-items-center text-sm text-muted">Firma aquí con el dedo</span>}
        <span className="pointer-events-none absolute right-6 bottom-10 left-6 border-b border-line" />
      </div>
      <button type="button" className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-muted hover:text-ink" onClick={clear}><Eraser size={13} />Borrar y volver a firmar</button>
    </div>
  )
}
