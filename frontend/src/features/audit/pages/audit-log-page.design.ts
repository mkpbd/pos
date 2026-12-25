import { filters, header, list, needed, pagination, tabs, wordless, type PageParts } from '@/features/app-designs/parts'

/** /audit-log */
export const auditLogParts: PageParts = {
  header: header({
    export: wordless('appDesigns.field.export'),
  }),
  tabs: tabs(),
  filters: filters({
    action: 'audit.action',
    from: 'audit.from',
    to: 'audit.to',
  }),
  table: list({
    details: wordless('audit.col.details'),
    when: needed('audit.col.when'),
    action: 'audit.col.action',
    subject: 'audit.col.subject',
  }),
  pagination,
}
