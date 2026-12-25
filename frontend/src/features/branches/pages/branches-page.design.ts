import { filters, header, list, needed, pagination, type PageParts } from '@/features/app-designs/parts'

/** /branches */
export const branchesParts: PageParts = {
  header: header({
    create: 'branches.new',
  }),
  filters: filters({
    search: 'appDesigns.field.search',
  }),
  table: list({
    code: 'branches.col.code',
    name: needed('branches.col.name'),
    phone: 'branches.col.phone',
    stores: 'branches.col.stores',
    status: 'branches.col.status',
    actions: needed('branches.col.actions', { words: false }),
  }),
  pagination,
}
