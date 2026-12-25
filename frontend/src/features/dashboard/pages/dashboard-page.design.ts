import { card, filters, header, inPlace, needed, part, row, type PageLayout, type PageParts } from '@/features/app-designs/parts'

/** /dashboard */
export const dashboardParts: PageParts = {
  header: header({
    reports: 'dashboard.allReports',
  }),
  filters: filters({
    // The days the figures are of: nothing else says them.
    dates: needed('appDesigns.field.dates', { words: false }),
    branch: 'dashboard.branch',
  }, { label: 'dashboard.filters', required: true }),
  // The figures by `KPIS`; the help text is what their info button says.
  figures: part('dashboard.keyFigures', {
    total_sales: { label: 'dashboard.kpi.total_sales', help: true },
    today_revenue: { label: 'dashboard.kpi.today_revenue', help: true },
    orders_count: { label: 'dashboard.kpi.orders_count', help: true },
    gross_profit: { label: 'dashboard.kpi.gross_profit', help: true },
    average_ticket: { label: 'dashboard.kpi.average_ticket', help: true },
    returns_amount: { label: 'dashboard.kpi.returns_amount', help: true },
  }, { required: true }),
  trend: card('dashboard.trend.title'),
  channels: part('dashboard.channel.title', {
    heading: inPlace('appDesigns.field.heading'),
  }),
  branches: part('dashboard.byBranch.title', {
    heading: inPlace('appDesigns.field.heading'),
  }),
  top_products: card('dashboard.top.title', {
    full_report: inPlace('dashboard.top.fullReport'),
  }),
  low_stock: card('dashboard.lowStock.title', {
    intro: inPlace('appDesigns.field.intro', { words: false }),
    reorder: inPlace('dashboard.lowStock.reorder'),
    open_reorder: inPlace('dashboard.lowStock.open'),
  }),
  recent: card('dashboard.recent.title'),
}

export const dashboardLayout: PageLayout = {
  rows: [
    row('tablet', [66.67, 'trend'], [33.33, 'channels', 'branches']),
    row('tablet', [33.33, 'top_products'], [33.33, 'low_stock'], [33.34, 'recent']),
  ],
}
