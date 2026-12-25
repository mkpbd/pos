import { filters, header, list, needed, pagination, wordless, type PageParts } from '@/features/app-designs/parts'

/** /imports */
export const importsParts: PageParts = {
  header: header({
    create: 'imports.new',
  }),
  filters: filters({
    type: wordless('imports.filter.type'),
    status: wordless('imports.filter.status'),
  }),
  table: list({
    file: needed('imports.col.file'),
    status: 'imports.col.status',
    rows: 'imports.col.rows',
    result: 'imports.col.result',
    by: 'imports.col.by',
  }),
  pagination,
}
