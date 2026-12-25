import { fields, needed, windowButtons, windowHead, windowPart, type PageParts } from '@/features/app-designs/parts'

/**
 * U5b: one supplier, new or edited (./supplier-dialog.tsx), opened from the list and from the
 * supplier's own page. Its title says the supplier's name. An input's id is its name in the form.
 */
export const supplierWindowParts: PageParts = {
  header: windowHead('live'),
  form: windowPart(
    'appDesigns.part.windowForm',
    fields({
      name: needed('suppliers.form.name'),
      code: 'suppliers.form.code',
      contact_person: 'suppliers.form.contact',
      phone: 'suppliers.form.phone',
      email: 'suppliers.form.email',
      tax_number: 'suppliers.form.bin',
      payment_terms_days: 'suppliers.form.terms',
      opening_balance: 'suppliers.form.opening',
      address: 'suppliers.form.address',
      notes: 'suppliers.form.notes',
      is_active: { label: 'suppliers.form.active', help: undefined },
    }),
    { required: true },
  ),
  footer: windowButtons({ cancel: 'appDesigns.field.cancel', submit: needed('appDesigns.field.submit', { words: false }) }),
}
