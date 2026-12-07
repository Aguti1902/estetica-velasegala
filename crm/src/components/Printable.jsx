import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'

function getRoot() {
  let el = document.getElementById('print-root')
  if (!el) {
    el = document.createElement('div')
    el.id = 'print-root'
    document.body.appendChild(el)
  }
  return el
}

/** Devuelve [imprimir, portal]: pon el portal en la pantalla y llama a imprimir() */
export function usePrint(content) {
  const [printing, setPrinting] = useState(false)
  useEffect(() => {
    if (!printing) return undefined
    const done = () => setPrinting(false)
    window.addEventListener('afterprint', done)
    const t = setTimeout(() => window.print(), 60)
    return () => { clearTimeout(t); window.removeEventListener('afterprint', done) }
  }, [printing])
  const portal = printing ? createPortal(content, getRoot()) : null
  return [() => setPrinting(true), portal]
}
