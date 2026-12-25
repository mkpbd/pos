import { filters, header, pagination, part, tabs, wordless, type PageParts } from '@/features/app-designs/parts'

/** /reviews/questions */
export const questionsParts: PageParts = {
  header: header(),
  tabs: tabs(),
  note: part('appDesigns.part.note'),
  filters: filters({
    status: wordless('reviews.q.statusLabel'),
    product: wordless('reviews.product.filter'),
    search: 'appDesigns.field.search',
  }),
  table: part('appDesigns.part.list', {}, { required: true, gap: 0 }),
  pagination,
}
