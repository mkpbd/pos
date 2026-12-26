import { filters, header, inPlace, part, wordless, type PageParts } from '@/features/app-designs/parts'

/**
 * /reports/:reportKey. One design is for every report. What a report can be filtered by and its
 * columns are the server's, and differ from one report to the next: they are no items here.
 */
export const reportParts: PageParts = {
  back: part('reports.all', {
    link: inPlace('reports.all'),
  }),
  header: header({
    export: wordless('appDesigns.field.export'),
  }),
  // A report can ask for a choice it does not run without (a store, a month).
  filters: filters({}, { required: true }),
  notes: part('appDesigns.part.note', {
    figures: wordless('appDesigns.reports.figures'),
    cost_hidden: wordless('appDesigns.reports.costHidden'),
  }, { gap: 0 }),
  // Books that are out of balance: a warning nobody may miss.
  check: part('appDesigns.reports.check', {}, { required: true, gap: 0 }),
  aging: part('reports.aging.label', {}, { gap: 0 }),
  chart: part('appDesigns.reports.chart', {}, { gap: 0 }),
  // The table or the statement, also while it loads, is empty or failed.
  table: part('appDesigns.reports.table', {}, { required: true, gap: 0 }),
  pagination: part('appDesigns.part.pagination', {
    per_page: 'reports.perPage',
  }, { required: true, gap: 0 }),
}
