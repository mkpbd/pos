import type { ProductQuestion, QuestionListParams, QuestionStatus } from '@/features/reviews/questions-api'
import { translate } from '@/i18n/use-i18n'

type BadgeVariant = 'warning' | 'success' | 'destructive' | 'outline' | 'info'

/** The longest answer the API takes. */
export const ANSWER_MAX = 2000

/** A row's state as the owner reads it; a waiting question may already have a saved answer. */
export function questionStatusBadge(question: Pick<ProductQuestion, 'status' | 'answer'>): { label: string; variant: BadgeVariant } {
  switch (question.status) {
    case 'pending':
      return question.answer ? { label: translate('reviews.q.status.answerUnpublished'), variant: 'info' } : { label: translate('reviews.q.status.new'), variant: 'warning' }
    case 'published':
      return { label: translate('reviews.q.status.published'), variant: 'success' }
    case 'rejected':
      return { label: translate('reviews.status.rejected'), variant: 'destructive' }
    default:
      // A status from a newer server still renders, just unstyled.
      return { label: String(question.status), variant: 'outline' }
  }
}

/** Status tabs, the waiting queue first; "all" sends no status filter. */
export const QUESTION_TABS = ['pending', 'published', 'rejected', 'all'] as const
export type QuestionTab = (typeof QUESTION_TABS)[number]

const QUESTION_TAB_KEYS = { pending: 'reviews.q.tab.pending', published: 'reviews.q.status.published', rejected: 'reviews.status.rejected', all: 'reviews.tab.all' } as const

/** A status tab's name in the current language. */
export const questionTabLabel = (tab: QuestionTab): string => translate(QUESTION_TAB_KEYS[tab])

/** The empty list's title for a tab, in the current language. */
export const emptyQuestionTitle = (tab: QuestionTab): string => translate(`reviews.q.empty.${tab}`)

export type QuestionFilters = { page: number; tab: QuestionTab; search: string; product: string | null }

/** Product ids are UUIDs; anything else in the address is ignored. */
const PRODUCT_ID = /^[0-9A-Za-z-]{1,64}$/

/** Filters live in the address, so the bell's link (`?status=pending`) and reloads keep them. */
export function questionFiltersFromSearchParams(params: URLSearchParams): QuestionFilters {
  const tab = params.get('status')
  const page = Number(params.get('page'))
  const product = params.get('product')
  return {
    page: Number.isInteger(page) && page > 0 ? page : 1,
    // No status in the address = the default "To answer" tab; "all" is explicit.
    tab: tab && (QUESTION_TABS as readonly string[]).includes(tab) ? (tab as QuestionTab) : 'pending',
    search: params.get('search') ?? '',
    product: product && PRODUCT_ID.test(product) ? product : null,
  }
}

export function questionFiltersToSearchParams(filters: QuestionFilters): URLSearchParams {
  const params = new URLSearchParams()
  if (filters.tab !== 'pending') params.set('status', filters.tab)
  if (filters.product) params.set('product', filters.product)
  if (filters.search) params.set('search', filters.search)
  if (filters.page > 1) params.set('page', String(filters.page))
  return params
}

/** GET /reviews/questions query for the filters; `search` is the debounced, trimmed term. */
export function questionListParams(filters: QuestionFilters, search: string): QuestionListParams {
  const params: QuestionListParams = { page: filters.page }
  if (filters.tab !== 'all') params.status = filters.tab as QuestionStatus
  if (filters.product) params.product = filters.product
  if (search) params.search = search
  return params
}

/** True when the store shows the question in Bangla (the shopper asked in that language). */
export function askedInBangla(question: Pick<ProductQuestion, 'locale'>): boolean {
  return question.locale.toLowerCase().startsWith('bn')
}
