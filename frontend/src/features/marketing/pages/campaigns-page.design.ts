import { card, columns, header, inPlace, list, needed, pagination, part, row, tabs, wordless, type PageLayout, type PageParts } from '@/features/app-designs/parts'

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

/** /marketing/campaigns/:campaignId */
export const campaignParts: PageParts = {
  header: header({
    back: inPlace('marketing.campaigns.back', { words: false }),
    status: inPlace('marketing.campaigns.statusTabs', { required: true, words: false }),
    link_tag: 'marketing.linkTag',
    campaign_page: 'marketing.campaignPage',
    dates: 'marketing.dates',
    edit: inPlace('marketing.edit'),
    archive: inPlace('marketing.archive', { words: false }),
  }),
  // The days its figures are of.
  period: part('reports.range.period', {}, { required: true }),
  // Also while the campaign or its figures load.
  tiles: part('marketing.stats.keyFigures', {
    tile_visits: 'marketing.metric.visits',
    tile_orders: 'marketing.metric.orders',
    tile_revenue: 'marketing.metric.revenue',
    tile_conversion: 'marketing.stats.conversion',
    tile_aov: 'marketing.stats.aov',
  }, { required: true }),
  by_day: card('marketing.stats.byDay', {
    figure: inPlace('marketing.stats.figureShown', { words: false }),
    chart: wordless('appDesigns.marketing.chart'),
    day_table: 'marketing.stats.dayTable',
    ...columns({
      day: needed('marketing.stats.day'),
      visits: 'marketing.metric.visits',
      visitors: 'marketing.stats.differentVisitors',
      orders: 'marketing.metric.orders',
      revenue: 'marketing.metric.revenue',
    }),
  }),
  sources: card('marketing.stats.sources', columns({
    source: needed('marketing.stats.sourceMedium'),
    visits: 'marketing.metric.visits',
    orders: 'marketing.metric.orders',
    revenue: 'marketing.metric.revenue',
  })),
  landing_pages: card('marketing.stats.landing', columns({
    page: needed('marketing.stats.page'),
    visits: 'marketing.metric.visits',
    orders: 'marketing.metric.orders',
    revenue: 'marketing.metric.revenue',
  })),
  // Its short links: the same table as on the page of all of them, so it has the same id.
  table: card('marketing.shortLinks', {
    create: inPlace('marketing.newShortLink'),
    ...columns({
      link: needed('marketing.links.link'),
      opens: 'marketing.links.opens',
      shared_on: 'marketing.links.sharedOn',
      clicks: 'marketing.links.clicks',
      actions: needed('marketing.actions', { words: false }),
    }),
  }),
}
export const campaignLayout: PageLayout = { rows: [row('tablet', [50, 'sources'], [50, 'landing_pages'])] }
