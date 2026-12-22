/** Texto de WhatsApp con su formato: *negrita*, _cursiva_ y ~tachado~ */
export default function WaText({ text }) {
  const parts = String(text || '').split(/(\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~)/g)
  return parts.map((p, i) => {
    if (/^\*[^*\n]+\*$/.test(p)) return <b key={i}>{p.slice(1, -1)}</b>
    if (/^_[^_\n]+_$/.test(p)) return <i key={i}>{p.slice(1, -1)}</i>
    if (/^~[^~\n]+~$/.test(p)) return <s key={i}>{p.slice(1, -1)}</s>
    return p
  })
}
