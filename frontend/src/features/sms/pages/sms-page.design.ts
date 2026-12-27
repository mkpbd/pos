import type { AdminMessageKey } from '@/i18n/types'
import { card, columns, header, inPlace, needed, part, type PageLayout, type PageParts } from '@/features/app-designs/parts'

/** An input of the gateway: it has one place among the others. */
const input = (label: AdminMessageKey) => inPlace(label, { help: true })

/**
 * /settings/sms: nowhere else can the gateway and the texts be set, so these two cards stay. A setting
 * or a text that is left out keeps what is saved, and shows when it has an error.
 */
export const smsParts: PageParts = {
  header: header(),
  usage: part('appDesigns.sms.usage'),
  // It also says that the settings load, or that they could not.
  gateway: card('sms.gateway.title', {
    ready: needed('appDesigns.sms.ready', { words: false, fixed: true }),
    is_enabled: needed('sms.gateway.enabled', { fixed: true, help: true }),
    driver: needed('sms.gateway.sendThrough', { fixed: true }),
    // From here to the phone format: only with a gateway of the shop's own.
    http_url: needed('sms.gateway.url', { fixed: true, help: true }),
    http_method: inPlace('sms.gateway.method'),
    http_body: inPlace('sms.gateway.body'),
    param_to: needed('sms.gateway.paramTo', { fixed: true, help: true }),
    param_message: needed('sms.gateway.paramMessage', { fixed: true, help: true }),
    param_sender: input('sms.gateway.paramSender'),
    param_api_key: input('sms.gateway.paramApiKey'),
    api_key: input('sms.gateway.apiKey'),
    sender_id: input('sms.gateway.senderId'),
    phone_format: inPlace('sms.gateway.phoneFormat'),
    extra_params: input('sms.gateway.extra'),
    success_contains: input('sms.gateway.success'),
    monthly_limit: input('sms.gateway.limit'),
    discard: needed('sms.discard'),
    save: needed('sms.gateway.save'),
  }, { required: true }),
  test: card('sms.test.title', {
    phone: needed('sms.test.phone', { fixed: true }),
    message: inPlace('sms.test.message'),
    send: needed('sms.test.send', { fixed: true }),
  }),
  templates: card('sms.templates.title', {
    order_placed: { label: 'sms.purpose.order_placed', help: true },
    order_confirmed: { label: 'sms.purpose.order_confirmed', help: true },
    order_shipped: { label: 'sms.purpose.order_shipped', help: true },
    order_delivered: { label: 'sms.purpose.order_delivered', help: true },
    order_cancelled: { label: 'sms.purpose.order_cancelled', help: true },
    order_ready: { label: 'sms.purpose.order_ready', help: true },
    sale_receipt: { label: 'sms.purpose.sale_receipt', help: true },
    due_reminder: { label: 'sms.purpose.due_reminder', help: true },
    cart_reminder: { label: 'sms.purpose.cart_reminder', help: true },
    batch_recall: { label: 'sms.purpose.batch_recall', help: true },
    birthday_points: { label: 'sms.purpose.birthday_points', help: true },
    layaway_due: { label: 'sms.purpose.layaway_due', help: true },
    discard: needed('sms.discard', { fixed: true }),
    save: needed('sms.templates.save', { fixed: true }),
  }, { required: true }),
  log: card('sms.log.title', {
    status_filter: 'appDesigns.field.statusFilter',
    type_filter: 'appDesigns.sms.typeFilter',
    search: 'sms.log.phone',
    from: 'sms.log.from',
    to: 'sms.log.to',
    ...columns({
      when: needed('sms.log.when'),
      recipient: needed('appDesigns.sms.recipient'),
      type: 'sms.log.type',
      message: 'sms.log.message',
      parts: 'sms.log.parts',
      status: 'sms.log.status',
    }),
  }, { gap: 0 }),
}

export const smsLayout: PageLayout = { width: '56rem' }
