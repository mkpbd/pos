import { currentI18n, translate } from '@/i18n/use-i18n'
import type { AdminMessageKey } from '@/i18n/types'
import type { Device } from '@/storefront/builder/types'
import {
  MAX_AUDIENCE_RULES,
  WEEKDAYS,
  type Audience,
  type AudienceCampaignRule,
  type AudienceCartRule,
  type AudienceRule,
  type AudienceRuleKind,
  type AudienceTimeRule,
  type Weekday,
} from '@/storefront/builder/audience/types'

/*
 * B13 "Who sees this" in plain words (pure): the sentence the inspector, the canvas badge and the
 * Layers row show ("Only new visitors", "Only shoppers in Dhaka, Chattogram", "Only on phones",
 * "Only when the cart is ৳1,500 or more", "Only 6 PM–11 PM on Fri, Sat"), a short badge text, the
 * rule a kind starts with, and the checks the editor runs before saving (the server checks again,
 * including that districts and campaigns exist in the store).
 */

/** Names for ids the words mention (district id → name, campaign id → name); missing = a fallback. */
export type AudienceLookups = { districts?: ReadonlyMap<string, string>; campaigns?: ReadonlyMap<string, string> }

/** `{ a: key(a), … }` whose values are read in the admin's language each time (BN3c). */
function translated<K extends string>(names: readonly K[], key: (name: K) => string): Record<K, string> {
  return Object.defineProperties(
    {} as Record<K, string>,
    Object.fromEntries(names.map((name) => [name, { enumerable: true, get: () => translate(key(name) as AdminMessageKey) }])),
  )
}

export const RULE_KIND_LABELS: Record<AudienceRuleKind, string> = translated(
  ['visitor', 'account', 'device', 'district', 'campaign', 'cart', 'time', 'language'],
  (kind) => `builderTools.audience.kind.${kind}`,
)

export const DAY_SHORT: Record<Weekday, string> = translated(WEEKDAYS, (day) => `builderTools.day.${day}`)
export const DAY_LONG: Record<Weekday, string> = translated(WEEKDAYS, (day) => `builderTools.day.long.${day}`)

const deviceWords = (device: Device): { one: string; plural: string } => ({
  get one() {
    return translate(`builderTools.device.${device}`)
  },
  get plural() {
    return translate(`builderTools.device.${device}.plural`)
  },
})

export const DEVICE_WORDS: Record<Device, { one: string; plural: string }> = {
  desktop: deviceWords('desktop'),
  tablet: deviceWords('tablet'),
  mobile: deviceWords('mobile'),
}

export const LANGUAGE_WORDS: Record<'en' | 'bn', string> = translated(['en', 'bn'], (lang) => `builderTools.language.${lang}`)

/** Server limits (backend contract): districts per rule, campaign ids / utm values per list. */
export const MAX_DISTRICTS = 64
export const MAX_CAMPAIGN_VALUES = 10

const DEVICE_ORDER: readonly Device[] = ['desktop', 'tablet', 'mobile']
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/
const MONEY = /^\d{1,12}(\.\d{1,2})?$/

/** "a, b and c" (`last`: the joining word, "and" by default, in the admin's language). */
export function joinAnd(parts: readonly string[], last: string = translate('builderTools.audience.and')): string {
  if (parts.length <= 1) return parts[0] ?? ''
  return `${parts.slice(0, -1).join(', ')} ${last} ${parts[parts.length - 1]}`
}

/** Comma-separated link values → lower-cased, unique, non-empty (≤ 10, ≤ 100 characters each). */
export function parseValues(text: string): string[] {
  const values = text.split(',').map((v) => v.trim().toLowerCase().slice(0, 100)).filter((v) => v !== '')
  return [...new Set(values)].slice(0, MAX_CAMPAIGN_VALUES)
}

/** "1500" → "1500.00" (the NUMERIC string the document stores). */
export function toMoneyString(value: string): string {
  const [whole = '0', fraction = ''] = value.split('.')
  return `${whole}.${fraction.padEnd(2, '0').slice(0, 2)}`
}

/** "1500" → "৳1,500", "99.5" → "৳99.50" (Bangla: lakh grouping). */
export function taka(value: string): string {
  const whole = /^\d+(\.0+)?$/.test(value)
  return `৳${currentI18n().money(value.replace(/^0+(?=\d)/, ''), undefined, whole ? 0 : 2)}`
}

