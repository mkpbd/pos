import { filters, header, list, needed, pagination, tabs, wordless, type PageParts } from '@/features/app-designs/parts'

/** /purchasing/expected-deliveries */
export const expectedDeliveriesParts: PageParts = {
  header: header({
    export: wordless('appDesigns.field.export'),
  }),
  tabs: tabs(),
  filters: filters({
    view: wordless('purchasing.deliveries.which'),
    supplier: wordless('purchasing.col.supplier'),
    branch: wordless('purchasing.branch'),
  }),
  table: list({
    order: needed('purchasing.deliveries.order'),
    supplier: 'purchasing.col.supplier',
    branch: 'purchasing.branch',
    expected: 'purchasing.deliveries.expected',
    late: 'purchasing.deliveries.late',
    open_lines: 'purchasing.deliveries.openLines',
    open_qty: 'purchasing.deliveries.openQty',
    open_value: 'purchasing.deliveries.openValue',
    last_follow_up: 'purchasing.deliveries.lastFollowUp',
    reminders: 'purchasing.deliveries.reminders',
    actions: needed('purchasing.col.actions', { words: false }),
  }),
  pagination,
}
