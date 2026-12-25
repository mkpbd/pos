import { filters, header, pagination, part, tabs, wordless, type PageParts } from '@/features/app-designs/parts'

/** /content/messages */
export const contactMessagesParts: PageParts = {
  header: header({
    export: wordless('appDesigns.field.export'),
  }),
  tabs: tabs(),
  filters: filters({
    status: wordless('content.messages.statusTabs'),
    search: 'appDesigns.field.search',
  }),
  table: part('appDesigns.part.list', {}, { required: true, gap: 0 }),
  pagination,
}
