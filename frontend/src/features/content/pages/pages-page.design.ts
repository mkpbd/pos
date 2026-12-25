import { filters, header, list, needed, pagination, tabs, wordless, type PageParts } from '@/features/app-designs/parts'

/** /content/pages */
export const contentPagesParts: PageParts = {
  header: header({
    create: 'content.pages.new',
  }),
  tabs: tabs(),
  filters: filters({
    search: 'appDesigns.field.search',
    status: wordless('content.status'),
  }),
  table: list({
    title: needed('content.titleLabel'),
    address: 'content.address',
    layout: 'content.pages.layout',
    status: 'content.status',
    updated: 'content.pages.updated',
    design: 'content.pages.design.col',
  }),
  pagination,
}
