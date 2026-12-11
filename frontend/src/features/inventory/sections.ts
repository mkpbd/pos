import type { AdminMessageKey } from '@/i18n/types'

/** `label`: the dictionary key of the tab's name (BN1). `permission`: required to see the tab, or any of a list. */
export type SectionTab = { to: string; label: AdminMessageKey; permission?: string | string[] }

export const INVENTORY_TABS: SectionTab[] = [
  { to: '/inventory', label: 'nav.tab.inventory.stock' },
  // ST2d: the serial number register, and stock value as of a past date (needs cost access, like the API).
  { to: '/inventory/serials', label: 'nav.tab.inventory.serials' },
  { to: '/inventory/valuation', label: 'nav.tab.inventory.valuation', permission: 'products.view_cost' },
  { to: '/inventory/batches', label: 'nav.tab.inventory.batches' },
  // SC6: act on expiring stock (return / write off), and recalled batches.
  { to: '/inventory/near-expiry', label: 'nav.tab.inventory.nearExpiry' },
  { to: '/inventory/recalls', label: 'nav.tab.inventory.recalls' },
  { to: '/inventory/movements', label: 'nav.tab.inventory.movements' },
  { to: '/inventory/adjustments', label: 'nav.tab.inventory.adjustments' },
  { to: '/inventory/transfers', label: 'nav.tab.inventory.transfers' },
  // SC9: kits built from components (and broken back down).
  { to: '/inventory/assemblies', label: 'nav.tab.inventory.assemblies' },
  { to: '/inventory/stocktakes', label: 'nav.tab.inventory.stocktakes', permission: ['inventory.view', 'inventory.stocktake'] },
  // SC7: shelf / bin locations per store.
  { to: '/inventory/locations', label: 'nav.tab.inventory.locations' },
  { to: '/inventory/settings', label: 'nav.tab.settings', permission: 'inventory.manage' },
]

/** Requesters and approvers may lack purchases.view, so every tab names its permission. */
export const PURCHASING_TABS: SectionTab[] = [
  { to: '/purchasing/orders', label: 'nav.tab.purchasing.orders', permission: 'purchases.view' },
  { to: '/purchasing/requisitions', label: 'nav.tab.purchasing.requisitions', permission: ['purchases.view', 'purchases.request', 'purchases.approve', 'purchases.approve_high'] },
  // SC6: write-offs over the approval limit wait here too.
  { to: '/purchasing/approvals', label: 'nav.tab.purchasing.approvals', permission: ['purchases.approve', 'purchases.approve_high', 'inventory.approve_write_off'] },
  { to: '/purchasing/rfqs', label: 'nav.tab.purchasing.rfqs', permission: 'purchases.view' },
  { to: '/purchasing/reorder', label: 'nav.tab.purchasing.reorder', permission: 'purchases.view' },
  { to: '/purchasing/demand-events', label: 'nav.tab.purchasing.demandEvents', permission: 'purchases.view' },
  { to: '/purchasing/expected-deliveries', label: 'nav.tab.purchasing.expectedDeliveries', permission: 'purchases.view' },
  { to: '/purchasing/receipts', label: 'nav.tab.purchasing.receipts', permission: 'purchases.view' },
  { to: '/purchasing/returns', label: 'nav.tab.purchasing.returns', permission: 'purchases.view' },
  { to: '/purchasing/landed-costs', label: 'nav.tab.purchasing.landedCosts', permission: 'purchases.view' },
  { to: '/purchasing/bills', label: 'nav.tab.purchasing.bills', permission: 'purchases.view' },
  { to: '/purchasing/payments', label: 'nav.tab.purchasing.payments', permission: 'purchases.view' },
  { to: '/purchasing/supplier-refunds', label: 'nav.tab.purchasing.refunds', permission: 'purchases.view' },
  { to: '/purchasing/supplier-performance', label: 'nav.tab.purchasing.performance', permission: 'purchases.view' },
  { to: '/purchasing/settings', label: 'nav.tab.settings', permission: 'purchases.settings' },
]

export const REGISTER_TABS: SectionTab[] = [
  { to: '/cash-registers', label: 'nav.tab.registers.registers' },
  { to: '/cash-registers/sessions', label: 'nav.tab.registers.sessions' },
]

export const PAYMENTS_TABS: SectionTab[] = [
  { to: '/payments', label: 'nav.tab.payments.ledger' },
  { to: '/payments/customers', label: 'nav.tab.payments.customers' },
]

/** ACC1: the books. Opening balances and settings change them, so they need accounting.manage. */
export const ACCOUNTING_TABS: SectionTab[] = [
  { to: '/accounting', label: 'nav.tab.accounting.chart' },
  { to: '/accounting/journals', label: 'nav.tab.accounting.journals' },
  { to: '/accounting/ledger', label: 'nav.tab.accounting.ledger' },
  // ACC3b: financial position and profit & loss from the journals.
  { to: '/accounting/statements', label: 'nav.tab.accounting.statements' },
  // ACC2: bank reconciliation of the money accounts.
  { to: '/accounting/reconciliations', label: 'nav.tab.accounting.reconcile' },
  { to: '/accounting/opening-balances', label: 'nav.tab.accounting.openingBalances', permission: 'accounting.manage' },
  // ACC3a: which account each automatic posting uses.
  { to: '/accounting/mapping', label: 'nav.tab.accounting.mapping' },
  { to: '/accounting/settings', label: 'nav.tab.settings', permission: 'accounting.manage' },
]

export const AUDIT_TABS: SectionTab[] = [
  { to: '/audit-log', label: 'nav.tab.audit.changes' },
  { to: '/audit-log/sign-ins', label: 'nav.tab.audit.signIns' },
]
