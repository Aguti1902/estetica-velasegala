// En el móvil, las tablas con la clase «rtable» se ven como tarjetas: a cada celda
// se le pone el título de su columna (data-label) para poder leerla sin la cabecera.
function label(table) {
  const heads = [...table.querySelectorAll('thead th')].map((th) => th.textContent.trim())
  if (!heads.length) return
  for (const row of table.querySelectorAll('tbody tr')) {
    ;[...row.children].forEach((td, i) => {
      const h = heads[i] || ''
      if (td.getAttribute('data-label') !== h) {
        if (h) td.setAttribute('data-label', h)
        else td.removeAttribute('data-label')
      }
    })
  }
}

export function startResponsiveTables() {
  if (typeof window === 'undefined' || !window.MutationObserver) return
  let queued = false
  const run = () => { queued = false; document.querySelectorAll('table.rtable').forEach(label) }
  new MutationObserver(() => { if (!queued) { queued = true; requestAnimationFrame(run) } })
    .observe(document.body, { childList: true, subtree: true })
}
