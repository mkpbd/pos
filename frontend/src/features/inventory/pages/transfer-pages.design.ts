import { card, fields, filters, header, inPlace, list, needed, pagination, part, tabs, wordless, type PageLayout, type PageParts } from '@/features/app-designs/parts'

/** /inventory/transfers */
export const transfersParts: PageParts = {
  header: header({
    export: wordless('appDesigns.field.export'),
    request_stock: 'inventory.transfers.requestStock',
    create: 'inventory.newTransfer',
  }),
  tabs: tabs(),
  filters: filters({
    status: wordless('inventory.col.status'),
    direction: wordless('inventory.transfers.direction'),
  }),
  table: list({
    number: needed('inventory.col.number'),
    route: 'inventory.transfers.route',
    status: 'inventory.col.status',
    dispatched: 'inventory.transfers.dispatched',
    actions: needed('inventory.actions', { words: false }),
  }),
  pagination,
}

/** /inventory/transfers/request */
export const stockRequestParts: PageParts = {
  header: header({
    back: inPlace('inventory.transfers.back', { words: false }),
  }),
  required_note: part('appDesigns.part.note', {
    text: inPlace('common.requiredNote'),
  }),
  route: card('inventory.transfers.route', fields({
    from_store_id: needed('inventory.transfers.fromStore'),
    to_store_id: needed('inventory.transfers.toStore'),
    note: 'inventory.note',
  }), { required: true }),
  goods: card('inventory.transfers.goods', {}, { required: true }),
  actions: part('inventory.actions', {
    cancel: 'common.cancel',
    submit: needed('inventory.transfers.sendRequest'),
  }, { required: true }),
}
export const stockRequestLayout: PageLayout = { width: '64rem' }
