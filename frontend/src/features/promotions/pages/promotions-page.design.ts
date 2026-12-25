import { filters, header, list, needed, pagination, part, wordless, type PageParts } from '@/features/app-designs/parts'

/** /promotions */
export const promotionsParts: PageParts = {
  header: header({
    export: wordless('appDesigns.field.export'),
    create: 'promotions.new',
  }),
  note: part('appDesigns.part.note'),
  filters: filters({
    search: 'appDesigns.field.search',
    status: wordless('promotions.filter.status'),
    trigger: wordless('promotions.filter.trigger'),
  }),
  table: list({
    promotion: needed('promotions.col.promotion'),
    offer: 'promotions.col.offer',
    trigger: 'promotions.col.trigger',
    schedule: 'promotions.col.schedule',
    used: 'promotions.col.used',
    status: 'promotions.col.status',
  }),
  pagination,
}
