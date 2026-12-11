/**
 * Every admin list that can be exported to Excel / CSV / PDF (X1; CSV since Phase 7).
 *
 * `endpoint` is the list's own API endpoint (GET, relative to /api/v1); the export is the
 * same request plus `export=xlsx|csv|pdf`, so filters, search and sort carry over unchanged.
 * `route` is the admin page that shows the Export menu, or null when the list lives inside
 * another screen (`screen` says where) — e.g. a statement sheet or the promotion report.
 * Endpoints with `:param` segments are filled from ExportMenu's `pathParams`.
 */
export type ExportableList = {
  /** Human name, used in the menu's accessible label and the fallback filename. */
  label: string
  endpoint: string
  route: string | null
  screen?: string
}

export const EXPORTABLE_LISTS = {
  sales: { label: 'Sales', endpoint: '/sales', route: '/sales' },
  saleReturns: { label: 'Sales returns', endpoint: '/returns', route: '/returns' },
  webOrders: { label: 'Web orders', endpoint: '/web-orders', route: '/web-orders' },
  webReturns: { label: 'Web returns', endpoint: '/web-order-returns', route: '/web-returns' },
  codRemittances: { label: 'COD remittances', endpoint: '/cod-remittances', route: '/cod-remittances' },
  promotions: { label: 'Promotions', endpoint: '/promotions', route: '/promotions' },
  promotionReport: { label: 'Promotion report', endpoint: '/promotions/:id/report', route: null, screen: 'Promotion page → Report tab' },
  reviews: { label: 'Reviews', endpoint: '/reviews', route: '/reviews' },
  registerSessions: { label: 'Register sessions', endpoint: '/register-sessions', route: '/cash-registers/sessions' },
  payments: { label: 'Payments', endpoint: '/payments', route: '/payments' },
  customerPayments: { label: 'Customer payments', endpoint: '/customer-payments', route: '/payments/customers' },
  expenses: { label: 'Expenses and income', endpoint: '/expenses', route: '/expenses' },
  products: { label: 'Products', endpoint: '/products', route: '/products' },
  stock: { label: 'Stock levels', endpoint: '/inventory/stock', route: '/inventory' },
  batches: { label: 'Batches and expiry', endpoint: '/inventory/batches', route: '/inventory/batches' },
  // SC6: the near-expiry worklist (days / store / supplier filters carry over).
  nearExpiry: { label: 'Near expiry', endpoint: '/inventory/near-expiry', route: '/inventory/near-expiry' },
  valuation: { label: 'Stock valuation', endpoint: '/inventory/valuation', route: '/inventory/valuation' },
  movements: { label: 'Stock movements', endpoint: '/inventory/movements', route: '/inventory/movements' },
  adjustments: { label: 'Stock adjustments', endpoint: '/inventory/adjustments', route: '/inventory/adjustments' },
  transfers: { label: 'Stock transfers', endpoint: '/inventory/transfers', route: '/inventory/transfers' },
  stocktakeLines: { label: 'Stocktake count', endpoint: '/inventory/stocktakes/:id/lines', route: null, screen: 'Inventory → Stocktakes → stocktake page' },
  purchaseOrders: { label: 'Purchase orders', endpoint: '/purchasing/orders', route: '/purchasing/orders' },
  purchaseRequisitions: { label: 'Purchase requisitions', endpoint: '/purchasing/requisitions', route: '/purchasing/requisitions' },
  rfqs: { label: 'Requests for quotation', endpoint: '/purchasing/rfqs', route: '/purchasing/rfqs' },
  approvals: { label: 'Waiting for approval', endpoint: '/purchasing/approvals', route: '/purchasing/approvals' },
  reorderSuggestions: { label: 'Reorder suggestions', endpoint: '/purchasing/reorder-suggestions', route: '/purchasing/reorder' },
  supplierCatalog: { label: 'Supplier catalog', endpoint: '/purchasing/supplier-products', route: null, screen: 'Suppliers → supplier page → Catalog tab' },
  // SC5: open purchase orders by expected date (view / supplier / branch filters carry over).
  expectedDeliveries: { label: 'Expected deliveries', endpoint: '/purchasing/expected-deliveries', route: '/purchasing/expected-deliveries' },
  goodsReceipts: { label: 'Goods receipts', endpoint: '/purchasing/receipts', route: '/purchasing/receipts' },
  purchaseReturns: { label: 'Purchase returns', endpoint: '/purchasing/returns', route: '/purchasing/returns' },
  landedCostVouchers: { label: 'Landed cost vouchers', endpoint: '/purchasing/landed-cost-vouchers', route: '/purchasing/landed-costs' },
  supplierPerformance: { label: 'Supplier performance', endpoint: '/purchasing/supplier-performance', route: '/purchasing/supplier-performance' },
  // SC4a: bills by due date (status / due / supplier / branch filters carry over).
  supplierBills: { label: 'Supplier bills', endpoint: '/purchasing/supplier-bills', route: '/purchasing/bills' },
  supplierPayments: { label: 'Supplier payments', endpoint: '/purchasing/payments', route: '/purchasing/payments' },
  supplierRefunds: { label: 'Supplier refunds', endpoint: '/purchasing/supplier-refunds', route: '/purchasing/supplier-refunds' },
  supplierStatement: { label: 'Supplier statement', endpoint: '/purchasing/suppliers/:id/statement', route: null, screen: 'Suppliers → Statement sheet' },
  customers: { label: 'Customers', endpoint: '/customers', route: '/customers' },
  customerStatement: { label: 'Customer statement', endpoint: '/customers/:id/statement', route: null, screen: 'Customers → Account sheet' },
  suppliers: { label: 'Suppliers', endpoint: '/suppliers', route: '/suppliers' },
  contactMessages: { label: 'Contact messages', endpoint: '/cms/contact-messages', route: '/content/messages' },
  // With `form`: one column per field label of that form; without: an "Answers" summary column (B8b).
  formSubmissions: { label: 'Form submissions', endpoint: '/forms/submissions', route: '/content/forms' },
  newsletterSubscribers: { label: 'Newsletter subscribers', endpoint: '/cms/newsletter-subscribers', route: '/content/newsletter' },
  users: { label: 'Users', endpoint: '/users', route: '/users' },
  // HR1: the staff list (no NID / bank / wallet numbers in the file).
  employees: { label: 'Employees', endpoint: '/hr/employees', route: '/hr/employees' },
  auditLog: { label: 'Audit log', endpoint: '/audit-logs', route: '/audit-log' },
  // ACC1: opening and closing rows included.
  accountLedger: { label: 'Account ledger', endpoint: '/accounting/ledger/:account', route: null, screen: 'Accounting → Account ledger' },
  // ACC3b: laid out at the screen's view level (`level`, `hide_zero`).
  financialStatement: { label: 'Financial statement', endpoint: '/accounting/statements/:statement', route: null, screen: 'Accounting → Financial reports' },
  report: { label: 'Report', endpoint: '/reports/:key', route: null, screen: 'Reports → any report page' },
} as const satisfies Record<string, ExportableList>

export type ExportListKey = keyof typeof EXPORTABLE_LISTS

export type ExportFormat = 'xlsx' | 'pdf' | 'csv'

/** Formats every list offers (CSV since Phase 7: UTF-8 with BOM, opens in Excel with Bangla intact). */
export const DEFAULT_EXPORT_FORMATS: readonly ExportFormat[] = ['xlsx', 'csv', 'pdf']

/** The list endpoint with its `:param` segments filled in (URL-encoded). */
export function exportEndpoint(list: ExportListKey, pathParams: Record<string, string> = {}): string {
  return EXPORTABLE_LISTS[list].endpoint.replace(/:([A-Za-z_]+)/g, (_, name: string) => {
    const value = pathParams[name]
    if (value === undefined || value === '') throw new Error(`Export of ${list} needs the "${name}" path parameter`)
    return encodeURIComponent(value)
  })
}

const slugify = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

/** Used only when the server sends no Content-Disposition filename. A title with no Latin letters (Bangla) falls back to the list's English name. */
export function fallbackExportFilename(list: ExportListKey, format: ExportFormat, title?: string): string {
  const slug = (title === undefined ? '' : slugify(title)) || slugify(EXPORTABLE_LISTS[list].label)
  return `${slug}.${format}`
}
