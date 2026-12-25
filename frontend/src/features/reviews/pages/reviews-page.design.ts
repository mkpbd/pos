import { filters, header, pagination, part, tabs, wordless, type PageParts } from '@/features/app-designs/parts'

/** /reviews */
export const reviewsParts: PageParts = {
  header: header({
    export: wordless('appDesigns.field.export'),
  }),
  tabs: tabs(),
  note: part('appDesigns.part.note'),
  filters: filters({
    status: wordless('reviews.statusLabel'),
    rating: wordless('reviews.filterRating'),
    search: 'appDesigns.field.search',
  }),
  table: part('appDesigns.part.list', {}, { required: true, gap: 0 }),
  pagination,
}