/** "18:00" → "6 PM", "18:30" → "6:30 PM". */
export function clock(time: string): string {
  if (!TIME.test(time)) return time
  const [h, m] = time.split(':').map(Number) as [number, number]
  const hour = h % 12 === 0 ? 12 : h % 12
  return `${hour}${m === 0 ? '' : `:${String(m).padStart(2, '0')}`} ${h < 12 ? 'AM' : 'PM'}`
}

/** Days in week order: "Fri, Sat"; all seven = "every day"; Monday to Friday = "Mon–Fri". */
export function dayList(days: readonly Weekday[]): string {
  const set = WEEKDAYS.filter((d) => days.includes(d))
  if (set.length === 7) return translate('builderTools.day.every')
  const weekdays = ['mon', 'tue', 'wed', 'thu', 'fri']
  if (set.length === 5 && weekdays.every((d) => set.includes(d as Weekday))) return translate('builderTools.day.weekdays')
  return set.map((d) => DAY_SHORT[d]).join(', ')
}

function names(ids: readonly (string | number)[], lookup: ReadonlyMap<string, string> | undefined, max = 3): string {
  const list = ids.map((id) => lookup?.get(String(id)) ?? translate('builderTools.audience.districtId', { id: String(id) }))
  if (list.length <= max) return list.join(', ')
  return translate('builderTools.audience.more', { list: list.slice(0, max).join(', '), count: list.length - max })
}

function campaignValues(rule: AudienceCampaignRule, lookups: AudienceLookups): string[] {
  return [
    ...(rule.in ?? []).map((id) => lookups.campaigns?.get(id) ?? translate('builderTools.audience.aCampaign')),
    ...(rule.utm_campaign ?? []).map((v) => `“${v}”`),
    ...(rule.utm_source ?? []).map((v) => v),
  ]
}

function timeWindow(rule: AudienceTimeRule): string {
  const times = rule.from && rule.to ? `${clock(rule.from)}–${clock(rule.to)}` : ''
  const days = rule.days && rule.days.length > 0 && rule.days.length < 7 ? dayList(rule.days) : ''
  if (times && days) return translate('builderTools.audience.timeDays', { times, days })
  if (days) return translate('builderTools.audience.onDays', { days })
  return times || translate('builderTools.audience.anyTime')
}

function cartWords(rule: AudienceCartRule): string {
  const { min, max } = rule
  if (min && max) return translate('builderTools.audience.cartBetween', { min: taka(min), max: taka(max) })
  if (min) return translate('builderTools.audience.cartMin', { amount: taka(min) })
  if (max) return translate('builderTools.audience.cartMax', { amount: taka(max) })
  return translate('builderTools.audience.cartAny')
}

/** One rule as words that follow "Only …". */
export function describeRule(rule: AudienceRule, lookups: AudienceLookups = {}): string {
  switch (rule.kind) {
    case 'visitor':
      return translate(rule.is === 'new' ? 'builderTools.audience.newVisitors' : 'builderTools.audience.returningVisitors')
    case 'account':
      return translate(rule.is === 'signed_in' ? 'builderTools.audience.signedIn' : 'builderTools.audience.guests')
    case 'device': {
      const devices = DEVICE_ORDER.filter((d) => rule.in.includes(d))
      return devices.length === 0 ? translate('builderTools.audience.noDevice') : translate('builderTools.audience.onDevices', { devices: joinAnd(devices.map((d) => DEVICE_WORDS[d].plural)) })
    }
    case 'district':
      return rule.in.length === 0 ? translate('builderTools.audience.noDistrict') : translate('builderTools.audience.inDistricts', { districts: names(rule.in, lookups.districts) })
    case 'campaign': {
      const values = campaignValues(rule, lookups)
      if (values.length === 0) return translate('builderTools.audience.noCampaign')
      const shown = values.length > 3 ? [...values.slice(0, 3), translate('builderTools.audience.moreCount', { count: values.length - 3 })] : values
      return translate('builderTools.audience.fromCampaigns', { campaigns: joinAnd(shown, translate('builderTools.audience.or')) })
    }
    case 'cart':
      return cartWords(rule)
    case 'time':
      return timeWindow(rule)
    case 'language':
      return rule.in.length === 0 ? translate('builderTools.audience.noLanguage') : translate('builderTools.audience.reading', { languages: joinAnd(rule.in.map((l) => LANGUAGE_WORDS[l]), translate('builderTools.audience.or')) })
  }
}

