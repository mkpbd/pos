import { header, list, needed, tabs, type PageParts } from '@/features/app-designs/parts'

/** /inventory/recalls */
export const recallsParts: PageParts = {
  header: header(),
  tabs: tabs(),
  table: list({
    product: needed('inventory.col.product'),
    batch: needed('inventory.col.batch'),
    reason: 'inventory.col.reason',
    recalled: 'inventory.recalls.recalled',
    on_hand: 'inventory.col.onHand',
    texted: 'inventory.recalls.texted',
    sales: 'inventory.recalls.sales',
  }),
}
