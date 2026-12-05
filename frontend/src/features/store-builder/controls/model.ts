/*
 * The pure parts of the design controls: length parsing and rules, gradient stops, shadow
 * presets, linked sides and corners, font weights and background switching. Tested on their own.
 */

import type { Background, Gradient, GradientStop, Shadow, Sides, Style } from '@/storefront/builder/types'
import { translate } from '@/i18n/use-i18n'
import { normalizeLength } from '@/storefront/builder/validate'
import { resolveColor } from './color-utils'

/** B23b: the one focus ring of the builder's controls (the shadcn primitives' recipe). */
export const FOCUS_RING = 'outline-none focus-visible:ring-3 focus-visible:ring-ring/50'
/** B23b: a 32 px native field (input / select) that matches the Input and Select primitives. */
export const FIELD = 'h-8 rounded-lg border border-input bg-transparent text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50 dark:bg-input/30'

export type LengthUnit = 'px' | 'rem' | 'em' | '%' | 'vh' | 'vw'

/** The largest number per unit (the builder's length rule). */
export const UNIT_MAX: Record<LengthUnit, number> = { px: 2000, rem: 100, em: 100, '%': 100, vh: 100, vw: 100 }

export type LengthRules = {
  /** Units offered (and accepted); the first is the default. */
  units?: readonly LengthUnit[]
  /** Offer `auto` (margins). */
  allowAuto?: boolean
  /** Allow values below zero (margins, letter spacing). */
  allowNegative?: boolean
  /** A lower cap than the unit's own (e.g. border width ≤ 20 px). */
  max?: number
}

/** `12px` → `{amount: '12', unit: 'px'}`; `auto` → unit `auto`; unknown → null. */
export function splitLength(value: string | undefined | null): { amount: string; unit: LengthUnit | 'auto' } | null {
  if (!value) return null
  if (value === 'auto') return { amount: '', unit: 'auto' }
  const match = /^(-?\d+(?:\.\d+)?)(px|rem|em|%|vh|vw)$/.exec(value)
  return match ? { amount: match[1]!, unit: match[2] as LengthUnit } : null
}

/**
 * The stored length for an amount and unit under the rules, or an error message for people.
 * Rounds to two decimals (the format's limit); empty → `undefined` (unset).
 */
export function buildLength(amount: string, unit: LengthUnit | 'auto', rules: LengthRules = {}): { value: string | undefined } | { error: string } {
  if (unit === 'auto') return rules.allowAuto ? { value: 'auto' } : { error: translate('builderTools.length.noAuto') }
  const text = amount.trim().replace(',', '.')
  if (text === '') return { value: undefined }
  const number = Number(text)
  if (!Number.isFinite(number)) return { error: translate('builderTools.length.number') }
  const rounded = Math.round(number * 100) / 100
  const max = Math.min(UNIT_MAX[unit], rules.max ?? Infinity)
  if (rounded < 0 && !rules.allowNegative) return { error: translate('builderTools.length.positive') }
  if (Math.abs(rounded) > max) return { error: translate(rules.allowNegative ? 'builderTools.length.rangeNegative' : 'builderTools.length.range', { max: String(max), unit }) }
  if (rules.units && !rules.units.includes(unit)) return { error: translate('builderTools.length.unit', { unit }) }
  const value = `${Object.is(rounded, -0) ? 0 : rounded}${unit}`
  const valid = normalizeLength(value, { auto: rules.allowAuto, nonNegative: !rules.allowNegative, units: rules.units, max: rules.max })
  return valid === undefined ? { error: translate('builderTools.length.notAllowed') } : { value: valid }
}

/**
 * B23b: a length typed in one box (`16`, `16px`, `2rem`, `-8`, `auto`): a bare number is pixels.
 * Empty → `undefined` (unset); anything else unreadable → an error for people.
 */
export function parseTypedLength(text: string, rules: LengthRules = {}): { value: string | undefined } | { error: string } {
  const typed = text.trim().toLowerCase()
  if (typed === 'auto') return buildLength('', 'auto', rules)
  const match = /^(-?\d*[.,]?\d+)\s*(px|rem|em|%|vh|vw)?$/.exec(typed)
  if (typed !== '' && !match) return { error: translate('builderTools.length.number') }
  return buildLength(match?.[1] ?? '', (match?.[2] as LengthUnit | undefined) ?? 'px', rules)
}

/** B23b: how a stored length shows in one box (pixels as the bare number). */
export function typedLength(value: string | undefined): string {
  if (!value) return ''
  return value.endsWith('px') ? value.slice(0, -2) : value
}

export const MAX_STOPS = 5
export const MIN_STOPS = 2

export const DEFAULT_GRADIENT: Gradient = { type: 'linear', angle: 135, stops: [{ color: 'theme:primary', position: 0 }, { color: 'theme:accent', position: 100 }] }

/** The gradient as CSS for previews in the admin (theme colours resolved with `themeColors`). */
export function gradientPreviewCss(gradient: Gradient, themeColors?: Record<string, string>): string {
  const stops = [...gradient.stops]
    .sort((a, b) => a.position - b.position)
    .map((stop) => `${resolveColor(stop.color, themeColors) ?? 'transparent'} ${stop.position}%`)
    .join(', ')
  return gradient.type === 'linear' ? `linear-gradient(${gradient.angle ?? 180}deg, ${stops})` : `radial-gradient(${gradient.shape ?? 'ellipse'}, ${stops})`
}

