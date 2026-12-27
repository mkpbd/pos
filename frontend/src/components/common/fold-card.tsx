import { createContext, use, useId, type ComponentProps, type ReactNode } from 'react'
import { ChevronDownIcon } from 'lucide-react'
import { Card, CardDescription, CardTitle } from '@/components/ui/card'
import { useFolds } from '@/lib/folds'
import { cn } from '@/lib/utils'
import { PageItem } from './page-part'

const FoldContext = createContext('')

/**
 * A card that is only its title on phones until it is tapped; wider screens always show all of it.
 * Use it with FoldHead (or FoldTitle) in place of Card and CardTitle. The content stays mounted (hidden by CSS), so a
 * form keeps its fields. `id`: where the page's menu jumps to, and what is remembered as open.
 */
export function FoldCard({ id, className, ...props }: ComponentProps<typeof Card> & { id: string }) {
  const open = useFolds((s) => s.open[id] ?? false)
  return (
    <FoldContext value={id}>
      <Card
        id={id}
        data-fold={open ? 'open' : 'closed'}
        className={cn(
          'scroll-mt-32 max-sm:[&>[data-slot=card-header]>div:first-child]:w-full',
          !open && 'max-sm:[&_[data-slot=card-description]]:hidden max-sm:[&>[data-slot=card-content]]:hidden max-sm:[&>[data-slot=card-header]>:not(:first-child)]:hidden',
          className,
        )}
        {...props}
      />
    </FoldContext>
  )
}

/**
 * U6: the title of a FoldCard and the text below it, as items of the page's part. The title's id is
 * `title`, not the `heading` of other cards: a theme has a colour of that name.
 */
export function FoldHead({ id, title, description = '' }: { id?: string; title: string; description?: string }) {
  return (
    <>
      <PageItem id="title">{(words) => <FoldTitle id={id}>{words(title)}</FoldTitle>}</PageItem>
      <PageItem id="intro">{(words) => words(description) && <CardDescription>{words(description)}</CardDescription>}</PageItem>
    </>
  )
}

/** The title of a FoldCard; on phones the whole line opens and closes the card. */
export function FoldTitle({ id, className, children }: { id?: string; className?: string; children: ReactNode }) {
  const fold = use(FoldContext)
  const open = useFolds((s) => s.open[fold] ?? false)
  const setOpen = useFolds((s) => s.setOpen)
  const textId = useId()
  const toggle = () => setOpen(fold, !open)
  return (
    <CardTitle id={id} className="relative max-sm:-my-3 max-sm:py-3 max-sm:pr-8">
      <span id={textId} className={className}>{children}</span>
      {/* Not a <button>: a theme that may only be read sits in a disabled fieldset, which would disable it too. */}
      <span
        role="button"
        tabIndex={0}
        aria-labelledby={textId}
        aria-expanded={open}
        onClick={toggle}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' && event.key !== ' ') return
          event.preventDefault()
          toggle()
        }}
        className="absolute inset-0 flex cursor-pointer items-center justify-end rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring/50 sm:hidden"
      >
        <ChevronDownIcon className={cn('size-5 text-muted-foreground transition-transform motion-reduce:transition-none', open && 'rotate-180')} aria-hidden />
      </span>
    </CardTitle>
  )
}
