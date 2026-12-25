import { filters, header, list, needed, pagination, wordless, type PageParts } from '@/features/app-designs/parts'

/** /suppliers */
export const suppliersParts: PageParts = {
  header: header({
    export: wordless('appDesigns.field.export'),
    import: 'appDesigns.field.import',
    create: 'suppliers.new',
  }),
  filters: filters({
    search: 'appDesigns.field.search',
    archived: 'suppliers.archived',
  }),
  table: list({
    code: 'suppliers.col.code',
    name: needed('suppliers.col.name'),
    contact: 'suppliers.col.contact',
    terms: 'suppliers.col.terms',
    balance: 'suppliers.col.balanceOwed',
    status: 'suppliers.col.status',
    actions: needed('suppliers.col.actions', { words: false }),
  }),
  pagination,
}
