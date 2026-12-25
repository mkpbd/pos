import { isValidElement, type ComponentProps, type CSSProperties, type ReactElement } from 'react'
import { PageItem } from '@/components/common/page-part'
import type { AppFieldSpan } from '@/storefront/builder/app/app-parts'

/*
 * U5: a page has its inputs in rows of its own making (`grid gap-4 sm:grid-cols-2`, one inside
 * another). Once a design moves an input or gives it a width, they stand in one grid of twelve
 * (`.b-app-cells` in ./app-design.css), and those it says nothing about take as much of the row as on
 * the page: that is read here from the page's own classes.
 */

/** Tailwind's window sizes, from the smallest. */
const SIZES = ['', 'sm', 'md', 'lg', 'xl'] as const

/** How much of twelve an input takes, at each of the sizes. */
export type Share = readonly number[]

const each = (value: number): Share => SIZES.map(() => value)
export const WHOLE = each(12)

const SPANS: Record<AppFieldSpan, number> = { full: 12, two_thirds: 8, half: 6, third: 4 }
/** By the design: below each other on a phone, else as chosen. */
export const chosen = (span: AppFieldSpan): Share => SIZES.map((size) => (size === '' ? 12 : SPANS[span]))

/** What the classes say at each size, from the smallest up: a size that says nothing is as the one before it. */
function atEach(look: string | undefined, standard: number, read: (name: string) => number | null): number[] {
  const classes = (look ?? '').split(/\s+/)
  let now = standard
  return SIZES.map((size) => {
    for (const name of classes) {
      const [first, second] = name.split(':') as [string, string?]
      const own = second === undefined ? (size === '' ? first : null) : first === size ? second : null
      now = (own === null ? null : read(own)) ?? now
    }
    return now
  })
}

/** How many stand side by side in a row with these classes, of `count`. */
function columnsOf(look: string | undefined, count: number): number[] {
  return atEach(look, 1, (name) => {
    if (name === 'flex' || name === 'flex-row') return look?.includes('flex-col') && name === 'flex' ? null : Math.max(1, count)
    if (name === 'flex-col') return 1
    const columns = /^grid-cols-(?:(\d+)|\[(.+)\])$/.exec(name)
    return columns ? (columns[1] ? Number(columns[1]) : columns[2]!.split('_').length) : null
  })
}

/** The part of the row that one with these classes takes in it. */
export function shareIn(row: Share, look: string | undefined, count: number, own: string | undefined): Share {
  const columns = columnsOf(look, count)
  const taken = atEach(own, 1, (name) => {
    const span = /^col-span-(\d+|full)$/.exec(name)?.[1]
    return span === undefined ? null : span === 'full' ? Infinity : Number(span)
  })
  return row.map((of, i) => Math.max(1, Math.round((of * Math.min(taken[i]!, columns[i]!)) / columns[i]!)))
}

/** The classes of what an item draws. */
export function lookOf(node: ReactElement): string | undefined {
  if (node.type !== PageItem) return (node.props as { className?: string }).className
  const { children } = node.props as ComponentProps<typeof PageItem>
  const drawn = typeof children === 'function' ? children((words) => words, (help) => help) : children
  return isValidElement<{ className?: string }>(drawn) ? drawn.props.className : undefined
}

/** For `.b-app-cell`: the sizes where the share changes. */
export const shareStyle = (share: Share): CSSProperties =>
  Object.fromEntries(SIZES.flatMap((size, i) => (i > 0 && share[i] === share[i - 1] ? [] : [[`--b-share${size && `-${size}`}`, share[i]]])))
