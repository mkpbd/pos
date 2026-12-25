import { useLayoutEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { MenuLink } from '../../components/menu-link'
import { useLocale } from '../../i18n/locale'
import { BuilderIcon, isIconName } from '../icons'
import { motionAllowed } from '../motion'
import { DraftPlaceholder } from '../preview-mark'
import { usePage } from '../render-context'
import { B6_ENUMS, B6_LIMITS, B6_TEXT_LIMITS, hasTwoDecimals, listItems, oneOf, safeLink } from '../validate'
import { str, type El } from './shared'

/*
 * B6 content elements (contract §1 "Content"): quote, counter, steps and trust badges
 * (accordion, tabs, icon box, icon list and notice are in ./common). Every value is checked again
 * here (the renderer never trusts the payload's shape).
 */

/** A quotation with its author (figure / blockquote / figcaption). */
export function QuoteElement({ element }: { element: El<'quote'> }) {
  const p = element.props ?? {}
  const L = B6_TEXT_LIMITS.quote
  const text = str(p.text).slice(0, L.text).trim()
  const author = str(p.author).slice(0, L.author).trim()
  const role = str(p.role).slice(0, L.role).trim()
  const style = oneOf(p.style, B6_ENUMS.quoteStyle) ?? 'card'
  if (!text) return <DraftPlaceholder element={element} />

  return (
    <figure
      data-b={element.id}
      data-style={style}
      className={cn(
        'b-quote relative flex flex-col gap-4',
        style === 'card' && 'rounded-sf-card border bg-sf-surface p-6 lg:p-8',
        style === 'plain' && 'border-l-4 border-sf-accent pl-5',
        style === 'large' && 'items-center px-4 text-center',
      )}
      data-testid="builder-quote"
    >
      {style === 'large' && (
        <span aria-hidden className="font-heading text-6xl leading-none text-sf-accent">
          “
        </span>
      )}
      <blockquote className={cn('whitespace-pre-line', style === 'large' ? 'font-heading text-2xl leading-snug font-bold text-sf-heading lg:text-3xl' : 'text-lg italic')}>
        <p>{text}</p>
      </blockquote>
      {(author || role) && (
        <figcaption className="text-sm">
          {author && <span className="font-bold text-sf-heading">{author}</span>}
          {author && role && <span aria-hidden>, </span>}
          {role && <span>{role}</span>}
        </figcaption>
      )}
    </figure>
  )
}

/* -------------------------------------------------------------------------------------------- */

type Counter = { id: string; value: number; decimals: number; prefix: string; suffix: string; label: string }

function decimalsOf(value: number): number {
  return Number.isInteger(value) ? 0 : Number.isInteger(value * 10) ? 1 : 2
}

const COUNT_UP_MS = 1600

/**
 * Figures that count up from zero when they scroll into view (once). Screen readers always get
 * the final figure (the moving digits are hidden from them); no animation for reduced motion, in
 * the editor canvas, or without IntersectionObserver — the final figure then shows at once.
 */
export function CounterElement({ element }: { element: El<'counter'> }) {
  const { formatNumber } = useLocale()
  const { page } = usePage()
  const p = element.props ?? {}
  const L = B6_TEXT_LIMITS.counter
  const items: Counter[] = listItems(p.items, B6_LIMITS.counterItems.max)
    .filter((item) => hasTwoDecimals(item.value) && item.value >= 0 && item.value <= B6_LIMITS.counterValue.max)
    .map((item) => ({
      id: item.id as string,
      value: item.value as number,
      decimals: decimalsOf(item.value as number),
      prefix: str(item.prefix).slice(0, L['items.*.prefix']),
      suffix: str(item.suffix).slice(0, L['items.*.suffix']),
      label: str(item.label).slice(0, L['items.*.label']),
    }))
  const animate = p.animate !== false && page.document?.key !== 'canvas'
  const rootRef = useRef<HTMLUListElement>(null)
  // 1 = the final figures (also the state without JS effects); 0…1 while counting.
  const [progress, setProgress] = useState(1)

  useLayoutEffect(() => {
    const root = rootRef.current
    if (!animate || !root || typeof IntersectionObserver === 'undefined' || !motionAllowed()) return
    setProgress(0)
    let frame = 0
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return
        observer.disconnect()
        const start = performance.now()
        const step = (now: number) => {
          const t = Math.min(1, (now - start) / COUNT_UP_MS)
          setProgress(1 - (1 - t) ** 3)
          if (t < 1) frame = requestAnimationFrame(step)
        }
        frame = requestAnimationFrame(step)
      },
      { threshold: 0.3 },
    )
    observer.observe(root)
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
      setProgress(1)
    }
  }, [animate])

  if (items.length === 0) return <DraftPlaceholder element={element} />
  const format = (value: number, decimals: number) => formatNumber(value, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })

  return (
    <ul ref={rootRef} data-b={element.id} className="b-counter grid grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] gap-6 text-center" data-testid="builder-counter">
      {items.map((item) => {
        const final = `${item.prefix}${format(item.value, item.decimals)}${item.suffix}`
        const shown = progress >= 1 ? final : `${item.prefix}${format(item.value * progress, item.decimals)}${item.suffix}`
        return (
          <li key={item.id} className="flex flex-col items-center gap-1">
            <p className="font-heading text-4xl font-extrabold text-sf-heading tabular-nums lg:text-5xl">
              <span className="sr-only">{final}</span>
              <span aria-hidden data-counter-value={final}>
                {shown}
              </span>
            </p>
            {item.label && <p className="text-sm font-medium">{item.label}</p>}
          </li>
        )
      })}
    </ul>
  )
}