/** The whole audience as one sentence: "Everyone" or "Only new visitors and on phones". */
export function describeAudience(audience: Audience | null | undefined, lookups: AudienceLookups = {}): string {
  if (!audience || audience.rules.length === 0) return translate('builderTools.audience.everyone')
  const parts = audience.rules.map((r) => describeRule(r, lookups))
  return translate('builderTools.audience.only', { rules: joinAnd(parts, translate(audience.match === 'any' ? 'builderTools.audience.or' : 'builderTools.audience.and')) })
}

/** A few words for a badge on the canvas and in Layers. */
export function audienceBadgeText(audience: Audience | null | undefined, lookups: AudienceLookups = {}): string | null {
  if (!audience || audience.rules.length === 0) return null
  if (audience.rules.length > 1) return translate('builderTools.audience.badge.rules', { count: audience.rules.length, match: translate(audience.match === 'any' ? 'builderTools.audience.badge.any' : 'builderTools.audience.badge.all') })
  const rule = audience.rules[0]!
  switch (rule.kind) {
    case 'visitor':
      return translate(rule.is === 'new' ? 'builderTools.audience.badge.new' : 'builderTools.audience.badge.returning')
    case 'account':
      return translate(rule.is === 'signed_in' ? 'builderTools.audience.badge.signedIn' : 'builderTools.audience.badge.guests')
    case 'device':
      return DEVICE_ORDER.filter((d) => rule.in.includes(d)).map((d) => DEVICE_WORDS[d].one).join(' + ') || translate('builderTools.audience.badge.noDevice')
    case 'district': {
      const first = rule.in[0]
      if (first === undefined) return RULE_KIND_LABELS.district
      const name = lookups.districts?.get(String(first)) ?? RULE_KIND_LABELS.district
      return rule.in.length > 1 ? `${name} +${rule.in.length - 1}` : name
    }
    case 'campaign': {
      const values = campaignValues(rule, lookups)
      return values.length > 1 ? `${values[0]} +${values.length - 1}` : values[0] ?? RULE_KIND_LABELS.campaign
    }
    case 'cart':
      return rule.min && rule.max
        ? translate('builderTools.audience.badge.cartBetween', { min: taka(rule.min), max: taka(rule.max) })
        : rule.min
          ? translate('builderTools.audience.badge.cartMin', { amount: taka(rule.min) })
          : rule.max
            ? translate('builderTools.audience.badge.cartMax', { amount: taka(rule.max) })
            : translate('builderTools.audience.badge.cart')
    case 'time': {
      const text = timeWindow(rule)
      return text.charAt(0).toUpperCase() + text.slice(1)
    }
    case 'language': {
      const languages = rule.in.map((l) => LANGUAGE_WORDS[l])
      return languages.length === 0 ? RULE_KIND_LABELS.language : languages.reduce((first, second) => translate('builderTools.audience.badge.orJoin', { first, second }))
    }
  }
}

/** The rule a kind starts with when it is added (filled with something sensible, never invalid where avoidable). */
export function newRule(kind: AudienceRuleKind): AudienceRule {
  switch (kind) {
    case 'visitor':
      return { kind, is: 'new' }
    case 'account':
      return { kind, is: 'signed_in' }
    case 'device':
      return { kind, in: ['mobile'] }
    case 'district':
      return { kind, in: [] }
    case 'campaign':
      return { kind, in: [] }
    case 'cart':
      return { kind, min: '1000.00', max: null }
    case 'time':
      return { kind, days: ['fri', 'sat'], from: '18:00', to: '23:00' }
    case 'language':
      return { kind, in: ['bn'] }
  }
}

/** The kinds still free to add (one rule per kind keeps the sentence clear). */
export function freeKinds(audience: Audience | null | undefined, kinds: readonly AudienceRuleKind[]): AudienceRuleKind[] {
  const used = new Set((audience?.rules ?? []).map((r) => r.kind))
  return kinds.filter((k) => !used.has(k))
}

