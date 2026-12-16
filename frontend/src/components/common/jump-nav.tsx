import { Button } from '@/components/ui/button'

const jumpTo = (id: string) =>
  document.getElementById(id)?.scrollIntoView?.({ block: 'start', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })

/** The menu of a long page: each button scrolls to the part with that id (give the parts a `scroll-mt-*`). */
export function JumpNav({ label, sections }: { label: string; sections: { id: string; label: string }[] }) {
  return (
    <nav aria-label={label} className="-mx-1 flex gap-1 overflow-x-auto px-1">
      {sections.map((s) => (
        <Button key={s.id} type="button" variant="ghost" size="sm" className="shrink-0" onClick={() => jumpTo(s.id)}>{s.label}</Button>
      ))}
    </nav>
  )
}
