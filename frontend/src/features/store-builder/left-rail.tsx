import { useRef, type KeyboardEvent, type ReactNode } from 'react'
import { ChevronRightIcon, PanelRightOpenIcon, type LucideIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useT } from '@/i18n/use-i18n'
import { cn } from '@/lib/utils'

/*
 * B23b: the 44 px icon rail left of the editor's panel (Add, Layers, Templates, Global, B24a Colours & fonts |
 * Check, Comments, Insights, A/B). One toolbar with arrow-key moves; the item whose panel shows is pressed.
 * Pressing it again hides the panel (the canvas gets the room); pressing it once more shows it again.
 * Colours & fonts has no panel: it opens the Site styles drawer.
 */

export type RailItem = 'add' | 'layers' | 'templates' | 'global' | 'check' | 'comments' | 'insights' | 'ab' | 'styles'

export type RailEntry = {
  id: RailItem
  label: string
  icon: LucideIcon
  /** A count badge (a `Badge` with its sr-only words). */
  badge?: ReactNode
  testId?: string
  /** B24a: the guided tour step that points at it. */
  tour?: string
  /** B24a: opens a dialog instead of a panel (not a toggle). */
  dialog?: boolean
}

export function LeftRail({ groups, active, open, onPick }: { groups: RailEntry[][]; active: RailItem; open: boolean; onPick: (item: RailItem) => void }) {
  const t = useT()
  const ref = useRef<HTMLDivElement>(null)
  // One tab stop: the active item (the first one when the active panel has no button).
  const all = groups.flat()
  const focusable = all.some((entry) => entry.id === active) ? active : all[0]?.id
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const keys = ['ArrowDown', 'ArrowUp', 'Home', 'End']
    if (!keys.includes(event.key)) return
    const buttons = Array.from(ref.current?.querySelectorAll<HTMLButtonElement>('button[data-rail]') ?? [])
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
    if (buttons.length === 0) return
    event.preventDefault()
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (at + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length
    buttons[next]?.focus()
  }
  return (
    <div
      ref={ref}
      role="toolbar"
      aria-orientation="vertical"
      aria-label={t('builderEditor.rail.label')}
      onKeyDown={onKeyDown}
      className="flex w-11 shrink-0 flex-col items-center gap-1 border-r bg-background py-2"
      data-testid="left-rail"
    >
      {groups
        .filter((group) => group.length > 0)
        .map((group, index) => (
          <div key={group[0]!.id} className={cn('flex flex-col items-center gap-1', index > 0 && 'mt-1 border-t pt-2')}>
            {group.map(({ id, label, icon: Icon, badge, testId, tour, dialog }) => {
              const pressed = active === id && open
              return (
                <Tooltip key={id}>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant={pressed ? 'secondary' : 'ghost'}
                      size="icon"
                      data-rail={id}
                      tabIndex={id === focusable ? 0 : -1}
                      aria-pressed={dialog ? undefined : pressed}
                      aria-haspopup={dialog ? 'dialog' : undefined}
                      aria-current={active === id ? 'true' : undefined}
                      onClick={() => onPick(id)}
                      data-testid={testId}
                      data-tour={tour}
                      className="relative"
                    >
                      <Icon aria-hidden />
                      <span className="sr-only">{label}</span>
                      {badge}
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="right">{pressed ? t('builderEditor.rail.hide', { label }) : label}</TooltipContent>
                </Tooltip>
              )
            })}
          </div>
        ))}
    </div>
  )
}

/** Placement of a `Badge` count on a rail button (its number aria-hidden, its words sr-only). */
export const RAIL_BADGE = 'pointer-events-none absolute -top-1 -right-1 h-4 min-w-4 px-1 text-[11px] leading-none'

/* ---------------------------------------------------------------- B24c roomier shell ----------- */

/**
 * B24c: the right-hand settings panel. A round button on its edge folds it to a 40 px strip (the
 * canvas gets the room and its zoom follows); while folded, selecting something shows the panel as
 * an overlay over the canvas's right edge (the canvas keeps its size) until the selection is cleared;
 * the strip's button unfolds it. `hidden`: the focus key hid it.
 */
export function InspectorDock({ folded, overlay, hidden, onFold, children }: { folded: boolean; overlay: boolean; hidden: boolean; onFold: (folded: boolean) => void; children: ReactNode }) {
  const t = useT()
  return (
    <div
      hidden={hidden}
      className={cn('relative flex shrink-0 flex-col border-l bg-background', folded ? 'w-10 items-center py-2' : 'w-80')}
      data-testid="inspector-panel"
      data-folded={folded || undefined}
      data-tour="picture"
    >
      {folded ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button type="button" variant="ghost" size="icon" aria-label={t('builderEditor.inspector.unfold')} onClick={() => onFold(false)} data-testid="inspector-unfold">
              <PanelRightOpenIcon aria-hidden />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="left">{t('builderEditor.inspector.unfold')}</TooltipContent>
        </Tooltip>
      ) : (
        <button
          type="button"
          aria-label={t('builderEditor.inspector.fold')}
          title={t('builderEditor.inspector.fold')}
          onClick={() => onFold(true)}
          data-testid="inspector-fold"
          className="absolute top-1/2 -left-3 z-20 flex size-6 -translate-y-1/2 items-center justify-center rounded-full border bg-background text-muted-foreground shadow-sm outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <ChevronRightIcon className="size-3.5" aria-hidden />
        </button>
      )}
      <div
        hidden={folded && !overlay}
        className={folded ? 'absolute inset-y-0 right-full z-30 flex w-80 flex-col border-l bg-background shadow-xl' : 'flex min-h-0 flex-1 flex-col'}
        data-testid={folded ? 'inspector-overlay' : undefined}
      >
        {children}
      </div>
    </div>
  )
}
