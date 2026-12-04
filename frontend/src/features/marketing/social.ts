import { storePathProblem } from '@/features/marketing/marketing'
import {
  SOCIAL_TARGETS,
  type CaptionFallbackReason,
  type SocialPost,
  type SocialPostInput,
  type SocialPostMedia,
  type SocialPostResult,
  type SocialPostStatus,
  type SocialTarget,
} from '@/features/marketing/social-api'
import { fromZonedInput, toZonedInput } from '@/features/promotions/zoned-time'
import { errorMessage } from '@/i18n/api-errors'
import type { AdminMessageKey } from '@/i18n/types'
import { translate } from '@/i18n/use-i18n'
import { ApiError } from '@/lib/api/client'

/** P2b: plain-language rules and words for posting to Facebook and Instagram. */

export const CAPTION_MAX = 2200
export const MAX_PHOTOS = 10
export const INSTAGRAM_MAX_HASHTAGS = 30

export const TARGET_LABELS: Record<SocialTarget, string> = { facebook: 'Facebook', instagram: 'Instagram' }

type BadgeVariant = 'outline' | 'info' | 'warning' | 'success' | 'destructive' | 'soft'

export const POST_STATUS: Record<SocialPostStatus, { label: AdminMessageKey; variant: BadgeVariant }> = {
  draft: { label: 'marketing.social.status.draft', variant: 'outline' },
  scheduled: { label: 'marketing.social.status.scheduled', variant: 'info' },
  publishing: { label: 'marketing.social.status.publishing', variant: 'soft' },
  published: { label: 'marketing.social.status.published', variant: 'success' },
  partially_published: { label: 'marketing.social.status.partially_published', variant: 'warning' },
  failed: { label: 'marketing.social.status.failed', variant: 'destructive' },
}

/** Status filter of the post list ("" = every post). */
export const POST_FILTERS: { value: SocialPostStatus | ''; label: AdminMessageKey }[] = [
  { value: '', label: 'marketing.social.filter.all' },
  { value: 'scheduled', label: 'marketing.social.status.scheduled' },
  { value: 'draft', label: 'marketing.social.filter.draft' },
  { value: 'published', label: 'marketing.social.status.published' },
  { value: 'partially_published', label: 'marketing.social.status.partially_published' },
  { value: 'failed', label: 'marketing.social.status.failed' },
]

/** "Facebook", "Facebook and Instagram". */
export function targetList(targets: readonly SocialTarget[]): string {
  const labels = targets.map((t) => TARGET_LABELS[t])
  const last = labels.pop()
  if (last === undefined) return ''
  return labels.length ? translate('marketing.social.both', { first: labels.join(', '), last }) : last
}

/** Characters as Facebook and Instagram count them: an emoji is one, so is each Bangla letter or sign. */
export function captionLength(text: string): number {
  return Array.from(text).length
}

