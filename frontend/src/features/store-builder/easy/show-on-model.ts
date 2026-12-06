import type { Element, Schedule, Section, Visibility } from '@/storefront/builder/types'

/*
 * B24c: the mini toolbar's "Show on" choices and "Show until" end time — the Advanced tab's
 * device switches and schedule (`visibility`, `schedule.ends_at`).
 */

export type ShowOn = 'all' | 'phone' | 'computer'

const SHOW_ON: Record<ShowOn, Visibility> = {
  all: { desktop: true, tablet: true, mobile: true },
  phone: { desktop: false, tablet: false, mobile: true },
  computer: { desktop: true, tablet: true, mobile: false },
}

/** Which choice the devices match; null for any other mix (set on the Advanced tab). */
export function showOnOf(visibility: Visibility): ShowOn | null {
  const match = (Object.keys(SHOW_ON) as ShowOn[]).find((key) => (['desktop', 'tablet', 'mobile'] as const).every((d) => SHOW_ON[key][d] === visibility[d]))
  return match ?? null
}

export function withShowOn<N extends Section | Element>(node: N, showOn: ShowOn): N {
  return { ...node, visibility: { ...SHOW_ON[showOn] } }
}

/** The schedule with a new end (null = none); the start stays. Null when neither is left. */
export function withShowUntil<N extends Section | Element>(node: N, endsAt: string | null): N {
  const startsAt = node.schedule?.starts_at ?? null
  const schedule: Schedule = startsAt === null && endsAt === null ? null : { starts_at: startsAt, ends_at: endsAt }
  return { ...node, schedule }
}
