/*
 * CE3: AI help in the page and blog editors, through POST /cms/ai/texts. Nothing is saved by the
 * server: the editor shows the answer, staff choose to use it, then save the page as usual.
 */

import { useMutation } from '@tanstack/react-query'
import { ApiError, api } from '@/lib/api/client'
import { describeAiWriteError, listingAiOn, type AiWriteError } from '@/features/online-catalog/ai-writer'
import type { CurrentUser } from '@/features/auth/types'
import { translate } from '@/i18n/use-i18n'

export type ContentAiTone = 'friendly' | 'formal' | 'simple'
export type ContentAiLength = 'short' | 'medium' | 'long'
export type ContentAiLanguage = 'en' | 'bn'

export const CONTENT_AI_TONES: readonly ContentAiTone[] = ['friendly', 'formal', 'simple']
export const CONTENT_AI_LENGTHS: readonly ContentAiLength[] = ['short', 'medium', 'long']
export const CONTENT_AI_BRIEF_MAX = 1000

/** The plain fields the server translates (with the rich text as `html`). */
export const TRANSLATABLE_FIELDS = ['title', 'excerpt', 'seo_title', 'seo_description'] as const
export type TranslatableField = (typeof TRANSLATABLE_FIELDS)[number]

export type ContentAiInput =
  | { task: 'write'; language: ContentAiLanguage; title?: string; brief?: string; tone: ContentAiTone; length: ContentAiLength }
  | { task: 'improve'; language: ContentAiLanguage; html: string; tone: ContentAiTone }
  | ({ task: 'translate'; html?: string } & Partial<Record<TranslatableField, string>>)

/** write / improve: `html`; translate: the Bangla of each field sent (null when it came back empty). */
export type ContentAiAnswer = Partial<Record<'html' | TranslatableField, string | null>>

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)

export function normalizeContentAnswer(raw: unknown): ContentAiAnswer {
  const data = isObj(raw) ? raw : {}
  const answer: ContentAiAnswer = {}
  for (const key of ['html', ...TRANSLATABLE_FIELDS] as const) {
    const value = data[key]
    if (typeof value === 'string' && value.trim() !== '') answer[key] = value
  }
  return answer
}

export function useContentAiMutation() {
  return useMutation({
    mutationFn: async ({ input, signal }: { input: ContentAiInput; signal?: AbortSignal }) =>
      normalizeContentAnswer((await api.post<unknown>('/cms/ai/texts', input, { signal })).data),
  })
}

/** Offered only when AI is on for the organization (the server checks again, and the cms.manage permission). */
export const contentAiOn = (me: CurrentUser | null | undefined): boolean => listingAiOn(me)

/** Why the AI could not help, in plain words in the current language. */
export function describeContentAiError(error: unknown): AiWriteError {
  if (error instanceof ApiError && (error.code === 'NOTHING_TO_WRITE' || error.code === 'TEXT_TOO_LONG_FOR_AI')) {
    const key = error.code === 'NOTHING_TO_WRITE' ? 'nothing' : 'tooLong'
    return { title: translate(`content.ai.error.${key}.title`), message: translate(`content.ai.error.${key}.text`), final: false }
  }
  return describeAiWriteError(error)
}
