import { card, fields, header, inPlace, needed, row, tabs, wordless, type PageLayout, type PageParts } from '@/features/app-designs/parts'

/**
 * /storefront: each card is the only place for its settings, so all of them stay. A setting can be
 * left out where the store keeps what is saved; what a form does not take empty cannot.
 */
export const storeSettingsParts: PageParts = {
  header: header(),
  tabs: tabs(),
  // It also says that the settings load, or that they could not.
  status: card('storeAdmin.status.title', {
    is_enabled: needed('storeAdmin.status.switch'),
    state: needed('appDesigns.storeSettings.state', { words: false }),
    address: wordless('appDesigns.storeSettings.address'),
  }, { required: true }),
  domains: card('storeAdmin.domains.title', {
    make_primary: inPlace('storeAdmin.domains.makePrimary'),
    remove: inPlace('appDesigns.storeSettings.removeDomain', { words: false }),
    opens_on: inPlace('storeAdmin.domains.opensOn'),
    host: needed('storeAdmin.domains.new', { fixed: true, help: true }),
    add: needed('storeAdmin.domains.add', { fixed: true }),
  }, { required: true }),
  details: card('storeAdmin.details.title', {
    ...fields({ site_name: needed('storeAdmin.details.name'), meta_description: 'storeAdmin.details.meta' }),
    save: needed('storeAdmin.details.save', { fixed: true }),
  }, { required: true }),
  search: card('storeAdmin.search.title', {
    allow_indexing: needed('storeAdmin.search.allow', { fixed: true, help: true }),
  }, { required: true }),
  languages: card('storeAdmin.languages.title', {
    // A word of it is in Bangla on every page.
    intro: inPlace('appDesigns.field.intro', { words: false }),
    ...fields({
      bangla_enabled: needed('storeAdmin.languages.offer'),
      // Its help text says why it cannot be chosen.
      default_locale: { label: 'storeAdmin.languages.default', help: undefined },
      bangla_digits: 'storeAdmin.languages.digits',
    }),
  }, { required: true }),
  sharing: card('storeAdmin.sharing.title', {
    ...fields({
      share_buttons: 'storeAdmin.sharing.showShare',
      whatsapp_number: needed('storeAdmin.sharing.number'),
      whatsapp_order_button: 'storeAdmin.sharing.orderLabel',
      whatsapp_chat_button: 'storeAdmin.sharing.chatLabel',
    }),
    // Both stand with the number.
    save_number: needed('storeAdmin.sharing.saveNumber', { fixed: true }),
    try_link: inPlace('appDesigns.storeSettings.tryLink', { words: false }),
  }, { required: true }),
  availability: card('storeAdmin.fulfilment.title', {
    fulfilment_store_id: needed('storeAdmin.fulfilment.store', { fixed: true, help: true }),
  }, { required: true }),
  checkout: card('storeAdmin.checkout.title', {
    guest_checkout_enabled: needed('storeAdmin.checkout.guest', { fixed: true }),
    checkout_email: inPlace('storeAdmin.checkout.email'),
    checkout_phone_verification: inPlace('storeAdmin.checkout.verify'),
    checkout_division: 'storeAdmin.checkout.division',
    checkout_area: 'storeAdmin.checkout.area',
    checkout_postcode: 'storeAdmin.checkout.postcode',
    checkout_notes: 'storeAdmin.checkout.notes',
    field_names: inPlace('storeAdmin.checkout.names.title', { help: true }),
    save_names: needed('storeAdmin.checkout.names.save', { fixed: true }),
    custom_fields: inPlace('storeAdmin.checkout.custom.title', { help: true }),
    add_field: needed('storeAdmin.checkout.custom.add', { fixed: true }),
    save_fields: needed('storeAdmin.checkout.custom.save', { fixed: true }),
    return_window_days: inPlace('storeAdmin.returns.window', { help: true }),
    save_return_window: needed('storeAdmin.returns.save', { fixed: true }),
  }, { required: true }),
  shopper_emails: card('storeAdmin.shopperEmails.title', {
    ...fields({
      cart_reminders: { label: 'storeAdmin.shopperEmails.remind', help: undefined },
      cart_reminder_after_hours: 'storeAdmin.shopperEmails.delay',
      summary: wordless('appDesigns.storeSettings.reminderSummary', { help: undefined }),
      email_shipped: { label: 'storeAdmin.shopperEmails.shipped', help: undefined },
      email_delivered: { label: 'storeAdmin.shopperEmails.delivered', help: undefined },
    }),
    save_delay: needed('storeAdmin.shopperEmails.saveDelay', { fixed: true }),
  }, { required: true }),
  cod_review: card('storeAdmin.codReview.title', {
    // It leads to the web orders.
    intro: inPlace('appDesigns.field.intro', { words: false }),
    ...fields({
      cod_review: needed('storeAdmin.codReview.hold', { help: undefined }),
      cod_review_min_success_rate: 'storeAdmin.codReview.rate',
      cod_review_new_numbers: 'storeAdmin.codReview.newNumbers',
    }),
    save_rate: needed('storeAdmin.codReview.saveRate', { fixed: true }),
  }, { required: true }),
  cod_advance: card('storeAdmin.codAdvance.title', {
    note: needed('appDesigns.storeSettings.advanceNote', { words: false, fixed: true }),
    ...fields({
      cod_advance: needed('storeAdmin.codAdvance.ask', { help: undefined }),
      cod_advance_amount: { label: 'storeAdmin.codAdvance.amount', help: undefined },
      // Its name says the currency.
      cod_advance_fixed: needed('storeAdmin.codAdvance.fixed', { words: false, help: undefined }),
      cod_advance_hold_hours: needed('storeAdmin.codAdvance.hours'),
    }),
    save: needed('storeAdmin.codAdvance.save', { fixed: true }),
  }, { required: true }),
}

/** UX2: the store itself on the left (address, name, search, languages); ordering rules on the right. Below each other up to a tablet. */
export const storeSettingsLayout: PageLayout = {
  rows: [row('tablet',
    [50, 'status', 'domains', 'details', 'search', 'languages', 'sharing'],
    [50, 'availability', 'checkout', 'shopper_emails', 'cod_review', 'cod_advance'],
  )],
}
