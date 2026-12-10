import type { CSSProperties } from 'react'
import type { StoreBanner } from '../types'

/** Whether the banner lays any text or button over its picture. */
export function bannerHasText(banner: StoreBanner): boolean {
  return Boolean(banner.kicker || banner.title || banner.subtitle || banner.button_label || banner.secondary_button_label)
}

/** R1: the phone box never gets taller than 4:5 nor wider than 3:1. */
const PHONE_RATIO = { min: 0.8, max: 3 } as const

/**
 * R1: the shape of the picture phones get (the phone picture, else the desktop one), clamped to
 * 4:5 … 3:1, as the `--sf-banner-ratio` custom property for `max-*:aspect-(--sf-banner-ratio)`.
 * So a banner with text baked into the picture (Canva) is shown whole on phones, not cropped by
 * a box of another shape. `fallback` when the picture has no size.
 */
export function phoneBannerRatio(banner: StoreBanner, fallback: number): CSSProperties {
  const picture = banner.mobile_image ?? banner.image
  const ratio = picture.width > 0 && picture.height > 0 ? picture.width / picture.height : fallback
  const clamped = Math.min(PHONE_RATIO.max, Math.max(PHONE_RATIO.min, ratio))
  return { '--sf-banner-ratio': String(Math.round(clamped * 10000) / 10000) } as CSSProperties
}
