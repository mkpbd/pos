import { filters, header, inPlace, list, needed, pagination, part, tabs, values, wordless, type PageLayout, type PageParts } from '@/features/app-designs/parts'

/** /inventory/adjustments */
export const adjustmentsParts: PageParts = {
  header: header({
    export: wordless('appDesigns.field.export'),
    create: 'inventory.newAdjustment',
  }),
  tabs: tabs(),
  filters: filters({
    status: wordless('inventory.col.status'),
    reason: wordless('inventory.col.reason'),
    waiting: wordless('appDesigns.inventory.waiting'),
  }),
  table: list({
    number: needed('inventory.col.number'),
    reason: 'inventory.col.reason',
    store: 'inventory.col.store',
    status: 'inventory.col.status',
    lines: 'inventory.col.lines',
    posted: 'inventory.col.posted',
  }),
  pagination,
}

/** /inventory/adjustments/:adjustmentId */
export const adjustmentParts: PageParts = {
  header: header({
    back: inPlace('inventory.adjustments.back', { words: false }),
    reason: inPlace('inventory.col.reason', { words: false }),
    status: inPlace('inventory.col.status', { required: true, words: false }),
    own: inPlace('inventory.adjustments.own'),
    reject: needed('inventory.reject'),
    approve: needed('inventory.approve'),
  }),
  notice: part('appDesigns.part.note', {
    pending: inPlace('inventory.adjustments.pendingNotice'),
    rejected: inPlace('inventory.adjustments.status.rejected', { required: true, words: false }),
  }, { required: true }),
  details: part('inventory.details', values({
    store: 'inventory.col.store',
    posted: 'inventory.col.posted',
    value: 'inventory.col.valueAtCost',
    note: 'inventory.note',
  })),
  lines: list({
    product: needed('inventory.col.product'),
    batch: 'inventory.col.batch',
    counted: 'inventory.adjustments.counted',
    system: 'inventory.adjustments.system',
    difference: needed('inventory.lines.difference'),
    change: needed('inventory.col.change'),
    unit_cost: 'inventory.lines.unitCost',
    system_hint: inPlace('appDesigns.part.note'),
  }, { label: 'inventory.adjustments.lines' }),
}

export const adjustmentLayout: PageLayout = { width: '64rem' }
