import { columns, header, inPlace, needed, part, tabs, wordless, type PageParts } from '@/features/app-designs/parts'

/** /storefront/shipping: every zone is a card with the same buttons and the table of its methods. */
export const shippingParts: PageParts = {
  header: header(),
  tabs: tabs(),
  intro: part('appDesigns.part.intro', {
    note: 'appDesigns.field.description',
    create: 'shipping.zones.new',
  }),
  // It also says that the zones load, or that they could not.
  zones: part('appDesigns.shipping.zones', {
    // It says where nobody can order now, so it is always seen.
    uncovered: needed('appDesigns.shipping.uncovered', { words: false, fixed: true }),
    edit_zone: needed('shipping.zones.edit'),
    areas: wordless('shipping.zones.areas'),
    delete_zone: wordless('appDesigns.shipping.deleteZone'),
    ...columns({
      method: needed('shipping.zones.col.method'),
      fee: needed('shipping.zones.col.fee'),
      cod: 'shipping.zones.col.cod',
      eta: 'shipping.zones.col.eta',
      status: 'shipping.status',
      actions: needed('shipping.actions', { words: false }),
    }),
    add_method: inPlace('shipping.zones.addMethod'),
  }, { required: true, gap: 0 }),
}
