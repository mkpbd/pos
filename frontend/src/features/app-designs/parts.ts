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

/**
 * U6: nobody may lose anything of the block (a password, a secret, a way to be paid, U8: what is
 * posted): it can stand elsewhere, have other words and another look, but neither it nor what it
 * names can be left out.
 */
export const kept = ({ fields = {}, ...rest }: AppPartDefinition): AppPartDefinition => ({
  ...rest,
  class: 'protected',
  fields: Object.fromEntries(Object.entries(fields).map(([id, field]) => [id, { ...field, required: true }])),
})

/** A block of its own of that kind. */
export const locked = (label: AdminMessageKey, entries: Entries = {}, more?: Partial<AppPartDefinition>): AppPartDefinition => kept(part(label, entries, more))

/** U6: the same for a card with a heading and a text below it (`CardHead`). */
export const lockedCard = (label: AdminMessageKey, entries: Entries = {}, more?: Partial<AppPartDefinition>): AppPartDefinition =>
  locked(label, { heading: inPlace('appDesigns.field.heading'), intro: inPlace('appDesigns.field.intro'), ...entries }, more)

/** U5: columns side by side, each with its part of the row in % and its parts; below each other on a phone, or on every screen up to a tablet or laptop. */
export const row = (below: 'phone' | 'tablet' | 'laptop', ...columns: readonly (readonly [share: number, ...parts: string[]])[]): NonNullable<AppPageLayout['rows']>[number] => ({
  columns: columns.map(([base, ...parts]) => ({ width: { base, ...(below !== 'phone' && { [below]: 100 }) }, parts })),
})

/** U5b: a block of a window; they stand 16 px apart there, as a design's do. */
export const windowPart = (label: AdminMessageKey, entries: Entries = {}, more?: Partial<AppPartDefinition>): AppPartDefinition => part(label, entries, { gap: 0, ...more })

/**
 * U5b: a window's title and the text below it (`DialogHeader`). `live`: the title says a name or a
 * number, so a design has no words for it. `text`: the same for the text below it; false: it has a
 * title only.
 */
export const windowHead = (title: 'words' | 'live' = 'words', text: boolean | 'live' = true): AppPartDefinition =>
  windowPart(
    'appDesigns.part.windowHead',
    {
      title: { label: 'appDesigns.field.title', required: true, fixed: true, ...(title === 'live' && { words: false as const }) },
      ...(text && { description: inPlace('appDesigns.field.description', text === 'live' ? { words: false } : undefined) }),
    },
    { required: true },
  )

/** U5b: the row of buttons at a window's foot (`DialogFooter`). */
export const windowButtons = (buttons: Entries): AppPartDefinition => windowPart('appDesigns.part.windowButtons', buttons, { required: true })

export const pagination: AppPartDefinition = part('appDesigns.part.pagination', {}, { required: true, gap: 0 })
