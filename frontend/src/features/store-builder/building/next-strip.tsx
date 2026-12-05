import { useState } from 'react'
import { LayoutTemplateIcon, Loader2Icon, PlusIcon, WandSparklesIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useT } from '@/i18n/use-i18n'
import type { Rect } from '@/storefront/builder/canvas/protocol'
import { cn } from '@/lib/utils'
import type { NextSuggestion } from './next-sections'

/*
 * B21 "What next?" on the canvas (editor overlay only — never in previews or on the store): under
 * the last section, three suggested sections as chips plus "More…" (the Templates tab). One click
 * inserts the section's template at the end of the page (one undo step). On an empty page the same
 * suggestions start the page, next to "Build it for me".
 */

export type NextStripPlace = { rect: Rect | null; scale: number; width: number; height: number }

const STRIP_HEIGHT = 44

type Props = {
  place: NextStripPlace
  suggestions: readonly NextSuggestion[]
  pendingId: string | null
  onInsert: (suggestion: NextSuggestion) => void
  onMore: () => void
  /** The empty page's "Build it for me" (absent: not offered). */
  onBuild?: (() => void) | null
}

function Chip({ suggestion, pending, disabled, onInsert }: { suggestion: NextSuggestion; pending: boolean; disabled: boolean; onInsert: () => void }) {
  const t = useT()
  return (
    <button
      type="button"
      title={suggestion.hint}
      disabled={disabled}
      aria-busy={pending || undefined}
      onClick={onInsert}
      data-testid={`next-${suggestion.role}`}
      className="inline-flex h-7 items-center gap-1 rounded-full border border-builder-accent/40 bg-popover px-2.5 text-xs font-medium whitespace-nowrap text-popover-foreground outline-none hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-60"
    >
      {pending ? <Loader2Icon className="size-3 animate-spin motion-reduce:animate-none" aria-hidden /> : <PlusIcon className="size-3" aria-hidden />}
      <span className="sr-only">{t('builderTools.next.add')}</span>{' '}
      {suggestion.label}
    </button>
  )
}

export function NextStrip({ place, suggestions, pendingId, onInsert, onMore, onBuild }: Props) {
  const t = useT()
  const [busy, setBusy] = useState<string | null>(null)
  const pending = pendingId !== null
  const insert = (suggestion: NextSuggestion) => {
    setBusy(suggestion.templateId)
    onInsert(suggestion)
  }
  const chips = suggestions.map((s) => <Chip key={s.templateId} suggestion={s} pending={pending && busy === s.templateId} disabled={pending} onInsert={() => insert(s)} />)
  const more = (
    <button type="button" onClick={onMore} className="inline-flex h-7 items-center gap-1 rounded-full px-2 text-xs font-medium text-popover-foreground underline-offset-2 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50">
      <LayoutTemplateIcon className="size-3" aria-hidden /> {t('builderTools.next.more')}
    </button>
  )

  if (place.rect === null) {
    if (!onBuild && suggestions.length === 0) return null
    // Below the canvas's own "This page is empty" text (60 % of the screen).
    const top = Math.round(place.height * 0.6) + 12
    return (
      <section
        aria-label={t('builderTools.next.start')}
        data-testid="next-empty"
        className="pointer-events-auto absolute left-1/2 flex w-[min(30rem,calc(100%-2rem))] -translate-x-1/2 flex-col gap-3 rounded-lg border bg-popover p-4 text-popover-foreground shadow-lg"
        style={{ top }}
      >
        <div>
          <h2 className="text-sm font-semibold">{t('builderTools.next.start')}</h2>
          <p className="text-xs text-muted-foreground">{t('builderTools.next.startText')}</p>
        </div>
        {onBuild && (
          <Button type="button" onClick={onBuild} data-testid="next-build" className="self-start">
            <WandSparklesIcon aria-hidden /> {t('builderTools.next.build')}
          </Button>
        )}
        {suggestions.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t('builderTools.next.firstSections')}>
            {chips}
            {more}
          </div>
        )}
      </section>
    )
  }

  if (suggestions.length === 0) return null
  const bottom = (place.rect.y + place.rect.h) * place.scale
  const max = place.height - STRIP_HEIGHT - 8
  // Only while the end of the last section is on screen; near the bottom edge it rides up over it.
  if (bottom > place.height + 4 || bottom < 0) return null
  return (
    <section
      aria-label={t('builderTools.next.strip')}
      data-testid="next-strip"
      className={cn('pointer-events-auto absolute left-1/2 flex max-w-[calc(100%-1rem)] -translate-x-1/2 flex-wrap items-center gap-1.5 rounded-full border border-builder-accent/40 bg-popover/95 px-2 py-1 text-popover-foreground shadow')}
      style={{ top: Math.max(4, Math.min(bottom + 8, max)) }}
    >
      <span className="px-1 text-xs font-semibold">{t('builderTools.next.title')}</span>
      {chips}
      {more}
    </section>
  )
}