/** A new stop between the two stops around the widest gap, in the colour of the stop before it. */
export function addStop(gradient: Gradient): Gradient {
  if (gradient.stops.length >= MAX_STOPS) return gradient
  const sorted = [...gradient.stops].sort((a, b) => a.position - b.position)
  let at = 0
  let widest = -1
  for (let i = 0; i < sorted.length - 1; i += 1) {
    const gap = sorted[i + 1]!.position - sorted[i]!.position
    if (gap > widest) {
      widest = gap
      at = i
    }
  }
  const before = sorted[at]!
  const after = sorted[at + 1] ?? before
  const stop: GradientStop = { color: before.color, position: Math.round(((before.position + after.position) / 2) * 100) / 100 }
  return { ...gradient, stops: [...sorted.slice(0, at + 1), stop, ...sorted.slice(at + 1)] }
}

export function removeStop(gradient: Gradient, index: number): Gradient {
  if (gradient.stops.length <= MIN_STOPS) return gradient
  return { ...gradient, stops: gradient.stops.filter((_, i) => i !== index) }
}

export type ShadowPreset = 'none' | 'soft' | 'medium' | 'strong'

export const layer = (x: number, y: number, blur: number, spread: number, color: string): Shadow => ({ x, y, blur, spread, color, inset: false })

export const BOX_SHADOW_PRESETS: Record<Exclude<ShadowPreset, 'none'>, Shadow[]> = {
  soft: [layer(0, 1, 3, 0, '#0000001a'), layer(0, 1, 2, -1, '#0000001a')],
  medium: [layer(0, 4, 6, -1, '#0000001a'), layer(0, 2, 4, -2, '#0000001a')],
  strong: [layer(0, 20, 25, -5, '#0000001a'), layer(0, 8, 10, -6, '#0000001a')],
}

export const TEXT_SHADOW_PRESETS: Record<Exclude<ShadowPreset, 'none'>, Shadow[]> = {
  soft: [layer(0, 1, 2, 0, '#00000040')],
  medium: [layer(0, 2, 4, 0, '#00000066')],
  strong: [layer(0, 2, 8, 0, '#000000b3')],
}

const same = (a: Shadow[], b: Shadow[]) => a.length === b.length && a.every((s, i) => JSON.stringify(s) === JSON.stringify(b[i]))

/** Which preset a value is: `none` for `[]`, a preset name, `custom` for anything else, undefined when not set. */
export function shadowPreset(value: Shadow[] | undefined, text = false): ShadowPreset | 'custom' | undefined {
  if (value === undefined) return undefined
  if (value.length === 0) return 'none'
  const presets = text ? TEXT_SHADOW_PRESETS : BOX_SHADOW_PRESETS
  for (const name of ['soft', 'medium', 'strong'] as const) if (same(value, presets[name])) return name
  return 'custom'
}

export const SIDES = ['top', 'right', 'bottom', 'left'] as const

/** All four sides equal (or all unset). */
export function sidesLinked(sides: Sides | undefined): boolean {
  const values = SIDES.map((side) => sides?.[side])
  return values.every((v) => v === values[0])
}

/** Sets one side (or all four when `side` is `all`); empty sides are dropped, nothing left → undefined. */
export function setSide(sides: Sides | undefined, side: (typeof SIDES)[number] | 'all', value: string | undefined): Sides | undefined {
  const next: Sides = { ...sides }
  for (const s of side === 'all' ? SIDES : [side]) {
    if (value === undefined) delete next[s]
    else next[s] = value
  }
  return Object.keys(next).length > 0 ? next : undefined
}

const weight = <V extends '100' | '200' | '300' | '400' | '500' | '600' | '700' | '800' | '900'>(value: V) => ({
  value,
  get label(): string {
    return translate(`builderTools.weight.${value}`)
  },
})

/** Font weights; labels in the admin's language (read when drawn). */
export const FONT_WEIGHTS = [weight('100'), weight('200'), weight('300'), weight('400'), weight('500'), weight('600'), weight('700'), weight('800'), weight('900')] as const

export type Border = NonNullable<Style['border']>
export type Radius = NonNullable<Border['radius']>

const corner = <K extends 'tl' | 'tr' | 'br' | 'bl'>(key: K) => ({
  key,
  get label(): string {
    return translate(`builderTools.corner.${key}`)
  },
})

export const CORNERS = [corner('tl'), corner('tr'), corner('br'), corner('bl')] as const

export function cornersLinked(radius: Radius | undefined): boolean {
  const values = CORNERS.map((c) => radius?.[c.key])
  return values.every((v) => v === values[0])
}

/** Sets one corner (or all with `all`); nothing left → undefined. */
export function setCorner(radius: Radius | undefined, corner: (typeof CORNERS)[number]['key'] | 'all', value: string | undefined): Radius | undefined {
  const next: Radius = { ...radius }
  for (const c of corner === 'all' ? CORNERS.map((x) => x.key) : [corner]) {
    if (value === undefined) delete next[c]
    else next[c] = value
  }
  return Object.keys(next).length > 0 ? next : undefined
}

export const DEFAULT_OVERLAY_GRADIENT: Gradient = { type: 'linear', angle: 180, stops: [{ color: '#00000000', position: 0 }, { color: '#000000b3', position: 100 }] }
export const DEFAULT_OVERLAY_COLOR = '#00000066'

/** The background after choosing another type; colours, gradients, images and overlays already set are kept for switching back. */
export function switchBackgroundType(current: Background | undefined, type: Background['type']): Background {
  if (type === 'none') return { type: 'none' }
  if (type === 'color') return { type, color: current?.color ?? 'theme:surface', ...(current?.overlay ? { overlay: current.overlay } : {}) }
  if (type === 'gradient') return { type, gradient: current?.gradient ?? DEFAULT_GRADIENT, ...(current?.overlay ? { overlay: current.overlay } : {}) }
  return { type, ...(current?.image ? { image: current.image } : {}), ...(current?.overlay ? { overlay: current.overlay } : {}) }
}