/** Exact comparison of non-negative NUMERIC strings (no floats). */
export function compareMoney(a: string, b: string): number {
  const [ai = '0', af = ''] = a.split('.')
  const [bi = '0', bf = ''] = b.split('.')
  const ia = ai.replace(/^0+(?=\d)/, '')
  const ib = bi.replace(/^0+(?=\d)/, '')
  if (ia.length !== ib.length) return ia.length < ib.length ? -1 : 1
  if (ia !== ib) return ia < ib ? -1 : 1
  const fa = af.padEnd(2, '0')
  const fb = bf.padEnd(2, '0')
  return fa === fb ? 0 : fa < fb ? -1 : 1
}

export type AudienceProblem = { path: string; message: string }

/** Problems of a node's audience; paths relative to the node (`audience.rules.2.min`). */
export function audienceProblems(audience: Audience | null | undefined): AudienceProblem[] {
  if (!audience) return []
  const problems: AudienceProblem[] = []
  const add = (path: string, message: string) => problems.push({ path: `audience${path}`, message })
  const max = (key: AdminMessageKey, value: number) => translate(key, { max: String(value) })
  if (audience.match !== 'all' && audience.match !== 'any') add('.match', translate('builderTools.audience.problem.match'))
  if (audience.rules.length === 0) add('.rules', translate('builderTools.audience.problem.rules'))
  if (audience.rules.length > MAX_AUDIENCE_RULES) add('.rules', max('builderTools.audience.problem.maxRules', MAX_AUDIENCE_RULES))
  audience.rules.forEach((rule, i) => {
    const at = `.rules.${i}`
    switch (rule.kind) {
      case 'device':
        if (rule.in.length === 0) add(`${at}.in`, translate('builderTools.audience.problem.device'))
        break
      case 'district':
        if (rule.in.length === 0) add(`${at}.in`, translate('builderTools.audience.problem.district'))
        else if (rule.in.length > MAX_DISTRICTS) add(`${at}.in`, max('builderTools.audience.problem.maxDistricts', MAX_DISTRICTS))
        break
      case 'campaign':
        if ((rule.in?.length ?? 0) + (rule.utm_campaign?.length ?? 0) + (rule.utm_source?.length ?? 0) === 0) add(`${at}.in`, translate('builderTools.audience.problem.campaign'))
        if ((rule.in?.length ?? 0) > MAX_CAMPAIGN_VALUES) add(`${at}.in`, max('builderTools.audience.problem.maxCampaigns', MAX_CAMPAIGN_VALUES))
        if ((rule.utm_source?.length ?? 0) > MAX_CAMPAIGN_VALUES) add(`${at}.utm_source`, max('builderTools.audience.problem.maxSources', MAX_CAMPAIGN_VALUES))
        if ((rule.utm_campaign?.length ?? 0) > MAX_CAMPAIGN_VALUES) add(`${at}.utm_campaign`, max('builderTools.audience.problem.maxCampaignNames', MAX_CAMPAIGN_VALUES))
        break
      case 'language':
        if (rule.in.length === 0) add(`${at}.in`, translate('builderTools.audience.problem.language'))
        break
      case 'cart': {
        const min = rule.min ?? null
        const max = rule.max ?? null
        if (min === null && max === null) add(`${at}.min`, translate('builderTools.audience.problem.cart'))
        if (min !== null && !MONEY.test(min)) add(`${at}.min`, translate('builderTools.audience.problem.amount'))
        if (max !== null && !MONEY.test(max)) add(`${at}.max`, translate('builderTools.audience.problem.amount'))
        if (min !== null && max !== null && MONEY.test(min) && MONEY.test(max) && compareMoney(min, max) > 0) add(`${at}.max`, translate('builderTools.audience.problem.maxBelowMin'))
        break
      }
      case 'time': {
        const from = rule.from ?? null
        const to = rule.to ?? null
        if ((from === null) !== (to === null)) add(`${at}.${from === null ? 'from' : 'to'}`, translate('builderTools.audience.problem.bothTimes'))
        if (from !== null && !TIME.test(from)) add(`${at}.from`, translate('builderTools.audience.problem.time'))
        if (to !== null && !TIME.test(to)) add(`${at}.to`, translate('builderTools.audience.problem.time'))
        if (from !== null && to !== null && from === to) add(`${at}.to`, translate('builderTools.audience.problem.sameTime'))
        if ((!rule.days || rule.days.length === 0) && from === null && to === null) add(`${at}.days`, translate('builderTools.audience.problem.daysOrTime'))
        break
      }
      default:
        break
    }
  })
  return problems
}
