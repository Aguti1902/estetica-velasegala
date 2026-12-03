/**
 * Logo de Clíniques Segalà.
 * - variant "white" para fondos oscuros (menú lateral, acceso) y "black" para fondos claros.
 * - symbol: solo el símbolo (guion, círculo y sonrisa), para espacios pequeños.
 */
export default function BrandMark({ variant = 'white', symbol = false, height, className = '' }) {
  const src = symbol
    ? variant === 'white' ? '/simbolo-blanco.png' : '/simbolo.png'
    : variant === 'white' ? '/logo-blanco.png' : '/logo.png'
  const h = height || (symbol ? 16 : 28)
  return <img src={src} alt="Clíniques Segalà · Medicina estètica" style={{ height: h }} className={`block w-auto shrink-0 ${className}`} />
}
