/*
 * AI2a Online store → AI help: plain helpers shared by the Drafts, Categories and Bundle ideas tabs
 * (labels, text limits, the plain-text editing of AI descriptions, confidence words, errors).
 */

import { ApiError } from '@/lib/api/client'
import type { CurrentUser } from '@/features/auth/types'
import { tones, lengths } from '@/features/online-catalog/ai-writer'
import { errorMessage } from '@/i18n/api-errors'
import { currentI18n, translate } from '@/i18n/use-i18n'

export type AiSubject = 'product' | 'category' | 'brand'
export type AiLanguage = 'en' | 'bn'
export type AiTone = 'friendly' | 'formal' | 'festive' | 'simple'
export type AiLength = 'short' | 'medium' | 'long'
export type MissingCriterion = 'description' | 'seo' | 'bangla'
export type Confidence = 'high' | 'medium' | 'low'

export const AI_HELP_PERMISSIONS = {
  view: 'online_catalog.view',
  manage: 'online_catalog.manage',
  /** Applying a category is also a product edit: the API needs online_catalog.manage AND products.manage. */
  applyCategory: 'products.manage',
} as const

/** Where the page lives in the admin app (the address bar shows /admin/storefront/ai). */
export const AI_HELP_PATH = '/storefront/ai'

/** Contract §2: at most 200 subjects in one run of AI drafts; §3: 20 products per suggestion call; §4: 3 products per bundle. */
export const MAX_BATCH_SUBJECTS = 200
export const MAX_CATEGORY_PRODUCTS = 20
export const MAX_BUNDLE_PRODUCTS = 3
export const MAX_NOTES = 1000
export const MAX_APPROVE_MANY = 100

/** AI is switched on for the organization. Only an explicit `true` shows the AI help page and buttons. */
export function aiSwitchedOn(me: CurrentUser | null | undefined): boolean {
  return (me?.ai_enabled ?? me?.organization?.ai_enabled) === true
}

export const SUBJECTS: readonly AiSubject[] = ['product', 'category', 'brand']

/** "Products" / "Product" in the current language. */
export const subjectLabel = (subject: AiSubject, one = false): string => translate(one ? `aiHelp.subjectOne.${subject}` : `aiHelp.subject.${subject}`)

/** Fields the AI can write for each kind of listing (contract §1). */
export const SUBJECT_FIELDS: Record<AiSubject, string[]> = {
  product: ['short_description', 'description', 'seo_title', 'seo_description'],
  category: ['description', 'seo_title', 'seo_description'],
  brand: ['description', 'seo_title', 'seo_description'],
}

const FIELD_KEYS = {
  short_description: 'aiHelp.field.short_description',
  description: 'aiHelp.field.description',
  description_html: 'aiHelp.field.description',
  seo_title: 'aiHelp.field.seo_title',
  seo_description: 'aiHelp.field.seo_description',
} as const

/** A field's name in the current language; a field from a newer server as its words. */
export function fieldLabel(field: string): string {
  const key = FIELD_KEYS[field as keyof typeof FIELD_KEYS]
  return key ? translate(key) : field.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase())
}

/** The longest text each field can hold (SaveProductListing / SaveCategoryListing / SaveBrandListing). */
export function fieldLimit(subject: AiSubject, field: string): number | null {
  if (field === 'seo_title') return 70
  if (field === 'seo_description') return 160
  if (field === 'short_description') return 500
  if ((field === 'description' || field === 'description_html') && subject === 'brand') return 1000
  return null
}

/** "English" / "Bangla" in the current language. */
export const languageLabel = (language: AiLanguage): string => translate(`aiHelp.language.${language}`)

export const LANGUAGE_CHOICES: { value: 'en' | 'bn' | 'both'; languages: AiLanguage[] }[] = [
  { value: 'en', languages: ['en'] },
  { value: 'bn', languages: ['bn'] },
  { value: 'both', languages: ['en', 'bn'] },
]

