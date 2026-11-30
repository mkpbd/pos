/** `permission`: required to see the tab, or any of a list. */
export type SectionTab = { to: string; label: string; permission?: string | string[] }

export const INVENTORY_TABS: SectionTab[] = [
  { to: '/inventory', label: 'Stock' },
  // ST2d: the serial number register, and stock value as of a past date (needs cost access, like the API).
  { to: '/inventory/serials', label: 'Serial numbers' },
  { to: '/inventory/valuation', label: 'Valuation', permission: 'products.view_cost' },
  { to: '/inventory/batches', label: 'Batches & expiry' },
  // SC6: act on expiring stock (return / write off), and recalled batches.
  { to: '/inventory/near-expiry', label: 'Near expiry' },
  { to: '/inventory/recalls', label: 'Recalls' },
  { to: '/inventory/movements', label: 'Movements' },
  { to: '/inventory/adjustments', label: 'Adjustments' },
  { to: '/inventory/transfers', label: 'Transfers' },
  // SC9: kits built from components (and broken back down).
  { to: '/inventory/assemblies', label: 'Assemblies' },
  { to: '/inventory/stocktakes', label: 'Stocktakes', permission: ['inventory.view', 'inventory.stocktake'] },
  // SC7: shelf / bin locations per store.
  { to: '/inventory/locations', label: 'Locations' },
  { to: '/inventory/settings', label: 'Settings', permission: 'inventory.manage' },
]

/** Requesters and approvers may lack purchases.view, so every tab names its permission. */
export const PURCHASING_TABS: SectionTab[] = [
  { to: '/purchasing/orders', label: 'Purchase orders', permission: 'purchases.view' },
  { to: '/purchasing/requisitions', label: 'Requisitions', permission: ['purchases.view', 'purchases.request', 'purchases.approve', 'purchases.approve_high'] },
  // SC6: write-offs over the approval limit wait here too.
  { to: '/purchasing/approvals', label: 'Approvals', permission: ['purchases.approve', 'purchases.approve_high', 'inventory.approve_write_off'] },
  { to: '/purchasing/rfqs', label: 'RFQs', permission: 'purchases.view' },
  { to: '/purchasing/reorder', label: 'Reorder', permission: 'purchases.view' },
  { to: '/purchasing/demand-events', label: 'Demand events', permission: 'purchases.view' },
  { to: '/purchasing/expected-deliveries', label: 'Expected deliveries', permission: 'purchases.view' },
  { to: '/purchasing/receipts', label: 'Receipts', permission: 'purchases.view' },
  { to: '/purchasing/returns', label: 'Returns', permission: 'purchases.view' },
  { to: '/purchasing/landed-costs', label: 'Landed costs', permission: 'purchases.view' },
  { to: '/purchasing/bills', label: 'Bills to pay', permission: 'purchases.view' },
  { to: '/purchasing/payments', label: 'Supplier payments', permission: 'purchases.view' },
  { to: '/purchasing/supplier-refunds', label: 'Supplier refunds', permission: 'purchases.view' },
  { to: '/purchasing/supplier-performance', label: 'Supplier performance', permission: 'purchases.view' },
  { to: '/purchasing/settings', label: 'Settings', permission: 'purchases.settings' },
]

export const REGISTER_TABS: SectionTab[] = [
  { to: '/cash-registers', label: 'Registers' },
  { to: '/cash-registers/sessions', label: 'Sessions' },
]

export const PAYMENTS_TABS: SectionTab[] = [
  { to: '/payments', label: 'Payments ledger' },
  { to: '/payments/customers', label: 'Customer payments' },
]

/** ACC1: the books. Opening balances and settings change them, so they need accounting.manage. */
export const ACCOUNTING_TABS: SectionTab[] = [
  { to: '/accounting', label: 'Chart of accounts' },
  { to: '/accounting/journals', label: 'Journals' },
  { to: '/accounting/ledger', label: 'Account ledger' },
  // ACC2: bank reconciliation of the money accounts.
  { to: '/accounting/reconciliations', label: 'Reconcile' },
  { to: '/accounting/opening-balances', label: 'Opening balances', permission: 'accounting.manage' },
  { to: '/accounting/settings', label: 'Settings', permission: 'accounting.manage' },
]

export const AUDIT_TABS: SectionTab[] = [
  { to: '/audit-log', label: 'Changes' },
  { to: '/audit-log/sign-ins', label: 'Sign-ins' },
]
