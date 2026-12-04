import type { Promotion, PromotionChannel, PromotionInput, PromotionScope, PromotionState, PromotionTarget, PromotionTrigger, PromotionType } from '@/features/promotions/api'
import { fromZonedInput, toZonedInput } from '@/features/promotions/zoned-time'
import { readBn, toTranslationsInput, validateBn, type BnValues, type TranslationsMap } from '@/features/translations/translations'
import { errorMessage } from '@/i18n/api-errors'
import { currentI18n, translate } from '@/i18n/use-i18n'
import { ApiError } from '@/lib/api/client'
import { compareDecimal, isZeroDecimal, MONEY_PATTERN, trimDecimal } from '@/lib/money'

type BadgeVariant = 'success' | 'info' | 'warning' | 'outline'

/** Labels are read in the current language. */
const badge = (state: PromotionState, variant: BadgeVariant) => ({ get label() { return translate(`promotions.state.${state}`) }, variant })

export const STATE_BADGES: Record<PromotionState, { label: string; variant: BadgeVariant }> = {
  active: badge('active', 'success'),
  scheduled: badge('scheduled', 'info'),
  expired: badge('expired', 'warning'),
  inactive: badge('inactive', 'outline'),
}

/** Unknown states from a newer server still render, just unstyled. */
export function stateBadge(state: string): { label: string; variant: BadgeVariant } {
  return STATE_BADGES[state as PromotionState] ?? { label: state, variant: 'outline' }
}

export const TYPE_LABELS: Record<PromotionType, string> = {
  get percent() { return translate('promotions.type.percent') },
  get fixed() { return translate('promotions.type.fixed') },
  get free_shipping() { return translate('promotions.type.free_shipping') },
}

export const SCOPE_LABELS: Record<PromotionScope, string> = {
  get order() { return translate('promotions.scope.order') },
  get products() { return translate('promotions.scope.products') },
  get categories() { return translate('promotions.scope.categories') },
  get brands() { return translate('promotions.scope.brands') },
}

export const TRIGGER_LABELS: Record<PromotionTrigger, string> = {
  get automatic() { return translate('promotions.trigger.automatic') },
  get coupon() { return translate('promotions.trigger.coupon') },
}

/** POS1a: "Where it applies". */
export const CHANNEL_LABELS: Record<PromotionChannel, string> = {
  get online() { return translate('promotions.channel.online') },
  get till() { return translate('promotions.channel.till') },
}

/** A promotion's channels; servers before POS1a send none (online only). */
export function channelsOf(p: { channels?: PromotionChannel[] }): PromotionChannel[] {
  return p.channels?.length ? p.channels : ['online']
}

/** The rule shoppers' prices follow (mirrors the server's PromotionEngine), in the current language. */
export const applicationRule = () => translate('promotions.rule')

/** "10% off", "BDT 50.00 off" or "Free shipping". */
export function offerLabel(type: PromotionType, value: string | null, currency?: string): string {
  if (type === 'free_shipping') return translate('promotions.offer.freeShipping')
  if (type === 'percent') return translate('promotions.offer.percent', { value: trimDecimal(value ?? '0') })
  return translate('promotions.offer.fixed', { amount: currentI18n().money(value ?? '0', currency) })
}

/** Product-level scopes: a discount per matching item. */
export const isProductScope = (scope: PromotionScope) => scope !== 'order'

// ── Coupon codes ─────────────────────────────────────────────────────────────

export const COUPON_CODE_PATTERN = /^[A-Z0-9-]{3,40}$/
export const COUPON_PREFIX_PATTERN = /^[A-Z0-9-]{1,20}$/
export const MAX_GENERATE = 500

export const normalizeCode = (value: string) => value.trim().toUpperCase()

export function couponCodeError(code: string): string | null {
  if (!code) return translate('promotions.error.codeRequired')
  if (!COUPON_CODE_PATTERN.test(code)) return translate('promotions.error.codeFormat')
  return null
}

