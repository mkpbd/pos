import { isWrappedSectionType } from '@/storefront/builder/registry'
import { CHECKOUT_PART_TYPES } from '@/storefront/builder/templates/checkout-parts'
import { CART_PART_TYPES } from '@/storefront/builder/templates/cart-parts'
import { ORDER_PART_TYPES } from '@/storefront/builder/templates/order-parts'
import type { BuilderContent, Column, DocumentSection, Element, Section } from '@/storefront/builder/types'
import { nodeSummary } from '../commands'
import { globalRefOf } from '../global-sections'
import { elementTextEntries, type TextEntry } from '../inspector/ai-writer-model'
import { dropTargetOf } from '../media-upload'
import { mediaIds } from '../render-tree'
import { showOnOf, type ShowOn } from '../easy/show-on-model'

/*
 * B24d: what the phone quick editor shows of a page — one row per section, and per section the
 * texts and pictures that can be changed on a phone. Everything else (layout, styles, forms,
 * custom HTML, product picks, links) stays a computer task. Pure; the editor store applies.
 */

/** Elements whose content is more than texts and a picture: listed read-only ("edit on a computer"). */
const COMPUTER_ONLY: ReadonlySet<string> = new Set(['custom_html', 'form', 'order_form', 'newsletter_form', 'contact_form', 'checkout_body', 'cart_body', ...CHECKOUT_PART_TYPES, ...ORDER_PART_TYPES, ...CART_PART_TYPES])
/** Decoration with nothing to say: left out of the list. */
const NOTHING_TO_EDIT = new Set(['spacer', 'divider'])

export type SectionRow = {
  id: string
  /** The section's own words: "Heading: Fresh today", a global section's name. */
  label: string | null
  /** A global section reference (read-only here). */
  global: boolean
  /** The global section's document id (global rows). */
  ref: string | null
  hidden: boolean
  showOn: ShowOn | null
  startsAt: string | null
  endsAt: string | null
  /** The media id of its first picture (null: none found in the section itself). */
  picture: string | null
  /** Banner ids it shows (hero slider, banner grid): their picture is the thumbnail. */
  banners: string[]
}

/** The banner ids a wrapped element shows (hero slider, banner grid); [] for others. */
export function bannerIdsOf(element: Element): string[] {
  if (!isWrappedSectionType(element.type)) return []
  const items = (element.props as { items?: { item_type: string; item_id: string }[] }).items
  return Array.isArray(items) ? items.filter((item) => item.item_type === 'banner').map((item) => item.item_id) : []
}

/** The elements of a section in page order (into inner rows; the rows themselves left out). */
export function sectionElements(section: Section): Element[] {
  const out: Element[] = []
  const visit = (columns: readonly Column[]) => {
    for (const column of columns) {
      for (const element of column.elements) {
        if (element.type === 'inner_row') visit((element as unknown as { columns: Column[] }).columns)
        else out.push(element)
      }
    }
  }
  visit(section.columns)
  return out
}

export function sectionRows(content: BuilderContent, globalTitle: (id: string) => string | undefined): SectionRow[] {
  return (content.sections as DocumentSection[]).map((node) => {
    const ref = globalRefOf(node)
    if (ref) {
      return { id: ref.id, label: globalTitle(ref.ref) ?? null, global: true, ref: ref.ref, hidden: ref.hidden, showOn: null, startsAt: ref.schedule?.starts_at ?? null, endsAt: ref.schedule?.ends_at ?? null, picture: null, banners: [] }
    }
    const section = node as Section
    return {
      id: section.id,
      label: nodeSummary(section),
      global: false,
      ref: null,
      hidden: section.hidden,
      showOn: showOnOf(section.visibility),
      startsAt: section.schedule?.starts_at ?? null,
      endsAt: section.schedule?.ends_at ?? null,
      picture: mediaIds({ ...content, sections: [section] })[0] ?? null,
      banners: sectionElements(section).flatMap(bannerIdsOf),
    }
  })
}

/** What can be changed on a phone in one element of a section. */
export type QuickPart =
  /** Texts (headings, text, button labels, a picture's description …) and, for an image, its picture. */
  | { kind: 'texts'; element: Element; entries: TextEntry[]; picture: boolean }
  /** A hero slider / banner grid: each banner's headline, button text and picture. */
  | { kind: 'banners'; element: Element; bannerIds: string[] }
  /** Shown, not editable here. */
  | { kind: 'computer'; element: Element }

export function quickParts(section: Section): QuickPart[] {
  const parts: QuickPart[] = []
  for (const element of sectionElements(section)) {
    if (COMPUTER_ONLY.has(element.type)) {
      parts.push({ kind: 'computer', element })
      continue
    }
    const banners = bannerIdsOf(element)
    // A hero slider shows no title of its own (as its inspector form): its banners carry the words.
    const entries = element.type === 'hero_slider' ? [] : elementTextEntries(element)
    const picture = element.type === 'image'
    // A banner grid's own title and subtitle first, then its banners.
    if (entries.length > 0 || picture) parts.push({ kind: 'texts', element, entries, picture })
    if (banners.length > 0) parts.push({ kind: 'banners', element, bannerIds: banners })
    else if (entries.length === 0 && !picture && !NOTHING_TO_EDIT.has(element.type)) parts.push({ kind: 'computer', element })
  }
  return parts
}

/** Whether the section has a background picture (it can be replaced; one is never added here). */
export function hasBackgroundPicture(section: Section): boolean {
  return dropTargetOf(section) === 'background'
}

/** The text a field shows: the base (English) value, or the Bangla one while editing Bangla. */
export function entryValue(element: Element, entry: TextEntry, locale: 'en' | 'bn'): string {
  return locale === 'bn' ? (element.translations?.bn?.[entry.key] ?? '') : entry.value
}

/* ---------------------------------------------------------------- rich text as plain text -- */

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** A rich text as plain lines: paragraphs end with a blank line, line breaks stay, other tags drop. */
export function htmlToPlain(html: string): string {
  const marked = html.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|h[1-6]|li|blockquote|div)>/gi, '\n\n')
  const doc = new DOMParser().parseFromString(marked, 'text/html')
  return (doc.body.textContent ?? '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
}

/** Plain lines as rich text: a blank line starts a paragraph, a single line break stays a <br>. */
export function plainToHtml(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.trim())
    .filter((paragraph) => paragraph !== '')
    .map((paragraph) => `<p>${escapeHtml(paragraph).replace(/\n/g, '<br>')}</p>`)
    .join('')
}

/** Whether a rich text has formatting the phone's plain box can't keep (bold, links, lists …). */
export function hasFormatting(html: string): boolean {
  return /<(?!\/?(?:p|br)\b)[a-z]/i.test(html)
}
