/*
 * AI2a §1 "Write with AI" for one product / category / brand listing: the request to
 * POST /online-catalog/ai/write, the answer read into rows to review, and plain-word errors.
 * Nothing is saved by the server; the editor fills the form and staff save it as usual.
 */

import { useMutation } from '@tanstack/react-query'
import { ApiError, api } from '@/lib/api/client'
import type { CurrentUser } from '@/features/auth/types'
import { translate } from '@/i18n/use-i18n'

export type AiSubject = 'product' | 'category' | 'brand'
export type AiField = 'short_description' | 'description' | 'seo_title' | 'seo_description'
export type AiLanguage = 'en' | 'bn'
export type AiLanguageChoice = 'en' | 'bn' | 'both'
export type AiTone = 'friendly' | 'formal' | 'festive' | 'simple'
export type AiLength = 'short' | 'medium' | 'long'

export const AI_NOTES_MAX = 1000

/** The fields each subject can have written (the API's list). */
export const AI_FIELDS: Record<AiSubject, readonly AiField[]> = {
  product: ['short_description', 'description', 'seo_title', 'seo_description'],
  category: ['description', 'seo_title', 'seo_description'],
  brand: ['description', 'seo_title', 'seo_description'],
}

export const AI_LANGUAGES: Record<AiLanguageChoice, readonly AiLanguage[]> = { en: ['en'], bn: ['bn'], both: ['en', 'bn'] }

const TONE_VALUES: readonly AiTone[] = ['friendly', 'formal', 'festive', 'simple']
const LENGTH_VALUES: readonly AiLength[] = ['short', 'medium', 'long']

/** The tones with their words and hints in the current language. */
export const tones = (): { value: AiTone; label: string; hint: string }[] =>
  TONE_VALUES.map((value) => ({ value, label: translate(`onlineCatalog.ai.tone.${value}`), hint: translate(`onlineCatalog.ai.tone.${value}Hint`) }))

/** The lengths in the current language. */
export const lengths = (): { value: AiLength; label: string }[] => LENGTH_VALUES.map((value) => ({ value, label: translate(`onlineCatalog.ai.length.${value}`) }))

export type AiWriteInput = {
  subject: AiSubject
  id: string
  fields: AiField[]
  languages: AiLanguage[]
  tone: AiTone
  length: AiLength
  notes?: string
}

export type AiWriteAnswer = {
  /** `{<lang>: {<field>: text}}`; the description is HTML for products and categories, plain text for brands. */
  suggestions: Partial<Record<AiLanguage, Partial<Record<AiField, string>>>>
  /** What the AI would need to write better ("material", "care instructions"). */
  missingInfo: string[]
}

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)

/** Reads the answer leniently: unknown languages / fields and non-text values are dropped. */
export function normalizeAnswer(raw: unknown, input: Pick<AiWriteInput, 'fields' | 'languages'>): AiWriteAnswer {
  const data = isObj(raw) ? raw : {}
  const suggestions: AiWriteAnswer['suggestions'] = {}
  const all = isObj(data.suggestions) ? data.suggestions : {}
  for (const lang of input.languages) {
    const texts = all[lang]
    if (!isObj(texts)) continue
    const out: Partial<Record<AiField, string>> = {}
    for (const field of input.fields) {
      const value = texts[field] ?? (field === 'description' ? texts.description_html : undefined)
      if (typeof value === 'string' && value.trim() !== '') out[field] = value
    }
    suggestions[lang] = out
  }
  const missing = Array.isArray(data.missing_info) ? data.missing_info : []
  return {
    suggestions,
    missingInfo: missing.filter((m): m is string => typeof m === 'string' && m.trim() !== '').map((m) => m.trim()).slice(0, 5),
  }
}

export async function writeListingWithAi(input: AiWriteInput, signal?: AbortSignal): Promise<AiWriteAnswer> {
  const { notes, ...rest } = input
  const body: Omit<AiWriteInput, 'notes'> & { notes?: string } = notes?.trim() ? { ...rest, notes: notes.trim() } : rest
  const raw = (await api.post<unknown>('/online-catalog/ai/write', body, { signal })).data
  return normalizeAnswer(raw, input)
}