export function generateError(count: string, prefix: string): Record<string, string> {
  const errors: Record<string, string> = {}
  const n = Number(count)
  if (!/^\d+$/.test(count.trim()) || n < 1 || n > MAX_GENERATE) errors.generate = translate('promotions.error.generate', { max: MAX_GENERATE })
  if (prefix && !COUPON_PREFIX_PATTERN.test(prefix)) errors.prefix = translate('promotions.error.prefix')
  return errors
}

// ── Editor draft ─────────────────────────────────────────────────────────────

export const PROMOTION_NAME_MAX = 80
export const PROMOTION_DESCRIPTION_MAX = 200
/** Texts shoppers see, translatable to Bangla (E12b). */
export const PROMOTION_TRANSLATIONS = [{ name: 'name', max: PROMOTION_NAME_MAX }, { name: 'description', max: PROMOTION_DESCRIPTION_MAX }] as const
const PROMOTION_TRANSLATION_NAMES = PROMOTION_TRANSLATIONS.map((f) => f.name)

export type PromotionDraft = {
  name: string
  description: string
  type: PromotionType
  value: string
  scope: PromotionScope
  targets: PromotionTarget[]
  minSubtotal: string
  maxDiscount: string
  trigger: PromotionTrigger
  startsAt: string
  endsAt: string
  showCountdown: boolean
  isActive: boolean
  usageLimit: string
  usageLimitPerCustomer: string
  /** Bangla name and description (E12b), "" = not translated. */
  bn: BnValues
  /** POS1a: where it applies; free shipping is online only. */
  channels: PromotionChannel[]
}

export function toDraft(p: Promotion | undefined, timeZone: string | undefined): PromotionDraft {
  return {
    name: p?.name ?? '',
    description: p?.description ?? '',
    type: p?.type ?? 'percent',
    value: p && p.type !== 'free_shipping' ? trimDecimal(p.value ?? '') : '',
    scope: p?.scope ?? 'order',
    targets: p?.targets ?? [],
    minSubtotal: p?.min_subtotal ?? '',
    maxDiscount: p?.max_discount ?? '',
    trigger: p?.trigger ?? 'automatic',
    startsAt: toZonedInput(p?.starts_at, timeZone),
    endsAt: toZonedInput(p?.ends_at, timeZone),
    showCountdown: p?.show_countdown ?? false,
    isActive: p?.is_active ?? true,
    usageLimit: p?.usage_limit == null ? '' : String(p.usage_limit),
    usageLimitPerCustomer: p?.usage_limit_per_customer == null ? '' : String(p.usage_limit_per_customer),
    bn: readBn(p?.translations, PROMOTION_TRANSLATION_NAMES),
    channels: p ? channelsOf(p) : ['online'],
  }
}

/** A flash-sale countdown needs an automatic product offer with an end. */
export function countdownAllowed(d: Pick<PromotionDraft, 'type' | 'scope' | 'trigger' | 'endsAt'>): boolean {
  return d.trigger === 'automatic' && d.type !== 'free_shipping' && isProductScope(d.scope) && d.endsAt !== ''
}

const LIMIT = /^\d{1,9}$/

