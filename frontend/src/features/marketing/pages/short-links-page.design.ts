import { filters, header, list, needed, pagination, part, tabs, type PageParts } from '@/features/app-designs/parts'

/** /marketing/short-links */
export const shortLinksParts: PageParts = {
  header: header({
    create: 'marketing.newShortLink',
  }),
  tabs: tabs(),
  note: part('appDesigns.part.note'),
  filters: filters({
    search: 'appDesigns.field.search',
  }),
  table: list({
    link: needed('marketing.links.link'),
    opens: 'marketing.links.opens',
    campaign: 'marketing.campaign',
    shared_on: 'marketing.links.sharedOn',
    clicks: 'marketing.links.clicks',
    actions: needed('marketing.actions', { words: false }),
  }),
  pagination,
}
