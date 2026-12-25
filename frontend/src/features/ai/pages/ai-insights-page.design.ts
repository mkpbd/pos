import { card, columns, filters, header, inPlace, needed, part, row, tabs, wordless, type PageLayout, type PageParts } from '@/features/app-designs/parts'

/** Nothing else says which days the figures are of. */
const ofDays = { intro: inPlace('appDesigns.field.intro', { required: true, words: false }) }

/** Screen readers know the block by it. */
const regionName = needed('appDesigns.field.heading', { fixed: true })

/** /ai: the parts of its three tabs, one after the other. */
export const aiInsightsParts: PageParts = {
  header: header(),
  // The page opens with the first a user may see: a question, or the business figures.
  tabs: tabs({ ask: needed('ai.tab.ask'), business: needed('ai.tab.business'), customers: 'ai.tab.customers' }, { required: true, gap: 4 }),

  // Ask
  ask: card('ai.ask.title', {
    question: needed('ai.ask.question', { fixed: true, help: true }),
    branch_id: 'ai.branch',
    submit: needed('ai.ask.submit'),
    examples: inPlace('ai.ask.examples'),
  }, { required: true }),
  answer: card('ai.ask.answerSection', {
    intro: inPlace('appDesigns.field.intro', { words: false }),
    open_report: inPlace('ai.answer.openReport'),
    tools: wordless('appDesigns.ai.howAnswered', { fixed: true }),
    usage: wordless('appDesigns.ai.budgetUsed', { fixed: true }),
  }, { required: true }),

  // Business insights
  insight_filters: filters({ period: 'ai.period', branch: 'ai.branch' }, { label: 'appDesigns.ai.businessFilters' }),
  summary: part('ai.insights.summary', { heading: inPlace('appDesigns.field.heading', { words: false }) }),
  figures: part('ai.insights.kpis', {
    heading: regionName,
    // The days they are of.
    range: inPlace('appDesigns.field.dates', { required: true, words: false }),
    net_sales: 'ai.kpi.net_sales',
    orders: 'ai.kpi.orders',
    average_ticket: 'ai.kpi.average_ticket',
    gross_sales: 'ai.kpi.gross_sales',
    returns: 'ai.kpi.returns',
    gross_profit: 'ai.kpi.gross_profit',
    margin: 'ai.kpi.margin',
  }, { required: true }),
  unusual_days: card('ai.anomalies.title'),
  margins: card('ai.signals.title'),
  movers: card('ai.movers.title', columns({ product: needed('ai.col.product'), net_sales: 'ai.col.netSales', previous: 'ai.col.previous', change: 'ai.col.change' })),
  shortage: card('ai.shortage.title', {
    reorder: inPlace('ai.shortage.reorder'),
    ...columns({ product: needed('ai.col.product'), cover: 'ai.col.cover', lead_time: 'ai.col.leadTime', suggested_buy: 'ai.col.suggestedBuy' }),
  }),
  slow_movers: card('ai.slow.title', { ...ofDays, ...columns({ product: needed('ai.col.product'), on_hand: 'ai.col.onHand', stock_value: 'ai.col.stockValue' }) }),
  calculated: part('appDesigns.ai.calculated'),

  // Customers
  customer_filters: filters({ branch: inPlace('ai.branch') }, { label: 'appDesigns.ai.customerFilters' }),
  customer_summary: part('appDesigns.ai.customerSummary', { heading: inPlace('appDesigns.field.heading') }),
  segments: card('ai.segments.title', {
    heading: regionName,
    ...ofDays,
    champions: { label: 'ai.segment.champions', help: true },
    loyal: { label: 'ai.segment.loyal', help: true },
    potential: { label: 'ai.segment.potential', help: true },
    new: { label: 'ai.segment.new', help: true },
    at_risk: { label: 'ai.segment.at_risk', help: true },
    hibernating: { label: 'ai.segment.hibernating', help: true },
  }, { required: true }),
  top_customers: card('ai.top.title', columns({ customer: needed('ai.col.customer'), segment: 'ai.col.segment', orders: 'ai.col.orders', spend: 'ai.col.spend', last_purchase: 'ai.col.lastPurchase' })),
  suggestions: card('ai.suggestions.title'),
}

export const aiInsightsLayout: PageLayout = {
  rows: [
    row('tablet', [50, 'unusual_days'], [50, 'margins']),
    row('laptop', [50, 'shortage'], [50, 'slow_movers']),
    row('laptop', [66.67, 'top_customers'], [33.33, 'suggestions']),
  ],
}
