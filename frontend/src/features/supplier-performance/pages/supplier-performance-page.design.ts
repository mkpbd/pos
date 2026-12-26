import { filters, header, list, needed, pagination, tabs, wordless, type PageParts } from '@/features/app-designs/parts'

/**
 * /purchasing/supplier-performance. The words of a heading that sorts are its button, so a design
 * can place, size or leave out such a column but not name it.
 */
export const supplierPerformanceParts: PageParts = {
  header: header({ export: wordless('appDesigns.field.export') }),
  tabs: tabs(),
  filters: filters({
    from: 'supplierPerformance.filter.from',
    to: 'supplierPerformance.filter.to',
    branch: 'supplierPerformance.filter.branch',
  }),
  table: list({
    supplier: needed('supplierPerformance.col.supplier'),
    score: wordless('supplierPerformance.col.score'),
    orders: wordless('supplierPerformance.col.orders'),
    spend: wordless('supplierPerformance.col.spend'),
    on_time_rate: wordless('supplierPerformance.col.on_time_rate'),
    fill_rate: wordless('supplierPerformance.col.fill_rate'),
    avg_lead_days: wordless('supplierPerformance.col.avg_lead_days'),
    return_rate: wordless('supplierPerformance.col.return_rate'),
    quality_rate: wordless('supplierPerformance.col.quality_rate'),
    price_change_pct: wordless('supplierPerformance.col.price_change_pct'),
    quote_response_rate: wordless('supplierPerformance.col.quote_response_rate'),
    quotes_won: wordless('supplierPerformance.col.quotes_won'),
  }),
  pagination,
}
