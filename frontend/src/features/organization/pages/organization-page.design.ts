import { columns, fields, header, inPlace, locked, lockedCard, type PageLayout, type PageParts } from '@/features/app-designs/parts'

/**
 * /organization: what every receipt, tax and alert goes by, so nothing can be left out. The figures
 * (who signs in with two steps, what the assistant used) are live and have nothing to change.
 */
export const organizationParts: PageParts = {
  header: header(),
  // It also says that the organization loads, or that it could not.
  details: lockedCard('organization.profile.title', fields({
    name: 'organization.field.name',
    legal_name: 'organization.field.legalName',
    tax_number: 'organization.field.taxNumber',
    email: 'organization.field.email',
    phone: 'organization.field.phone',
    timezone: 'organization.field.timezone',
    address: 'organization.field.address',
  })),
  // The text below its heading names the currency.
  pricing: locked('organization.pricing.title', {
    heading: inPlace('appDesigns.field.heading'),
    ...fields({
      tax_mode: 'organization.field.taxMode',
      base_currency: 'organization.field.baseCurrency',
    }),
  }),
  receipts: lockedCard('organization.receipts.title', fields({
    invoice_prefix: 'organization.field.invoicePrefix',
    invoice_numbering: 'organization.field.invoiceNumbering',
    receipt_language: 'organization.field.receiptLanguage',
    cash_rounding: 'organization.field.cashRounding',
    receipt_header: 'organization.field.receiptHeader',
    receipt_footer: 'organization.field.receiptFooter',
  })),
  // Not there for who may only look.
  actions: locked('appDesigns.part.windowButtons', {
    discard: 'organization.discard',
    save: 'organization.saveSettings',
  }),
  security: lockedCard('organization.security.title', {
    // Its help text says what the chosen rule means.
    two_factor_policy: inPlace('organization.security.label'),
    discard: 'organization.discard',
    save: 'organization.security.save',
  }),
  alerts: lockedCard('organization.alerts.title', {
    ...fields({
      daily_summary: 'organization.alerts.dailySummary',
      daily_summary_hour: { label: 'organization.alerts.summaryTime', help: undefined },
      expiry_alert_days: 'organization.alerts.expiryDays',
      register_open_hours: 'organization.alerts.registerHours',
      due_reminders: { label: 'organization.alerts.dueReminders', help: undefined },
      due_reminder_weekday: { label: 'organization.alerts.weekday', help: undefined },
      due_reminder_min: 'organization.alerts.minimum',
      supplier_bills_due: 'organization.alerts.supplierBills',
      supplier_bills_days_ahead: 'organization.alerts.billsDays',
      purchase_orders_overdue: 'organization.alerts.overduePos',
      write_offs_pending: 'organization.alerts.writeOffs',
    }),
    save: inPlace('organization.alerts.save'),
  }),
  ai: lockedCard('ai.settings.title', {
    enabled: inPlace('ai.settings.enable', { help: true }),
    ...fields({
      budget: 'ai.settings.budget',
      sharing: { label: 'ai.settings.sharing', help: undefined },
    }),
    discard: inPlace('ai.settings.discard'),
    save: inPlace('ai.settings.save'),
    usage: inPlace('ai.usage.title'),
    ...columns({
      feature: 'ai.usage.feature',
      requests: 'ai.usage.requests',
      tokens: 'ai.usage.tokensCol',
    }),
  }),
}

export const organizationLayout: PageLayout = { width: '56rem' }
