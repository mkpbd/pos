/*
 * B9 AI writer request (contract §2): POST /storefront/builder/ai/write and plain-language
 * explanations of why it could not write (AI off, budget, rate limit, failure).
 */

import { useQueryClient } from '@tanstack/react-query'
import { authKeys } from '@/features/auth/api'
import type { CurrentUser } from '@/features/auth/types'
import { errorMessage } from '@/i18n/api-errors'
import { translate } from '@/i18n/use-i18n'
import { ApiError, api } from '@/lib/api/client'
import type { AiAnswer, AiLanguage, AiMode, AiTone } from './ai-writer-model'

export type AiWriteInput = {
  mode: AiMode
  document_id: string
  node_id: string
  type?: string
  instruction: string
  language: AiLanguage
  tone: AiTone
  /** Element: `{<field key>: text}`; section: `{<element id>: {<field key>: text}}` (unsaved texts win over the saved draft). */
  current: Record<string, string> | Record<string, Record<string, string>>
  /** B24b (translate): only the texts in `current` (the page-wide translate sends those without Bangla). */
  only_current?: boolean
}

/** The answer: where the texts go (`translations.bn` whenever the language is Bangla) and the texts. */
export type AiWriteResult = AiAnswer & { target: 'base' | 'translations.bn'; source: 'ai' }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const textsOf = (v: unknown): Record<string, string> => (isObj(v) ? (Object.fromEntries(Object.entries(v).filter(([, t]) => typeof t === 'string')) as Record<string, string>) : {})

export async function writeWithAi(input: AiWriteInput, signal?: AbortSignal): Promise<AiWriteResult> {
  const body: unknown = (await api.post<unknown>('/storefront/builder/ai/write', input, { signal })).data
  const data = isObj(body) ? body : {}
  const elements = isObj(data.elements) ? Object.fromEntries(Object.entries(data.elements).map(([id, texts]) => [id, textsOf(texts)])) : {}
  return {
    source: 'ai',
    target: data.target === 'translations.bn' || (data.target === undefined && input.language === 'bn') ? 'translations.bn' : 'base',
    texts: textsOf(data.texts),
    elements,
  }
}

/** Whether AI is switched on (session flag; unknown counts as on: the server decides). B24b: shared with the page check's "Translate with AI". */
export function useAiSwitch(): boolean {
  const queryClient = useQueryClient()
  const me = queryClient.getQueryData<CurrentUser | null>(authKeys.me)
  const flag = me?.ai_enabled ?? me?.organization?.ai_enabled
  return flag !== false
}

/** Why AI writing is not available, in plain words (the `reason` of a 422 AI_UNAVAILABLE). */
export function aiOffReason(reason: unknown): string {
  switch (reason) {
    case 'disabled':
      return translate('builderInspector.ai.off.disabled')
    case 'budget_exceeded':
      return translate('builderInspector.ai.off.budget')
    case 'refused':
      return translate('builderInspector.ai.off.refused')
    default:
      return translate('builderInspector.ai.off.noAnswer')
  }
}

export type AiWriteError = { title: string; message: string; off: boolean }

export function describeWriteError(error: unknown): AiWriteError {
  if (error instanceof ApiError) {
    if (error.code === 'AI_UNAVAILABLE') {
      const reason = error.details?.reason
      const off = reason === 'disabled'
      return { title: translate(off ? 'builderInspector.ai.err.offTitle' : 'builderInspector.ai.err.failed'), message: aiOffReason(reason), off }
    }
    if (error.code === 'AI_BUDGET_EXCEEDED') return { title: translate('builderInspector.ai.err.budgetTitle'), message: aiOffReason('budget_exceeded'), off: false }
    if (error.code === 'NODE_NOT_FOUND') return { title: translate('builderInspector.ai.err.notSavedTitle'), message: translate('builderInspector.ai.err.notSaved'), off: false }
    if (error.code === 'NO_TEXT_FIELDS') return { title: translate('builderInspector.ai.err.nothingTitle'), message: translate('builderInspector.ai.err.nothing'), off: false }
    if (error.code === 'TOO_MANY_FIELDS') return { title: translate('builderInspector.ai.err.tooManyTitle'), message: translate('builderInspector.ai.err.tooMany', { limit: String(error.details?.limit ?? 40) }), off: false }
    if (error.status === 429) return { title: translate('builderInspector.ai.err.rateTitle'), message: translate('builderInspector.ai.err.rate'), off: false }
    if (error.status === 403) return { title: translate('builderInspector.ai.err.forbiddenTitle'), message: translate('builderInspector.ai.err.forbidden'), off: false }
    if (error.status === 422) return { title: translate('builderInspector.ai.err.failed'), message: error.message ? errorMessage(error) : translate('builderInspector.ai.err.check'), off: false }
  }
  return { title: translate('builderInspector.ai.err.failed'), message: translate('builderInspector.ai.err.generic'), off: false }
}
