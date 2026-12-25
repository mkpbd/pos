import { createContext, type ReactNode } from 'react'
import type { RenderElement } from '../types'

/*
 * U1: the blocks of an application (admin) page inside a builder document (`app_part`, only in
 * documents `app:<page>`). The renderer knows nothing of the pages: the page that is open hands
 * over how each of its parts is drawn (features/app-designs/app-page.tsx) through this context.
 */

export const APP_PART_TYPE = 'app_part'

/** U5: how much of its row an input takes (on a phone always the whole). */
export const APP_FIELD_SPANS = ['full', 'half', 'third', 'two_thirds'] as const
export type AppFieldSpan = (typeof APP_FIELD_SPANS)[number]
/**
 * One column, input, button or tab of a part, in the design's order (label ✱ ≤ 200, '' = the page's own words).
 * U5, only when set: an input's help text (✱ ≤ 300) and `span` (else as wide as on the page).
 */
export type AppPartField = { id: string; label: string; hidden: boolean; width: number | null; help?: string; span?: AppFieldSpan }
/** `part`: `<page>:<part>`, e.g. `customers.list:table`. */
export type AppPartProps = { part: string; fields: AppPartField[] }

/** The longest own words and help text of a field, and a column's width in px (backend AppElementProps). */
export const APP_PART_LABEL_MAX = 200
export const APP_PART_HELP_MAX = 300
export const APP_PART_WIDTH = { min: 40, max: 1200 } as const

/** Draws an `app_part` element's content; null outside an application page. */
export const AppPartsCtx = createContext<((element: RenderElement) => ReactNode) | null>(null)

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** The id of a stored part reference on this page (`customers.list:table` → `table`), else null. */
export function partIdOf(page: string, reference: unknown): string | null {
  return typeof reference === 'string' && reference.startsWith(`${page}:`) ? reference.slice(page.length + 1) : null
}

/** A stored field list whatever the payload holds: well-formed entries, each id once. */
export function readAppFields(value: unknown): AppPartField[] {
  const out: AppPartField[] = []
  for (const item of Array.isArray(value) ? value : []) {
    if (!isObject(item) || typeof item.id !== 'string' || out.some((field) => field.id === item.id)) continue
    const width = typeof item.width === 'number' && Number.isInteger(item.width) && item.width >= APP_PART_WIDTH.min && item.width <= APP_PART_WIDTH.max ? item.width : null
    const help = typeof item.help === 'string' ? item.help.slice(0, APP_PART_HELP_MAX) : ''
    const span = APP_FIELD_SPANS.find((name) => name === item.span)
    out.push({ id: item.id, label: typeof item.label === 'string' ? item.label.slice(0, APP_PART_LABEL_MAX) : '', hidden: item.hidden === true, width, ...(help && { help }), ...(span && { span }) })
  }
  return out
}
