import { header, list, needed, tabs, type PageParts } from '@/features/app-designs/parts'

/** /purchasing/demand-events */
export const demandEventsParts: PageParts = {
  header: header({
    create: 'supplyChain.events.add',
  }),
  tabs: tabs(),
  table: list({
    event: needed('supplyChain.events.col.event'),
    dates: 'supplyChain.events.col.dates',
    uplift: 'supplyChain.events.col.uplift',
    categories: 'supplyChain.events.col.categories',
    actions: needed('supplyChain.col.actions', { words: false }),
  }),
}
