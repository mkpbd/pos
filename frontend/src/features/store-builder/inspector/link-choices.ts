import { cleanPhone } from '@/features/storefront/whatsapp'
import { waChatLink, waNumber } from '@/storefront/social/links'
import type { BuilderContent, Column, Element, InnerRowElement, Section } from '@/storefront/builder/types'
import type { StorefrontBootstrap } from '@/storefront/types'

/*
 * B24a: the f-commerce choices of the link picker — chat on WhatsApp or Messenger, call the shop,
 * and jump to the order form or a section of the same page (`#anchor`). Pure helpers; the picker
 * is LinkField in ./fields.tsx.
 */

/** The shop's contact links from the editor's bootstrap; null where the store has no data. */
export type ContactLinks = { whatsapp: string | null; messenger: string | null; call: string | null }

const SKIP_FACEBOOK_PATHS = new Set(['pages', 'groups', 'people', 'share', 'sharer', 'events', 'watch', 'marketplace'])

/** `https://m.me/<page>` for a Facebook page link (facebook.com/<page>, fb.com/<page>, profile.php?id=…); else null. */
export function messengerLink(facebook: string | null | undefined): string | null {
  if (!facebook) return null
  let url: URL
  try {
    url = new URL(facebook)
  } catch {
    return null
  }
  if (!/^https?:$/.test(url.protocol) || !/(^|\.)(facebook\.com|fb\.com)$/i.test(url.hostname)) return null
  const first = url.pathname.split('/').filter(Boolean)[0] ?? ''
  const page = first === 'profile.php' ? (url.searchParams.get('id') ?? '') : first
  if (SKIP_FACEBOOK_PATHS.has(page.toLowerCase()) || !/^[A-Za-z0-9.-]{2,80}$/.test(page)) return null
  return `https://m.me/${page}`
}

/** `tel:+8801712345678` for a phone number as people type it; null when it is not a number. */
export function phoneLink(phone: string | null | undefined): string | null {
  if (!phone) return null
  const intl = waNumber(phone)
  if (intl) return `tel:+${intl}`
  const clean = cleanPhone(phone)
  return /^\+?\d{3,20}$/.test(clean) ? `tel:${clean}` : null
}

export function contactLinks(bootstrap: StorefrontBootstrap | undefined): ContactLinks {
  const number = waNumber(bootstrap?.store.whatsapp_number)
  const footer = bootstrap?.theme.footer
  return {
    whatsapp: number ? `https://wa.me/${number}` : null,
    messenger: messengerLink(footer?.social.facebook),
    call: phoneLink(footer?.contact.phone),
  }
}

const WA = /^https:\/\/wa\.me\/(\d+)/

/** The number and the pre-filled text of a wa.me link; null for other links. */
export function readWhatsApp(url: string | null): { number: string; text: string } | null {
  const match = url ? WA.exec(url) : null
  if (!match || !url) return null
  let text = ''
  try {
    text = new URL(url).searchParams.get('text') ?? ''
  } catch {
    text = ''
  }
  return { number: match[1] as string, text }
}

/** A wa.me link with an optional pre-filled message. */
export function whatsAppLink(number: string, text: string): string {
  return text.trim() === '' ? `https://wa.me/${number}` : waChatLink(number, text)
}

/* ----------------------------------------------------------------------------------------------
 * Sections of this page
 * -------------------------------------------------------------------------------------------- */

/** Same rule as the server (BuilderDocumentSchema::ANCHOR_PATTERN). */
export const ANCHOR = /^[a-z][a-z0-9-]{0,59}$/

function elementsOf(columns: readonly Column[]): Element[] {
  return columns.flatMap((column) => column.elements.flatMap((element) => (element.type === 'inner_row' ? [element, ...elementsOf((element as InnerRowElement).columns as Column[])] : [element])))
}

/** Sections that can take an anchor (a global section reference has no columns of its own here). */
export function pageSections(sections: readonly Section[]): Section[] {
  return sections.filter((section) => Array.isArray(section.columns))
}

/** The first section holding an order form; null when the page has none. */
export function orderFormSection(sections: readonly Section[]): Section | null {
  return sections.find((section) => elementsOf(section.columns).some((element) => element.type === 'order_form')) ?? null
}

/** What a section starts with, for people ("Eid offer"); null when it has no text. */
export function sectionText(section: Section): string | null {
  for (const element of elementsOf(section.columns)) {
    const props = element.props as Record<string, unknown>
    for (const key of ['text', 'title', 'label']) {
      const value = props[key]
      if (typeof value === 'string' && value.trim() !== '' && element.type !== 'text') return value.trim().slice(0, 40)
    }
  }
  return null
}

export function sectionAnchor(section: Section): string | null {
  const anchor = section.props?.anchor
  return typeof anchor === 'string' && ANCHOR.test(anchor) ? anchor : null
}

/**
 * A new anchor for a section: `preferred` ("order") or the slug of its text ("eid-offer"), else
 * `section-N`; made unique on the page (`-2`, `-3` …).
 */
export function newAnchor(sections: readonly Section[], section: Section, preferred?: string): string {
  const taken = new Set(sections.map(sectionAnchor).filter((a): a is string => a !== null))
  const slug = (sectionText(section) ?? '')
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '')
  const base = preferred ?? (ANCHOR.test(slug) ? slug : `section-${sections.indexOf(section) + 1}`)
  let anchor = base
  for (let n = 2; taken.has(anchor); n++) anchor = `${base}-${n}`
  return anchor
}

/** The content with one section's anchor set. */
export function withSectionAnchor(content: BuilderContent, sectionId: string, anchor: string): BuilderContent {
  return { ...content, sections: content.sections.map((section) => (section.id === sectionId ? { ...section, props: { ...section.props, anchor } } : section)) }
}
