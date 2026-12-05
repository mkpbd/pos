import type { ReactNode, Ref } from 'react'
import { XIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useCloseLabel } from '@/components/ui/close-label'
import { cn } from '@/lib/utils'

/**
 * B23b: the one header every builder side panel uses — h-11, px-3, a semibold title, icon-sm actions
 * and a close button with an aria-label. `id` goes on the heading (for `aria-labelledby`);
 * `headingRef` lets a panel move the focus to its title when it opens.
 */
export function PanelHeader({
  title,
  icon,
  actions,
  onClose,
  id,
  closeLabel,
  headingRef,
  className,
}: {
  title: ReactNode
  icon?: ReactNode
  actions?: ReactNode
  onClose?: () => void
  id?: string
  closeLabel?: string
  headingRef?: Ref<HTMLHeadingElement>
  className?: string
}) {
  const defaultClose = useCloseLabel()
  const close = closeLabel ?? defaultClose
  return (
    <div className={cn('flex h-11 shrink-0 items-center gap-1 border-b px-3', className)} data-slot="panel-header">
      {icon && (
        <span className="mr-1 flex shrink-0 text-muted-foreground [&_svg:not([class*='size-'])]:size-4" aria-hidden>
          {icon}
        </span>
      )}
      <h2 id={id} ref={headingRef} tabIndex={headingRef ? -1 : undefined} className="min-w-0 flex-1 truncate text-sm font-semibold outline-none">
        {title}
      </h2>
      {actions}
      {onClose && (
        <Button type="button" variant="ghost" size="icon-sm" aria-label={close} title={close} onClick={onClose}>
          <XIcon />
        </Button>
      )}
    </div>
  )
}

/** B23b: the classes of a section title (for a `<legend>` or a `<Label>` that must keep its own element). */
export const SECTION_TITLE_CLASS = 'text-xs font-semibold tracking-wide text-muted-foreground uppercase'

/** B23b: the small uppercase section title used inside builder panels (`as="label"` with `htmlFor` for a field's title). */
export function SectionTitle({ children, as: Tag = 'h3', id, htmlFor, className }: { children: ReactNode; as?: 'h3' | 'h4' | 'p' | 'span' | 'label'; id?: string; htmlFor?: string; className?: string }) {
  return (
    <Tag id={id} htmlFor={Tag === 'label' ? htmlFor : undefined} className={cn(SECTION_TITLE_CLASS, className)}>
      {children}
    </Tag>
  )
}
