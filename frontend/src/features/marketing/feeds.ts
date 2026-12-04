import type { FeedChannel } from '@/features/marketing/feeds-api'
import type { AdminMessageKey } from '@/i18n/types'

/**
 * P2b product feeds: what each shopping channel is for and, step by step, where its feed address
 * goes. Written for shop owners, not developers; menu names as the channels show them in 2026.
 */

export type FeedChannelCopy = {
  /** Card title. */
  title: AdminMessageKey
  /** Short name in buttons and messages ("the Meta feed"): the channel's own name, not translated. */
  short: string
  description: AdminMessageKey
  /** The tool the steps happen in. */
  where: AdminMessageKey
  /** Opened from the steps (new tab). */
  link: { href: string; label: AdminMessageKey }
  steps: AdminMessageKey[]
  /** What happens after the last step. */
  after: AdminMessageKey
}

export const FEED_CHANNELS: readonly FeedChannel[] = ['meta', 'tiktok', 'pinterest']

const copy = (channel: FeedChannel, short: string, href: string, steps: number): FeedChannelCopy => ({
  title: `marketing.feed.${channel}.title`,
  short,
  description: `marketing.feed.${channel}.description`,
  where: `marketing.feed.${channel}.where`,
  link: { href, label: `marketing.feed.${channel}.link` },
  steps: Array.from({ length: steps }, (_, i) => `marketing.feed.${channel}.step${i + 1}` as AdminMessageKey),
  after: `marketing.feed.${channel}.after`,
})

/** Dictionary keys (`marketing.feed.<channel>.*`); the texts are written for shop owners, menu names as the channels show them in 2026. */
export const FEED_COPY: Record<FeedChannel, FeedChannelCopy> = {
  meta: copy('meta', 'Meta', 'https://business.facebook.com/commerce', 6),
  tiktok: copy('tiktok', 'TikTok', 'https://ads.tiktok.com', 5),
  pinterest: copy('pinterest', 'Pinterest', 'https://www.pinterest.com/business/catalogs/', 4),
}

/** The address with a query parameter added (the Bangla version is `?lang=bn`). */
export function withQuery(url: string, key: string, value: string): string {
  try {
    const parsed = new URL(url)
    parsed.searchParams.set(key, value)
    return parsed.toString()
  } catch {
    return `${url}${url.includes('?') ? '&' : '?'}${key}=${encodeURIComponent(value)}`
  }
}
