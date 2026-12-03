import { useId } from 'react'

/** Marca: dos pétalos que se cruzan, de rosa a iris */
export default function BrandMark({ small = false }) {
  const s = small ? 22 : 34
  const id = `vs-g-${useId().replace(/:/g, '')}`
  return (
    <svg width={s} height={s} viewBox="0 0 34 34" aria-hidden="true" className="shrink-0">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ec6a9c" />
          <stop offset="1" stopColor="#6a52f5" />
        </linearGradient>
      </defs>
      <rect width="34" height="34" rx="10" fill="#1d2030" />
      <path d="M9 9c6 0 9 5 8 16C11 24 8 17 9 9Z" fill={`url(#${id})`} opacity="0.95" />
      <path d="M25 9c-6 0-9 5-8 16 6-1 9-8 8-16Z" fill={`url(#${id})`} opacity="0.6" />
    </svg>
  )
}
