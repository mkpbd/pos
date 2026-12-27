import type { AdminMessageKey } from '@/i18n/types'
import { card, header, inPlace, needed, part, tabs, wordless, type PageParts } from '@/features/app-designs/parts'

/** One channel's feed: nowhere else can it be switched on or off, or its address be copied or renewed. */
const feed = (title: AdminMessageKey, more: { gap: number }) =>
  card(title, {
    status: needed('appDesigns.marketing.feedState', { words: false, fixed: true }),
    // The text below it says what being on or off means now.
    enabled: needed('appDesigns.marketing.feedSwitch'),
    address: needed('marketing.feed.address', { help: true }),
    other_versions: 'marketing.feed.otherVersions',
    facts: wordless('appDesigns.marketing.feedFacts'),
    new_address: needed('marketing.feed.newAddress', { help: true }),
    steps: inPlace('appDesigns.marketing.feedSteps'),
  }, { required: true, ...more })

/** /marketing/feeds */
export const feedsParts: PageParts = {
  header: header(),
  tabs: tabs(),
  note: part('appDesigns.part.note', { text: inPlace('appDesigns.field.description') }),
  // It also says that the feeds load, or that they could not.
  meta: feed('marketing.feed.meta.title', { gap: 8 }),
  tiktok: feed('marketing.feed.tiktok.title', { gap: 8 }),
  pinterest: feed('marketing.feed.pinterest.title', { gap: 0 }),
}
