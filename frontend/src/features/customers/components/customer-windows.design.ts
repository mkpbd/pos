import { fields, needed, windowButtons, windowHead, windowPart, type PageParts } from '@/features/app-designs/parts'

/*
 * U5b: the windows of the Customers page (features/app-designs/windows.ts). An input's id is its
 * name in the form, a button's the one its `PageItem` has.
 */

/** One customer, new or edited (./customer-dialog.tsx). Its title says the customer's name. */
export const customerWindowParts: PageParts = {
  header: windowHead('live'),
  form: windowPart(
    'appDesigns.part.windowForm',
    fields({
      name: needed('customers.form.name'),
      phone: 'customers.form.phone',
      email: 'customers.form.email',
      tax_number: 'customers.form.bin',
      date_of_birth: 'customers.form.dateOfBirth',
      address: 'customers.form.address',
      customer_group_id: 'customers.form.group',
      credit_limit: 'customers.form.creditLimit',
      // Its help text says whose balance changes.
      opening_balance: { label: 'customers.form.openingBalance', help: undefined },
      is_active: { label: 'customers.form.active', help: undefined },
      notes: 'customers.form.notes',
    }),
    { required: true },
  ),
  footer: windowButtons({ cancel: 'appDesigns.field.cancel', submit: needed('appDesigns.field.submit', { words: false }) }),
}

/** One customer group, new or edited: the shared window for a small record (features/catalog/components/catalog-record-dialog.tsx). */
export const customerGroupWindowParts: PageParts = {
  header: windowHead('live', false),
  form: windowPart(
    'appDesigns.part.windowForm',
    fields({
      name: needed('customers.groups.name'),
      description: 'customers.groups.description',
      discount_percent: 'customers.groups.discount',
      price_level: 'customers.groups.priceLevel',
      credit_limit: 'customers.form.creditLimit',
      credit_days: 'customers.groups.creditDays',
    }),
    { required: true },
  ),
  footer: windowButtons({ cancel: 'appDesigns.field.cancel', submit: needed('appDesigns.field.submit', { words: false }) }),
}
