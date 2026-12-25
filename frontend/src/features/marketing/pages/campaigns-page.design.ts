import { columns, header, inPlace, list, needed, pagination, part, tabs, wordless, type PageParts } from '@/features/app-designs/parts'

/** /marketing/campaigns */
export const campaignsParts: PageParts = {
  header: header({
    create: 'marketing.newCampaign',
  }),
  tabs: tabs(),
  results: part('marketing.campaigns.results', {
    heading: inPlace('appDesigns.field.title'),
    note: inPlace('appDesigns.field.description'),
    dates: wordless('appDesigns.field.dates'),
    tiles: wordless('appDesigns.part.summary'),
    by_campaign: wordless('marketing.campaigns.byCampaign'),
    ...columns({
      campaign: needed('marketing.campaign'),
      visits: 'marketing.metric.visits',
      orders: 'marketing.metric.orders',
      revenue: 'marketing.metric.revenue',
      conversion: 'marketing.campaigns.conversion',
      average_order: 'marketing.stats.aov',
    }),
  }),
  table: list({
    heading: inPlace('appDesigns.field.title'),
    status: inPlace('marketing.campaigns.statusTabs', { words: false }),
    search: inPlace('appDesigns.field.search'),
    campaign: needed('marketing.campaign'),
    landing_page: 'marketing.campaignPage',
    dates: 'marketing.dates',
    short_links: 'marketing.shortLinks',
    actions: needed('marketing.actions', { words: false }),
  }, { label: 'marketing.campaigns.title', gap: 0 }),
  pagination,
}