/** A language choice's words in the current language. */
export const languageChoiceLabel = (choice: 'en' | 'bn' | 'both'): string =>
  translate(choice === 'en' ? 'aiHelp.language.en' : choice === 'bn' ? 'aiHelp.language.choiceBn' : 'aiHelp.language.both')

/** The tones and lengths of "Write with AI", in the current language. */
export const toneOptions = (): { value: AiTone; label: string }[] => tones().map(({ value, label }) => ({ value, label }))
export const lengthOptions = (): { value: AiLength; label: string }[] => lengths()

export const MISSING_CHOICES: readonly MissingCriterion[] = ['description', 'seo', 'bangla']

/** Confidence as a word and a hint in the current language. */
export function confidenceWords(confidence: Confidence): { label: string; hint: string } {
  return { label: translate(`aiHelp.confidence.${confidence}`), hint: translate(`aiHelp.confidence.${confidence}Hint`) }
}

/** "19 Nov 2026" (Bangla: the month in Bangla, Latin digits); `options` adds to day, month and year. */
export function formatShortDate(date: Date, options: Intl.DateTimeFormatOptions): string {
  const bangla = currentI18n().locale === 'bn'
  return new Intl.DateTimeFormat(bangla ? 'bn-BD' : 'en-GB', { ...options, ...(bangla ? { numberingSystem: 'latn' } : {}) }).format(date)
}

// ---------------------------------------------------------------- description text

const HTML_BLOCK = /<(p|ul|ol|li|br|h[1-6]|div|strong|em)\b/i

/** The server writes descriptions as simple HTML (paragraphs and bullet lists). */
export function looksLikeHtml(text: string): boolean {
  return HTML_BLOCK.test(text)
}

const clean = (text: string) => text.replace(/\s+/g, ' ').trim()

/**
 * Simple HTML → plain text for reading and editing: paragraphs separated by a blank line, list
 * items as "- item" lines. Nothing from the HTML is rendered; it is only parsed.
 */
export function htmlToPlain(html: string): string {
  if (!looksLikeHtml(html)) return html
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html')
  const blocks: string[] = []
  const walk = (parent: Element) => {
    let loose = ''
    const flush = () => {
      if (clean(loose)) blocks.push(clean(loose))
      loose = ''
    }
    parent.childNodes.forEach((node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        loose += node.textContent ?? ''
        return
      }
      if (!(node instanceof Element)) return
      const tag = node.tagName.toLowerCase()
      if (tag === 'ul' || tag === 'ol') {
        flush()
        const items = Array.from(node.querySelectorAll(':scope > li')).map((li) => `- ${clean(li.textContent ?? '')}`).filter((line) => line !== '- ')
        if (items.length) blocks.push(items.join('\n'))
      } else if (tag === 'p' || /^h[1-6]$/.test(tag)) {
        flush()
        if (clean(node.textContent ?? '')) blocks.push(clean(node.textContent ?? ''))
      } else if (tag === 'div') {
        flush()
        walk(node)
      } else if (tag === 'br') {
        flush()
      } else {
        loose += node.textContent ?? ''
      }
    })
    flush()
  }
  walk(doc.body)
  return blocks.join('\n\n')
}

// ---------------------------------------------------------------- errors

export type AiHelpError = { title: string; message: string }

/** Why the AI could not help, in plain words (the `reason` of a 422 AI_UNAVAILABLE). */
export function aiReasonText(reason: unknown): string {
  switch (reason) {
    case 'disabled':
      return translate('aiHelp.reason.disabled')
    case 'budget_exceeded':
      return translate('aiHelp.reason.budget')
    case 'refused':
      return translate('aiHelp.reason.refused')
    case 'empty':
    case 'invalid':
      return translate('aiHelp.reason.invalid')
    default:
      return translate('aiHelp.reason.down')
  }
}

type ErrorKey = 'batchTooLarge' | 'batchRunning' | 'batchNotRunning' | 'nothing' | 'notPending' | 'stale' | 'noCategories' | 'productNotFound' | 'tooManyPicks' | 'tooManyCategories' | 'rate' | 'forbidden' | 'notFound'

