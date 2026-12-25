import type { AdminMessageKey } from '@/i18n/types'
import type { AppFieldDefinition, AppPageDefinition, AppPageLayout, AppPartDefinition } from './define-page'

/*
 * U4: short forms for a page's definition file (`<page>.design.ts`): its parts in the order they
 * stand on the page. An entry is a column, an input or a button, by the id it has on the page
 * (`PageItem`, `column`, a `FormField`'s `name`) and what the editor calls it — usually the page's own words.
 */

export type PageParts = AppPageDefinition['parts']
export type PageLayout = AppPageLayout

type More = Omit<AppFieldDefinition, 'label'>
type Entries = Readonly<Record<string, AdminMessageKey | AppFieldDefinition>>

/** The page cannot do without it: it is never left out. */
export const needed = (label: AdminMessageKey, more?: More): AppFieldDefinition => ({ label, required: true, ...more })

/** It has no words of its own to change: a menu, an icon, live data. */
export const wordless = (label: AdminMessageKey, more?: More): AppFieldDefinition => ({ label, words: false, ...more })

/** It has one place: it can be named and left out, not moved (a button above a table, a line under the cards). */
export const inPlace = (label: AdminMessageKey, more?: More): AppFieldDefinition => ({ label, fixed: true, ...more })

const fieldsOf = (entries: Entries): Record<string, AppFieldDefinition> =>
  Object.fromEntries(Object.entries(entries).map(([id, entry]) => [id, typeof entry === 'string' ? { label: entry } : entry]))

/** `gap: 8`: most pages keep 24 px between their blocks, a design's column 16. */
export const part = (label: AdminMessageKey, entries: Entries = {}, more?: Partial<AppPartDefinition>): AppPartDefinition => ({ label, class: 'functional', gap: 8, fields: fieldsOf(entries), ...more })

/** The page's heading and its buttons; its title and description are the page's (./frames.ts). */
export const header = (buttons: Entries = {}): AppPartDefinition => part('appDesigns.part.header', buttons, { required: true })

export const tabs = (entries?: Entries, more?: Partial<AppPartDefinition>): AppPartDefinition => part('appDesigns.part.tabs', entries, more)

export const filters = (entries: Entries, more?: Partial<AppPartDefinition>): AppPartDefinition => part('appDesigns.part.filters', entries, more)

/** The columns of a table. Each has a width, except what is `inPlace`: that is no column. */
export const columns = (entries: Entries): Record<string, AppFieldDefinition> =>
  Object.fromEntries(Object.entries(fieldsOf(entries)).map(([id, field]) => [id, field.fixed ? field : { ...field, width: true }]))

/** A table by its columns (also while it loads, is empty or failed). */
export const list = (entries: Entries, more?: Partial<AppPartDefinition>): AppPartDefinition => part('appDesigns.part.list', columns(entries), { required: true, ...more })

/** U5: the inputs of a form: each can have a help text of its own and take another part of its row. `help: undefined`: its help text is live (a counter, an address). */
export const fields = (entries: Entries): Record<string, AppFieldDefinition> =>
  Object.fromEntries(Object.entries(fieldsOf(entries)).map(([id, field]) => [id, { help: true, span: true, ...field } satisfies AppFieldDefinition]))

/** U5: the labelled values of a record: each can take another part of its row. */
export const values = (entries: Entries): Record<string, AppFieldDefinition> =>
  Object.fromEntries(Object.entries(fieldsOf(entries)).map(([id, field]) => [id, { span: true, ...field } satisfies AppFieldDefinition]))

/** U5: a card with a heading and a text below it (`CardHead`). */
export const card = (label: AdminMessageKey, entries: Entries = {}, more?: Partial<AppPartDefinition>): AppPartDefinition =>
  part(label, { heading: inPlace('appDesigns.field.heading'), intro: inPlace('appDesigns.field.intro'), ...entries }, more)

/** U5: columns side by side, each with its part of the row in % and its parts; below each other on a phone, or on every screen up to a tablet or laptop. */
export const row = (below: 'phone' | 'tablet' | 'laptop', ...columns: readonly (readonly [share: number, ...parts: string[]])[]): NonNullable<AppPageLayout['rows']>[number] => ({
  columns: columns.map(([base, ...parts]) => ({ width: { base, ...(below !== 'phone' && { [below]: 100 }) }, parts })),
})

export const pagination: AppPartDefinition = part('appDesigns.part.pagination', {}, { required: true, gap: 0 })