export function useListingAiWriteMutation() {
  return useMutation({
    mutationFn: ({ input, signal }: { input: AiWriteInput; signal?: AbortSignal }) => writeListingWithAi(input, signal),
  })
}

/** Write with AI is offered only when the session says AI is on for the organization. */
export function listingAiOn(me: CurrentUser | null | undefined): boolean {
  return (me?.ai_enabled ?? me?.organization?.ai_enabled) === true
}

export type AiWriteError = { title: string; message: string; /** Trying again won't help (AI off, allowance used). */ final: boolean }

/** Why the AI could not write, in plain words (`reason` of 422 AI_UNAVAILABLE and the other errors). */
type AiWriteErrorKey = 'off' | 'budget' | 'refused' | 'empty' | 'invalid' | 'down' | 'nothing' | 'notFound' | 'rate' | 'forbidden' | 'validation' | 'other'

const aiWriteError = (key: AiWriteErrorKey, final: boolean, message?: string): AiWriteError => ({
  title: translate(`onlineCatalog.aiError.${key}.title`),
  message: message || translate(`onlineCatalog.aiError.${key}.text`),
  final,
})

/** Why the AI could not write, in plain words in the current language (`reason` of 422 AI_UNAVAILABLE and the other errors). */
export function describeAiWriteError(error: unknown): AiWriteError {
  if (error instanceof ApiError) {
    if (error.code === 'AI_UNAVAILABLE') {
      switch (error.details?.reason) {
        case 'disabled':
          return aiWriteError('off', true)
        case 'budget_exceeded':
          return aiWriteError('budget', true)
        case 'refused':
          return aiWriteError('refused', false)
        case 'empty':
          return aiWriteError('empty', false)
        case 'invalid':
          return aiWriteError('invalid', false)
        default:
          return aiWriteError('down', false)
      }
    }
    if (error.code === 'NOTHING_TO_WRITE') return aiWriteError('nothing', false)
    if (error.status === 404) return aiWriteError('notFound', true)
    if (error.status === 429) return aiWriteError('rate', false)
    if (error.status === 403) return aiWriteError('forbidden', true)
    // The server's validation message is already in the user's language.
    if (error.code === 'VALIDATION_FAILED') return aiWriteError('validation', false, error.message)
  }
  return aiWriteError('other', false)
}

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Rich-text fields take HTML; a plain-text answer becomes paragraphs (the server normally sends HTML). */
export function asHtml(text: string): string {
  if (/^\s*</.test(text)) return text
  return text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br>')}</p>`)
    .join('')
}

/** Lines to show an HTML text in the review: paragraphs as they are, list items with a bullet. */
export function htmlLines(html: string): string[] {
  if (!/^\s*</.test(html)) return html.split(/\n+/).map((l) => l.trim()).filter(Boolean)
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const lines: string[] = []
  const walk = (node: Element) => {
    for (const child of Array.from(node.children)) {
      const tag = child.tagName.toLowerCase()
      if (tag === 'li') lines.push(`• ${child.textContent?.replace(/\s+/g, ' ').trim() ?? ''}`)
      else if (tag === 'ul' || tag === 'ol' || tag === 'div' || tag === 'section') walk(child)
      else {
        const text = child.textContent?.replace(/\s+/g, ' ').trim()
        if (text) lines.push(text)
      }
    }
  }
  walk(doc.body)
  if (lines.length === 0) {
    const text = doc.body.textContent?.replace(/\s+/g, ' ').trim()
    if (text) lines.push(text)
  }
  return lines.filter((l) => l !== '• ')
}

/** Whether a form value counts as empty (rich text "<p></p>" too). */
export function isBlank(value: string, html: boolean): boolean {
  return (html ? htmlLines(value).join('') : value).trim() === ''
}