const helpError = (key: ErrorKey, vars?: Record<string, string>): AiHelpError => ({ title: translate(`aiHelp.error.${key}.title`), message: translate(`aiHelp.error.${key}.text`, vars) })

/** Why the AI help could not do it, in plain words in the current language. */
export function describeAiHelpError(error: unknown): AiHelpError {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'AI_UNAVAILABLE': {
        const reason = error.details?.reason
        return { title: translate(reason === 'disabled' ? 'aiHelp.error.off' : reason === 'budget_exceeded' ? 'aiHelp.error.budget' : 'aiHelp.error.couldNot'), message: aiReasonText(reason) }
      }
      case 'AI_BUDGET_EXCEEDED':
        return { title: translate('aiHelp.error.budget'), message: aiReasonText('budget_exceeded') }
      case 'BATCH_TOO_LARGE':
        return helpError('batchTooLarge', { limit: String(error.details?.limit ?? MAX_BATCH_SUBJECTS) })
      case 'BATCH_RUNNING':
        return helpError('batchRunning')
      case 'BATCH_NOT_RUNNING':
        return helpError('batchNotRunning')
      case 'NOTHING_TO_WRITE':
        return helpError('nothing')
      case 'DRAFT_NOT_PENDING':
        return helpError('notPending')
      case 'DRAFT_STALE':
        return helpError('stale')
      case 'NO_CATEGORIES':
        return helpError('noCategories')
      case 'PRODUCT_NOT_FOUND':
        return helpError('productNotFound')
      case 'TOO_MANY_PICKS': {
        const room = error.details?.room
        const more = typeof room === 'number' ? (room === 0 ? translate('aiHelp.error.tooManyPicks.full') : translate('aiHelp.error.tooManyPicks.room', { room: String(room) })) : translate('aiHelp.error.tooManyPicks.fewer')
        const info = helpError('tooManyPicks', { limit: String(error.details?.limit ?? 12) })
        return { title: info.title, message: `${info.message} ${more}` }
      }
      case 'TOO_MANY_CATEGORIES':
        return helpError('tooManyCategories', { limit: String(error.details?.limit ?? 400) })
      case 'VALIDATION_FAILED': {
        // Field messages already come back in the user's language.
        const first = Object.values(error.fieldErrors)[0]?.[0]
        return { title: translate('aiHelp.error.validation.title'), message: first ?? error.message }
      }
    }
    if (error.status === 429) return helpError('rate')
    if (error.status === 403) return helpError('forbidden')
    if (error.status === 404) return helpError('notFound')
    return { title: translate('aiHelp.error.other.title'), message: errorMessage(error) || translate('aiHelp.error.other.text') }
  }
  return { title: translate('aiHelp.error.other.title'), message: error instanceof Error ? error.message : translate('aiHelp.error.other.text') }
}

/** Why a draft could not be written (draft.error). */
export function draftErrorText(error: string | null): string {
  switch (error) {
    case 'disabled':
    case 'unavailable':
    case 'refused':
    case 'empty':
    case 'invalid':
      return aiReasonText(error)
    case 'not_found':
      return translate('aiHelp.draftError.notFound')
    default:
      return translate('aiHelp.draftError.other')
  }
}

/** Why approve-many left a draft out (skipped[].reason). */
export function approveSkipText(reason: string): string {
  switch (reason) {
    case 'stale':
      return translate('aiHelp.approveSkip.stale')
    case 'not_pending':
      return translate('aiHelp.approveSkip.notPending')
    case 'failed':
      return translate('aiHelp.approveSkip.failed')
    case 'not_found':
      return translate('aiHelp.approveSkip.notFound')
    default:
      return translate('aiHelp.approveSkip.other')
  }
}

/** Why a category was not applied (apply → skipped[].reason). */
export function skipReasonText(reason: string): string {
  switch (reason) {
    case 'unchanged':
      return translate('aiHelp.applySkip.unchanged')
    case 'product_not_found':
      return translate('aiHelp.applySkip.productNotFound')
    case 'category_not_found':
      return translate('aiHelp.applySkip.categoryNotFound')
    default:
      return translate('aiHelp.applySkip.other')
  }
}
