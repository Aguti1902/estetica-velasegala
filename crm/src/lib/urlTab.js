import { useSearchParams } from 'react-router-dom'

/** Pestaña guardada en la dirección (?tab=…): así Alba puede abrir una pestaña concreta */
export function useUrlTab(fallback, allowed) {
  const [params, setParams] = useSearchParams()
  const asked = params.get('tab')
  const tab = asked && (!allowed || allowed.includes(asked)) ? asked : fallback
  const setTab = (t) => {
    const next = new URLSearchParams(params)
    next.set('tab', t)
    setParams(next, { replace: true })
  }
  return [tab, setTab]
}
