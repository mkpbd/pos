import { header, list, needed, part, tabs, type PageParts } from '@/features/app-designs/parts'

/** /storefront/shipping/couriers */
export const couriersParts: PageParts = {
  header: header(),
  tabs: tabs(),
  intro: part('appDesigns.part.intro', {
    note: 'appDesigns.field.description',
    create: 'shipping.couriers.new',
  }),
  table: list({
    courier: needed('shipping.couriers.col.courier'),
    tracking: 'shipping.couriers.col.tracking',
    active: 'shipping.active',
    actions: needed('shipping.actions', { words: false }),
  }, { gap: 0 }),
}
