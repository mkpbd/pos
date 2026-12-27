import { header, inPlace, locked, tabs, wordless, type PageParts } from '@/features/app-designs/parts'

/**
 * /storefront/payments: how the store is paid, so no method and no setting can be left out. All
 * methods have one design; what names the method (its title, its switch, its save button) stays the page's.
 */
export const paymentMethodsParts: PageParts = {
  header: header(),
  tabs: tabs(),
  intro: locked('appDesigns.part.note', { text: inPlace('appDesigns.payments.about') }),
  // It also says that the methods load, that they could not, or that there are none.
  methods: locked('appDesigns.payments.methods', {
    display_name: { label: 'onlinePayments.displayName', help: true },
    account_number: { label: 'onlinePayments.accountNumber', help: true },
    account_type: { label: 'onlinePayments.accountTypeLabel', help: true },
    // Each method has a help text of its own.
    instructions: 'onlinePayments.instructions',
    hold_hours: { label: 'onlinePayments.holdHours', help: true },
    // Its name says the currency.
    max_order_total: wordless('onlinePayments.maxOrderTotal', { help: true }),
    translations: wordless('appDesigns.field.translations'),
    send_heading: inPlace('appDesigns.payments.sendHeading'),
    send_intro: inPlace('appDesigns.payments.sendIntro'),
  }),
}