/* -------------------------------------------------------------------------------------------- */

/** How it works: an ordered list of steps (numbers or icons drawn, the list itself carries the order). */
export function StepsElement({ element }: { element: El<'steps'> }) {
  const { formatNumber } = useLocale()
  const p = element.props ?? {}
  const L = B6_TEXT_LIMITS.steps
  const horizontal = oneOf(p.layout, B6_ENUMS.stepsLayout) !== 'vertical'
  const numbered = p.numbered !== false
  const items = listItems(p.items, B6_LIMITS.stepsItems.max)
    .map((item) => ({ id: item.id as string, title: str(item.title).slice(0, L['items.*.title']).trim(), text: str(item.text).slice(0, L['items.*.text']).trim(), icon: item.icon }))
    .filter((item) => item.title !== '')
  if (items.length === 0) return <DraftPlaceholder element={element} />

  return (
    <ol
      data-b={element.id}
      className={cn('b-steps grid gap-6', horizontal ? 'sm:grid-cols-[repeat(auto-fit,minmax(10rem,1fr))]' : 'grid-cols-1')}
      data-layout={horizontal ? 'horizontal' : 'vertical'}
      data-testid="builder-steps"
    >
      {items.map((item, i) => (
        <li key={item.id} className={cn('flex gap-4', horizontal ? 'flex-col items-center text-center' : 'items-start')}>
          {(numbered || isIconName(item.icon)) && (
            <span aria-hidden className="grid size-12 shrink-0 place-items-center rounded-full bg-sf-accent font-heading text-lg font-extrabold text-sf-accent-foreground">
              {numbered ? formatNumber(i + 1) : isIconName(item.icon) ? <BuilderIcon name={item.icon} size={24} /> : null}
            </span>
          )}
          <div className="flex min-w-0 flex-col gap-1">
            <h3 className="text-lg font-bold text-sf-heading">{item.title}</h3>
            {item.text && <p className="whitespace-pre-line">{item.text}</p>}
          </div>
        </li>
      ))}
    </ol>
  )
}

/** Reasons to trust the store (delivery, payment, returns …), in a row or a grid. */
export function TrustBadgesElement({ element }: { element: El<'trust_badges'> }) {
  const p = element.props ?? {}
  const L = B6_TEXT_LIMITS.trust_badges
  const grid = oneOf(p.style, B6_ENUMS.trustBadgesStyle) === 'grid'
  const items = listItems(p.items, B6_LIMITS.trustBadges.max)
    .map((item) => ({
      id: item.id as string,
      icon: item.icon,
      title: str(item.title).slice(0, L['items.*.title']).trim(),
      text: str(item.text).slice(0, L['items.*.text']).trim(),
      // B17: an optional link (e.g. "7-day easy return" → the returns policy page).
      url: safeLink(item.link),
    }))
    .filter((item) => item.title !== '')
  if (items.length === 0) return <DraftPlaceholder element={element} />

  return (
    <ul
      data-b={element.id}
      className={cn('b-trust-badges', grid ? 'grid gap-4 sm:grid-cols-2 lg:grid-cols-3' : 'flex flex-wrap justify-center gap-x-8 gap-y-4')}
      data-style={grid ? 'grid' : 'row'}
      data-testid="builder-trust-badges"
    >
      {items.map((item) => (
        <li key={item.id} className={cn('flex items-center gap-3', grid && 'rounded-sf-card border bg-sf-surface p-4 text-sf-text')}>
          {isIconName(item.icon) && <BuilderIcon name={item.icon} size={28} className="shrink-0 text-sf-accent" />}
          <div className="flex flex-col">
            {item.url ? (
              <MenuLink url={item.url} className="font-bold text-sf-heading underline-offset-4 hover:underline">
                {item.title}
              </MenuLink>
            ) : (
              <span className="font-bold text-sf-heading">{item.title}</span>
            )}
            {item.text && <span className="text-sm">{item.text}</span>}
          </div>
        </li>
      ))}
    </ul>
  )
}