/** #hashtags in a caption, in any script (#ঈদ_অফার counts); "page#top" does not. */
export function hashtagCount(text: string): number {
  return text.match(/(?:^|[^\p{L}\p{M}\p{N}_&/#])#[\p{L}\p{M}\p{N}_]+/gu)?.length ?? 0
}

/** A photo chosen for a post. */
export type PickedPhoto = { id: string; url: string; kind: SocialPostMedia['kind']; name?: string }

/** The order the server posts them in: product photos first, then library images (each in picking order). */
export function postingOrder<T extends { kind: SocialPostMedia['kind'] }>(photos: readonly T[]): T[] {
  return [...photos.filter((p) => p.kind === 'product_image'), ...photos.filter((p) => p.kind === 'media')]
}

export type PostDraft = {
  productId: string | null
  photos: PickedPhoto[]
  caption: string
  /** Store path typed by the user ("" = the product's page, or no link without a product). */
  linkUrl: string
  campaignId: string | null
  targets: SocialTarget[]
  when: 'now' | 'schedule'
  /** datetime-local value in the organization's time zone. */
  scheduledAt: string
}

export type DraftField = 'photos' | 'caption' | 'link' | 'targets' | 'scheduled_at'
export type DraftProblems = Partial<Record<DraftField, string>>

/** What to do on submit: keep a draft, schedule it, or post it now. */
export type SubmitIntent = 'draft' | 'schedule' | 'now'

const YEAR_MS = 366 * 24 * 60 * 60 * 1000

/**
 * The server's rules, checked before sending. Drafts only need a caption and a target; posting
 * and scheduling add the Instagram rules (a photo, at most 30 hashtags) and a future time.
 */
export function draftProblems(
  draft: PostDraft,
  intent: SubmitIntent,
  context: { instagramLinked: boolean; timeZone?: string; now?: Date },
): DraftProblems {
  const problems: DraftProblems = {}
  const length = captionLength(draft.caption)
  const instagram = draft.targets.includes('instagram')
  const going = intent !== 'draft'

  if (draft.caption.trim() === '') problems.caption = translate('marketing.social.problem.caption')
  else if (length > CAPTION_MAX) problems.caption = translate('marketing.social.problem.captionLong', { max: CAPTION_MAX.toLocaleString('en-US'), now: length.toLocaleString('en-US') })
  else if (going && instagram && hashtagCount(draft.caption) > INSTAGRAM_MAX_HASHTAGS) {
    problems.caption = translate('marketing.social.problem.hashtags', { max: String(INSTAGRAM_MAX_HASHTAGS), now: String(hashtagCount(draft.caption)) })
  }

  if (draft.targets.length === 0) problems.targets = translate('marketing.social.problem.targets')
  else if (going && instagram && !context.instagramLinked) problems.targets = translate('marketing.social.problem.noInstagram')

  if (draft.photos.length > MAX_PHOTOS) problems.photos = translate('marketing.social.problem.tooManyPhotos', { max: String(MAX_PHOTOS) })
  else if (going && instagram && draft.photos.length === 0) problems.photos = translate('marketing.social.problem.photoNeeded')

  const link = draft.linkUrl.trim()
  if (link !== '') {
    const problem = storePathProblem(link)
    if (problem) problems.link = problem
  }

  if (intent === 'schedule') {
    const at = fromZonedInput(draft.scheduledAt, context.timeZone)
    const now = (context.now ?? new Date()).getTime()
    if (!at) problems.scheduled_at = translate('marketing.social.problem.when')
    else if (new Date(at).getTime() <= now) problems.scheduled_at = translate('marketing.social.problem.future')
    else if (new Date(at).getTime() > now + YEAR_MS) problems.scheduled_at = translate('marketing.social.problem.withinYear')
  }
  return problems
}

/** The API body for a draft: photos in posting order, trimmed texts, the time with its offset. */
export function draftToInput(draft: PostDraft, intent: SubmitIntent, timeZone: string | undefined): SocialPostInput {
  const ordered = postingOrder(draft.photos)
  return {
    caption: draft.caption.trim(),
    targets: SOCIAL_TARGETS.filter((t) => draft.targets.includes(t)),
    image_ids: ordered.filter((p) => p.kind === 'product_image').map((p) => p.id),
    media_ids: ordered.filter((p) => p.kind === 'media').map((p) => p.id),
    link_url: draft.linkUrl.trim() || null,
    product_id: draft.productId,
    campaign_id: draft.campaignId,
    scheduled_at: intent === 'schedule' ? fromZonedInput(draft.scheduledAt, timeZone) : null,
  }
}

/** A post as the composer edits it (null = a new post for the connected account). */
export function postToDraft(post: SocialPost | null, instagramLinked: boolean, timeZone: string | undefined): PostDraft {
  return {
    productId: post?.product?.id ?? null,
    photos: (post?.media ?? []).map((m) => ({ id: m.id, url: m.url, kind: m.kind })),
    caption: post?.caption ?? '',
    linkUrl: post?.link_url ?? '',
    campaignId: post?.campaign?.id ?? null,
    targets: post ? [...post.targets] : instagramLinked ? ['facebook', 'instagram'] : ['facebook'],
    when: post?.status === 'scheduled' ? 'schedule' : 'now',
    scheduledAt: toZonedInput(post?.scheduled_at, timeZone),
  }
}

/** Refusals of schedule / publish / retry (422 codes) in plain words: `marketing.social.error.<CODE>`. */
const POST_ERRORS = ['SOCIAL_NOT_CONNECTED', 'INSTAGRAM_NOT_CONNECTED', 'INSTAGRAM_IMAGE_REQUIRED', 'INSTAGRAM_TOO_MANY_HASHTAGS', 'MEDIA_NOT_PUBLIC', 'INSTAGRAM_JPEG_ONLY', 'INVALID_STATUS_TRANSITION'] as const
type PostErrorCode = (typeof POST_ERRORS)[number]
const isPostError = (code: string): code is PostErrorCode => (POST_ERRORS as readonly string[]).includes(code)

/** A failed request about a post, in plain words (known codes mapped, else the server's message). */
export function postErrorText(error: unknown): string {
  if (error instanceof ApiError) {
    // e.g. image_ids: "A photo of this post was deleted…" when publishing from the list.
    const field = error.code === 'VALIDATION_FAILED' ? Object.values(error.fieldErrors)[0]?.[0] : undefined
    return field ?? (isPostError(error.code) ? translate(`marketing.social.error.${error.code}`, { max: String(INSTAGRAM_MAX_HASHTAGS) }) : errorMessage(error))
  }
  return errorMessage(error)
}

/** Why one network did not take the post (results[].error.code): `marketing.social.result.<CODE>`. */
const RESULT_ERRORS = [
  'TOKEN_EXPIRED', 'PERMISSION_MISSING', 'RATE_LIMITED', 'MEDIA_NOT_PUBLIC', 'MEDIA_REJECTED', 'SPAM_BLOCKED', 'NOT_CONNECTED', 'NETWORK_ERROR', 'GRAPH_ERROR',
  'PUBLISH_INTERRUPTED', 'SANDBOX_FAILURE', 'MEDIA_MISSING',
] as const
type ResultErrorCode = (typeof RESULT_ERRORS)[number]
const isResultError = (code: string): code is ResultErrorCode => (RESULT_ERRORS as readonly string[]).includes(code)

/** Plain words for a network's failure, with the server's detail where the code alone says little. */
export function resultErrorText(error: SocialPostResult['error']): string {
  if (!error) return translate('marketing.social.notPosted')
  if (!isResultError(error.code)) return error.message || translate('marketing.social.notPosted')
  const mapped = translate(`marketing.social.result.${error.code}`)
  if (error.code === 'GRAPH_ERROR' && error.message && error.message !== mapped) return `${mapped} ${error.message}`
  return mapped
}

/** `?error=` codes of the Facebook connection (callback or connect): `marketing.social.connect.<code>`. */
const CONNECT_ERRORS = ['session_expired', 'state_invalid', 'access_denied', 'app_not_configured', 'token_exchange_failed', 'no_pages', 'graph_error'] as const
type ConnectErrorCode = (typeof CONNECT_ERRORS)[number]

export function connectErrorText(code: string): string {
  return (CONNECT_ERRORS as readonly string[]).includes(code) ? translate(`marketing.social.connect.${code as ConnectErrorCode}`) : translate('marketing.social.connect.failed')
}

/** Why the suggestions are ready-made ones (source "template"). */
export function captionSourceNote(source: 'ai' | 'template', reason: CaptionFallbackReason | null): string {
  if (source === 'ai') return translate('marketing.social.source.ai')
  switch (reason) {
    case 'disabled':
      return translate('marketing.social.source.disabled')
    case 'budget_exceeded':
      return translate('marketing.social.source.budget')
    case 'unavailable':
    case 'invalid_output':
      return translate('marketing.social.source.unavailable')
    default:
      return translate('marketing.social.source.template')
  }
}

/** The toast after a post settles (null while it is still posting or not posted). */
export function outcomeMessage(post: SocialPost): { kind: 'success' | 'warning' | 'error'; text: string } | null {
  // `sandbox` is only set on published targets.
  const practice = post.results.some((r) => r.status === 'published' && r.sandbox)
  const failed = post.results.filter((r) => r.status === 'failed')
  const posted = post.results.filter((r) => r.status === 'published').map((r) => r.target)
  const firstError = failed[0] ? resultErrorText(failed[0].error) : translate('marketing.social.notPosted')

  if (post.status === 'published') {
    return { kind: 'success', text: translate(practice ? 'marketing.social.outcome.postedPractice' : 'marketing.social.outcome.posted', { targets: targetList(posted.length ? posted : post.targets) }) }
  }
  if (post.status === 'partially_published') {
    const vars = { targets: targetList(posted), failed: targetList(failed.map((r) => r.target)), error: firstError }
    return { kind: 'warning', text: translate(practice ? 'marketing.social.outcome.partialPractice' : 'marketing.social.outcome.partial', vars) }
  }
  if (post.status === 'failed') return { kind: 'error', text: translate('marketing.social.outcome.failed', { error: firstError }) }
  return null
}

/** The visible status of one network's result (a pending one while the post is scheduled says "Waiting"). */
export function resultLabel(result: SocialPostResult, postStatus: SocialPostStatus): string {
  switch (result.status) {
    case 'published':
      return translate('marketing.social.result.posted')
    case 'failed':
      return translate('marketing.social.result.notPosted')
    case 'publishing':
      return translate('marketing.social.result.posting')
    default:
      return translate(postStatus === 'scheduled' ? 'marketing.social.result.waiting' : postStatus === 'publishing' ? 'marketing.social.result.posting' : 'marketing.social.result.notYet')
  }
}
