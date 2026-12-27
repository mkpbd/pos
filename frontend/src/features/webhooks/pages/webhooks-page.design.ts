import { columns, header, inPlace, locked, lockedCard, needed, wordless, type PageLayout, type PageParts } from '@/features/app-designs/parts'

/** /settings/webhooks: where the shop's sales and orders are sent, and with which secret, so nothing can be left out. Its windows keep their look. */
export const webhooksParts: PageParts = {
  header: header({ add: needed('webhooks.add') }),
  // It also says that they load, that they could not, or that there are none.
  endpoints: lockedCard('webhooks.endpoints', {
    ...columns({
      url: 'webhooks.url',
      events: 'webhooks.events',
      last_delivery: 'webhooks.lastDelivery',
      actions: wordless('webhooks.actions'),
    }),
    test: inPlace('webhooks.test'),
    edit: inPlace('webhooks.editShort'),
    new_secret: inPlace('webhooks.newSecret'),
    delete: inPlace('webhooks.delete'),
  }),
  // The text below its heading is the address of the chosen endpoint. The page numbers belong to it.
  deliveries: locked('webhooks.deliveries', {
    heading: inPlace('appDesigns.field.heading'),
    status_filter: inPlace('appDesigns.field.statusFilter'),
    ...columns({
      when: 'webhooks.when',
      event: 'webhooks.event',
      status: 'webhooks.status',
      actions: wordless('webhooks.actions'),
    }),
    view: inPlace('webhooks.view'),
    retry: inPlace('webhooks.retry'),
  }),
  signature: lockedCard('webhooks.verifyTitle'),
}

export const webhooksLayout: PageLayout = { width: '64rem' }
