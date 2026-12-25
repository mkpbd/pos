import { useSyncExternalStore } from 'react'
import { translate } from '@/i18n/use-i18n'
import { DEVICE_WIDTHS } from './canvas-config'
import { designKey } from './app-design-context'
import type { View } from './inspector/style-model'

/*
 * B22c: the Mobile / Tablet preview inside a device. The three editing devices stay the
 * breakpoints styles are stored for; within Mobile and Tablet the canvas can be drawn at a real
 * phone or tablet width, turned sideways, in a thin device frame, and (phones) with the tap
 * targets smaller than 44 × 44 px outlined. U3: a laptop at one of the usual widths. Remembered in this browser (localStorage
 * `pos.builder.preview`); blocked storage keeps the choice for this visit.
 */

export const PHONE_WIDTHS = [360, 375, 390, 414, 430] as const
export const TABLET_WIDTHS = [768, 820, 1024] as const
export const LAPTOP_WIDTHS = [1024, 1152, 1180, 1279] as const
/** The store's breakpoints (compile-styles): phones are narrower than 640 px, tablets narrower than 1024 px (laptops narrower than 1280 px). */
export const PHONE_MAX = 639
export const TABLET_MAX = 1023

export type PreviewPrefs = {
  phone: number
  tablet: number
  laptop: number
  /** Mobile turned sideways (landscape). */
  turned: boolean
  /** The device frame per device (default: on for phones). */
  frame: { mobile: boolean; tablet: boolean }
  /** Phones: outline tap targets smaller than 44 × 44 px. */
  touch: boolean
  /** D1: the View menu's "Preview dark" — the canvas draws the store's dark colours. */
  dark?: boolean
}

export const PREVIEW_KEY = 'pos.builder.preview'
const DEFAULTS: PreviewPrefs = { phone: DEVICE_WIDTHS.mobile, tablet: DEVICE_WIDTHS.tablet, laptop: DEVICE_WIDTHS.laptop, turned: false, frame: { mobile: true, tablet: false }, touch: false, dark: false }

const oneOf = (list: readonly number[], value: unknown, fallback: number) => (typeof value === 'number' && list.includes(value) ? value : fallback)
const flag = (value: unknown, fallback: boolean) => (typeof value === 'boolean' ? value : fallback)

function readPrefs(): PreviewPrefs {
  try {
    const value = JSON.parse(window.localStorage.getItem(PREVIEW_KEY) ?? 'null') as Record<string, unknown> | null
    if (typeof value !== 'object' || value === null) return DEFAULTS
    const frame = (typeof value.frame === 'object' && value.frame !== null ? value.frame : {}) as Record<string, unknown>
    return {
      phone: oneOf(PHONE_WIDTHS, value.phone, DEFAULTS.phone),
      tablet: oneOf(TABLET_WIDTHS, value.tablet, DEFAULTS.tablet),
      laptop: oneOf(LAPTOP_WIDTHS, value.laptop, DEFAULTS.laptop),
      turned: flag(value.turned, false),
      frame: { mobile: flag(frame.mobile, true), tablet: flag(frame.tablet, false) },
      touch: flag(value.touch, false),
      dark: flag(value.dark, false),
    }
  } catch {
    return DEFAULTS
  }
}

let prefs: PreviewPrefs | null = null
const listeners = new Set<() => void>()
const current = () => (prefs ??= readPrefs())
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

export function setPreviewPrefs(patch: Partial<PreviewPrefs>): void {
  prefs = { ...current(), ...patch }
  try {
    window.localStorage.setItem(PREVIEW_KEY, JSON.stringify(prefs))
  } catch {
    // Storage blocked or full: the choice lasts for this visit.
  }
  for (const listener of listeners) listener()
}

export function usePreviewPrefs(): PreviewPrefs {
  return useSyncExternalStore(subscribe, current, current)
}

/** Tests: forget the in-memory choice (the next read is from localStorage). */
export function resetPreviewPrefs(): void {
  prefs = null
  for (const listener of listeners) listener()
}

/** A phone turned sideways: 667 px (the 375-wide phones), else 740 px. */
export function turnedWidth(phone: number): number {
  return phone <= 375 ? 667 : 740
}

/** The width the canvas is drawn at. */
export function previewWidth(device: View, p: PreviewPrefs): number {
  if (device === 'mobile') return p.turned ? turnedWidth(p.phone) : p.phone
  if (device === 'tablet') return p.tablet
  if (device === 'laptop') return p.laptop
  return DEVICE_WIDTHS.desktop
}

/** A width outside the device's breakpoint draws another design: say so, in the words of a store or of an admin page (null: none). */
export function designNote(device: View, width: number, app = false): string | null {
  if (device === 'mobile' && width > PHONE_MAX) return translate(designKey('builderEditor.size.noteTablet', app), { width: String(width) })
  if (device === 'tablet' && width > TABLET_MAX) return translate(designKey('builderEditor.size.noteComputer', app), { width: String(width) })
  return null
}
