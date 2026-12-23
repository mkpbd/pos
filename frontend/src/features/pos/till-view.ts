import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { timesDecimal, trimDecimal } from '@/lib/money'

/**
 * PT1: how this device shows the till, kept in its browser: `fullScreen` hides the admin menu
 * on the POS page, `compact` lists products without their pictures.
 */
type TillViewState = {
  fullScreen: boolean
  compact: boolean
  setFullScreen: (on: boolean) => void
  setCompact: (on: boolean) => void
}

export const useTillViewStore = create<TillViewState>()(
  persist(
    (set) => ({
      fullScreen: false,
      compact: false,
      setFullScreen: (fullScreen) => set({ fullScreen }),
      setCompact: (compact) => set({ compact }),
    }),
    { name: 'pos-till-view' },
  ),
)

/**
 * PT1: a till button's words, hidden (still read out, and in its tooltip) while the till's product
 * side (`@container/till`) is too narrow for all of them in one row.
 */
export const TOOL_LABEL = '@max-[72rem]/till:sr-only'

/** The most a typed quantity ("3*") may add at once; more is a typo, not a sale. */
export const MAX_TIMES = 9999

/**
 * PT1: "3*" (or 3×) before a code or a search: the next product goes in that many times.
 * Not "x": a code such as "2X-100" stays a code. `times` is null without a quantity; `bad` when
 * the quantity is not a whole number from 1 to MAX_TIMES (the rest is then not looked up).
 */
export function splitTimes(input: string): { times: number | null; rest: string; bad: boolean } {
  const m = /^\s*(\d{1,6})\s*[*×]\s*(.*)$/.exec(input)
  if (!m) return { times: null, rest: input.trim(), bad: false }
  const times = Number(m[1])
  const ok = times >= 1 && times <= MAX_TIMES
  return { times: ok ? times : null, rest: (m[2] ?? '').trim(), bad: !ok }
}

/** The units `times` scans add: a pack's units each time (ST2c), else one each. */
export function timesUnits(units: string, times: number): string {
  return trimDecimal(timesDecimal(units, times))
}
