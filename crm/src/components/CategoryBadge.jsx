export default function CategoryBadge({ category, small = false }) {
  if (!category) return null
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border font-sans font-semibold ${small ? 'px-2 py-0 text-[11px]' : 'px-2.5 py-0.5 text-xs'}`}
      style={{ borderColor: category.color, color: category.color, background: `${category.color}1a` }}
      title={category.description || category.name}
    >
      <span className="h-2 w-2 rounded-full" style={{ background: category.color }} />
      {category.name}
    </span>
  )
}
