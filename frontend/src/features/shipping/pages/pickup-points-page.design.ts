import { header, list, needed, part, tabs, type PageParts } from '@/features/app-designs/parts'

/** /storefront/shipping/pickup-points */
export const pickupPointsParts: PageParts = {
  header: header(),
  tabs: tabs(),
  intro: part('appDesigns.part.intro', {
    note: 'appDesigns.field.description',
    create: 'shipping.pickupPoints.new',
  }),
  table: list({
    pickup_point: needed('shipping.pickupPoints.col.pickupPoint'),
    store: 'shipping.pickupPoints.col.store',
    instructions: 'shipping.pickupPoints.col.instructions',
    active: 'shipping.active',
    actions: needed('shipping.actions', { words: false }),
  }, { gap: 0 }),
}