/** Client checks before saving, keyed like the API's validation errors. */
export function validateDraft(d: PromotionDraft): Record<string, string> {
  const errors: Record<string, string> = {}
  const name = d.name.trim()
  if (!name) errors.name = translate('promotions.error.name')
  else if (name.length > 80) errors.name = translate('promotions.error.maxLength', { max: 80 })
  if (d.description.trim().length > 200) errors.description = translate('promotions.error.maxLength', { max: 200 })

  if (d.type !== 'free_shipping') {
    const value = d.value.trim()
    if (!MONEY_PATTERN.test(value) || isZeroDecimal(value)) errors.value = d.type === 'percent' ? translate('promotions.error.percent') : translate('promotions.error.amount')
    else if (d.type === 'percent' && compareDecimal(value, '100') > 0) errors.value = translate('promotions.error.percentMax')
  }
  if (d.type === 'free_shipping' && d.scope !== 'order') errors.scope = translate('promotions.error.freeShippingScope')
  if (isProductScope(d.scope) && d.targets.length === 0) errors.target_ids = translate(`promotions.error.target.${d.scope as Exclude<PromotionScope, 'order'>}`)

  if (d.minSubtotal.trim() && !MONEY_PATTERN.test(d.minSubtotal.trim())) errors.min_subtotal = translate('promotions.error.minSubtotal')
  if (d.type === 'percent' && d.maxDiscount.trim() && (!MONEY_PATTERN.test(d.maxDiscount.trim()) || isZeroDecimal(d.maxDiscount))) errors.max_discount = translate('promotions.error.amount')

  if (d.startsAt && d.endsAt && d.endsAt <= d.startsAt) errors.ends_at = translate('promotions.error.endsAt')
  if (d.showCountdown && !countdownAllowed(d)) errors.show_countdown = translate('promotions.error.countdown')

  for (const [key, value] of [['usage_limit', d.usageLimit], ['usage_limit_per_customer', d.usageLimitPerCustomer]] as const) {
    if (value.trim() && (!LIMIT.test(value.trim()) || Number(value) < 1)) errors[key] = translate('promotions.error.limit')
  }
  if (d.channels.length === 0) errors.channels = translate('promotions.error.channels')
  else if (d.type === 'free_shipping' && !d.channels.includes('online')) errors.channels = translate('promotions.error.freeShippingOnline')
  Object.assign(errors, validateBn(d.bn, PROMOTION_TRANSLATIONS))
  return errors
}

const orNull = (value: string) => value.trim() || null
const intOrNull = (value: string) => (value.trim() ? Number(value.trim()) : null)

/** The request body; fields that do not apply are sent empty. */
export function toInput(d: PromotionDraft, timeZone: string | undefined, before?: TranslationsMap): PromotionInput {
  const scope = d.type === 'free_shipping' ? 'order' : d.scope
  return {
    name: d.name.trim(),
    description: orNull(d.description),
    type: d.type,
    value: d.type === 'free_shipping' ? null : d.value.trim(),
    scope,
    target_ids: isProductScope(scope) ? d.targets.map((t) => t.id) : [],
    min_subtotal: orNull(d.minSubtotal),
    max_discount: d.type === 'percent' ? orNull(d.maxDiscount) : null,
    trigger: d.trigger,
    starts_at: fromZonedInput(d.startsAt, timeZone),
    ends_at: fromZonedInput(d.endsAt, timeZone),
    show_countdown: d.showCountdown && countdownAllowed({ ...d, scope }),
    is_active: d.isActive,
    usage_limit: intOrNull(d.usageLimit),
    usage_limit_per_customer: intOrNull(d.usageLimitPerCustomer),
    translations: toTranslationsInput(d.bn, PROMOTION_TRANSLATION_NAMES, before),
    // There is no shipping at the till.
    channels: d.type === 'free_shipping' ? d.channels.filter((c) => c === 'online') : d.channels,
  }
}

const FIELD_CODES = new Set(['VALIDATION_FAILED', 'PROMOTION_INVALID'])

/**
 * Field errors of a refused save as `{field: message}`; dotted keys ("target_ids.0") collapse
 * to their field, except Bangla texts ("translations.bn.name") which keep their key for the
 * Bangla section. Anything else lands under `form`.
 */
export function promotionErrorMap(error: unknown): Record<string, string> {
  if (error instanceof ApiError && FIELD_CODES.has(error.code)) {
    const map: Record<string, string> = {}
    for (const [key, messages] of Object.entries(error.details)) {
      const message = Array.isArray(messages) ? messages[0] : messages
      const root = key.startsWith('translations.') ? key : (key.split('.')[0] as string)
      if (typeof message === 'string' && !(root in map)) map[root] = message
    }
    if (Object.keys(map).length > 0) return map
  }
  return { form: errorMessage(error) }
}

export const isInUse = (error: unknown) => error instanceof ApiError && error.code === 'IN_USE'
