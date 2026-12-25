# Universal page builder: page inventory (phase 2)

Date: 2026-12-25, commit `c5a21df4`. Generated from `frontend/src/app/routes.tsx` and `frontend/src/storefront/routes.tsx`. Column and field counts cover the page and the components it uses from its own feature. They are estimates that show the size of the work.

**This is a plan, not a list of what works.** Since then 169 pages were built at level F ([U2](05-u2-all-pages.md), with the pages left out and why), the 74 list pages planned as F + I + P at all levels ([U1](04-u1-customers-pilot.md) for Customers, [U4](07-u4-list-pages.md) for the others), and so were the 31 pages for creating, editing and viewing one record and the 2 dashboards ([U5](08-u5-record-pages.md)).

## Meaning of the plan column

| Code | Level | What can be changed |
|---|---|---|
| **F** | Frame | Page title and description, width, spacing, background, extra content above and below the page. The page itself stays as one locked block |
| **I** | Items | Names, order, width and visibility of table columns, form fields, cards and tabs |
| **P** | Parts | Page blocks (filters, table, form sections, summary) placed freely in sections and columns |
| **F + I (limited)** | Protected | Frame, plus names, help text and approved styles. Items the work needs cannot be hidden or removed |
| **later** | | Print pages: they need paper rules, not screen rules |
| **none** | | Stays as it is |

A page level says what is planned after its adapter is written and tested. Anything that cannot be supported is listed by the page check, not dropped silently.

## Admin pages by type

| Type | Routes | F + I + P | F + I | F + I (limited) | later | none |
|---|---:|---:|---:|---:|---:|---:|
| List | 81 | 75 | | 5 | | 1 |
| Settings | 20 | | 15 | 5 | | |
| Details | 19 | 14 | | 5 | | |
| Create | 19 | 9 | | 10 | | |
| Transactional | 12 | | | 10 | | 2 |
| Edit | 11 | 9 | | 2 | | |
| Reports | 9 | | 9 | | | |
| Print | 3 | | | | 3 | |
| Dashboard | 2 | 2 | | | | |
| Other | 2 | | 2 | | | |
| Editor | 1 | | | | | 1 |
| **Total** | **179** | **109** | **26** | **37** | **3** | **4** |

The four sign-in pages of the admin (login, password reset and so on) and five redirects are not counted. They stay as they are.

## Store pages (33 routes)

| Route | Page | State |
|---|---|---|
| `/` | Home | Designable today |
| `/shop`, `/search`, `/category/:slug`, `/brand/:slug` | Product lists | Designable today |
| `/product/:slug` | Product | Designable today |
| `/pages/:slug`, `/p/:slug` | Content and landing pages | Designable today |
| `/blog/:slug` | Blog post | Designable today |
| `/cart` | Cart | Designable today |
| `/checkout` | Checkout | Designable today, part by part |
| `/order/:number` | Order and thank-you | Designable today, part by part |
| Not found | 404 | Designable today |
| `/blog`, `/blog/category/:slug` | Blog lists | Planned: F + I + P |
| `/wishlist`, `/track-order` | Wishlist, order tracking | Planned: F + I + P |
| `/account`, `/account/profile`, `/account/addresses`, `/account/orders`, `/account/returns`, `/account/reviews` | Account | Planned: F + I + P |
| `/account/orders/:number` | One order in the account | Planned: use the existing order design. Today it does not |
| `/newsletter/confirm`, `/newsletter/unsubscribe`, `/account/verify-email` | Results of an e-mail link | Planned: F |
| `/account/login`, `/account/register`, `/account/forgot-password`, `/account/reset-password` | Customer sign-in | Planned: F + I (limited) |
| `/receipt/:token` | Receipt | Later, with print pages |
| `/demos` | Demo gallery | None |

## Admin pages

Grouped by the first part of the route.

### accounting

| Route | Page | Type | Permission | Columns | Fields | Plan | Protected function / reason |
|---|---|---|---|---:|---:|---|---|
| `/accounting` | ChartOfAccountsPage | List | accounting.view | 5 | 20 | F + I + P |  |
| `/accounting/journals` | JournalsPage | List | accounting.view | 6 | 6 | F + I + P |  |
| `/accounting/journals/new` | NewJournalPage | Create | accounting.manage | 5 | 10 | F + I (limited) | ledger posting |
| `/accounting/journals/:journalId` | JournalPage | Details | accounting.view | 4 | 1 | F + I + P |  |
| `/accounting/ledger` | LedgerPage | Reports | accounting.view | 7 | 4 | F + I |  |
| `/accounting/opening-balances` | OpeningBalancesPage | Transactional | accounting.manage | 4 | 6 | F + I (limited) | ledger posting |
| `/accounting/settings` | AccountingSettingsPage | Settings | accounting.manage | 4 | 8 | F + I |  |
| `/accounting/statements` | FinancialReportsPage | Reports | accounting.view | 26 | 10 | F + I |  |
| `/accounting/mapping` | AccountMappingPage | Settings | accounting.view |  | 1 | F + I |  |
| `/accounting/reconciliations` | ReconciliationsPage | List | accounting.view | 4 | 6 | F + I + P |  |
| `/accounting/reconciliations/:reconciliationId` | ReconcilePage | Transactional | accounting.view | 6 | 6 | F + I (limited) | bank reconciliation |

### ai

| Route | Page | Type | Permission | Columns | Fields | Plan | Protected function / reason |
|---|---|---|---|---:|---:|---|---|
| `/ai` | AiInsightsPage | Dashboard | AI_PAGE_PERMISSIONS | 17 | 2 | F + I + P |  |

### audit-log

| Route | Page | Type | Permission | Columns | Fields | Plan | Protected function / reason |
|---|---|---|---|---:|---:|---|---|
| `/audit-log` | AuditLogPage | List | audit.view | 4 | 3 | F + I + P |  |
| `/audit-log/sign-ins` | SignInsPage | List | audit.view | 5 | 2 | F + I + P |  |

### branches

| Route | Page | Type | Permission | Columns | Fields | Plan | Protected function / reason |
|---|---|---|---|---:|---:|---|---|
| `/branches` | BranchesPage | List | branches.view | 6 | 26 | F + I + P |  |

### cash-registers

| Route | Page | Type | Permission | Columns | Fields | Plan | Protected function / reason |
|---|---|---|---|---:|---:|---|---|
| `/cash-registers` | CashRegistersPage | List | REGISTER_PERMISSIONS | 4 | 23 | F + I + P |  |
| `/cash-registers/sessions` | RegisterSessionsPage | List | cash_registers.view, cash_registers.operate | 7 | 1 | F + I + P |  |
| `/cash-registers/sessions/:sessionId` | RegisterSessionPage | Details | cash_registers.view, cash_registers.operate | 19 | 13 | F + I (limited) | cash count |

### catalog

| Route | Page | Type | Permission | Columns | Fields | Plan | Protected function / reason |
|---|---|---|---|---:|---:|---|---|
| `/catalog` | CatalogPage | List | products.view | 10 | 14 | F + I + P |  |

### cod-remittances

| Route | Page | Type | Permission | Columns | Fields | Plan | Protected function / reason |
|---|---|---|---|---:|---:|---|---|
| `/cod-remittances/:remittanceId/print` | CodRemittancePrintPage | Print | web_orders.remit | 5 |  | later | needs print rules, not screen rules |
| `/cod-remittances` | CodRemittancesPage | List | web_orders.remit | 7 | 7 | F + I + P |  |
| `/cod-remittances/new` | NewCodRemittancePage | Create | web_orders.remit | 5 | 18 | F + I (limited) | money settlement |
| `/cod-remittances/:remittanceId` | CodRemittancePage | Details | web_orders.remit | 5 |  | F + I + P |  |

### content

| Route | Page | Type | Permission | Columns | Fields | Plan | Protected function / reason |
|---|---|---|---|---:|---:|---|---|
| `/content/pages` | PagesPage | List | cms.manage | 6 | 2 | F + I + P |  |
| `/content/pages/new` | PageEditorPage | Create | cms.manage |  | 21 | F + I + P |  |
| `/content/pages/:pageId` | PageEditorPage | Edit | cms.manage |  | 21 | F + I + P |  |
| `/content/blog` | BlogPostsPage | List | cms.manage | 5 | 8 | F + I + P |  |
| `/content/blog/new` | BlogPostEditorPage | Create | cms.manage |  | 17 | F + I + P |  |
| `/content/blog/:postId` | BlogPostEditorPage | Edit | cms.manage |  | 17 | F + I + P |  |
| `/content/faq` | FaqPage | List | cms.manage |  | 9 | F + I + P |  |
| `/content/messages` | MessagesPage | List | cms.manage |  | 1 | F + I + P |  |
| `/content/newsletter` | NewsletterPage | List | cms.manage | 4 | 2 | F + I + P |  |
| `/content/forms/:submissionId?` | FormSubmissionsPage | List | forms.view | 4 | 3 | F + I + P |  |

### customers

| Route | Page | Type | Permission | Columns | Fields | Plan | Protected function / reason |
|---|---|---|---|---:|---:|---|---|
| `/customers` | CustomersPage | List | customers.view | 26 | 36 | F + I + P |  |

### dashboard

| Route | Page | Type | Permission | Columns | Fields | Plan | Protected function / reason |
|---|---|---|---|---:|---:|---|---|
| `/dashboard` | DashboardPage | Dashboard | dashboard.view |  | 1 | F + I + P |  |

### expenses

| Route | Page | Type | Permission | Columns | Fields | Plan | Protected function / reason |
|---|---|---|---|---:|---:|---|---|
| `/expenses` | ExpensesPage | List | expenses.view | 11 | 26 | F + I + P |  |

### gift-cards

| Route | Page | Type | Permission | Columns | Fields | Plan | Protected function / reason |
|---|---|---|---|---:|---:|---|---|
| `/gift-cards` | GiftCardsPage | List | gift_cards.view | 11 | 11 | F + I (limited) | stored value |

### hr

| Route | Page | Type | Permission | Columns | Fields | Plan | Protected function / reason |
|---|---|---|---|---:|---:|---|---|
| `/hr/employees` | EmployeesPage | List | hr.view | 7 | 27 | F + I + P |  |
| `/hr/employees/:employeeId` | EmployeePage | Details | hr.view | 17 | 37 | F + I + P |  |
| `/hr/attendance` | AttendancePage | Transactional | attendance.view | 13 | 8 | F + I (limited) | business steps |
| `/hr/attendance/summary` | AttendanceSummaryPage | Reports | attendance.view | 2 | 2 | F + I |  |
| `/hr/attendance/late` | LateAbsencePage | Reports | attendance.view | 7 | 2 | F + I |  |
| `/hr/leave` | MyLeavePage | List | leave.request | 12 | 13 | F + I + P |  |
| `/hr/leave/requests` | LeaveRequestsPage | List | leave.approve, hr.view | 12 | 17 | F + I + P |  |
| `/hr/holidays` | HolidaysPage | List | hr.view | 4 | 10 | F + I + P |  |
| `/hr/settings` | HrSettingsPage | Settings | hr.manage | 5 | 30 | F + I |  |
| `/hr/payroll` | PayrollRunsPage | List | payroll.view | 7 | 11 | F + I + P |  |
| `/hr/payroll/:runId` | PayrollRunPage | Details | payroll.view | 15 | 21 | F + I (limited) | payroll posting |
| `/hr/advances` | AdvancesPage | List | payroll.view | 10 | 18 | F + I + P |  |
| `/hr/commission` | CommissionPage | Reports | payroll.view | 7 | 2 | F + I |  |
| `/hr/roster` | RosterPage | Transactional | attendance.view | 3 | 4 | F + I (limited) | business steps |
| `/hr/shifts` | ShiftsPage | List | hr.view, attendance.view | 7 | 14 | F + I + P |  |
| `/hr/payslips` | MyPayslipsPage | List | (signed in) | 5 | 1 | F + I + P |  |
| `/hr/my-roster` | MyRosterPage | List | (signed in) | 3 | 1 | F + I + P |  |

### imports

| Route | Page | Type | Permission | Columns | Fields | Plan | Protected function / reason |
|---|---|---|---|---:|---:|---|---|
| `/imports` | ImportsPage | List | IMPORT_PERMISSIONS | 5 | 2 | F + I + P |  |
| `/imports/new` | NewImportPage | Create | IMPORT_PERMISSIONS | 4 | 2 | F + I + P |  |
| `/imports/:importId` | ImportPage | Details | IMPORT_PERMISSIONS | 3 |  | F + I + P |  |

### inventory

| Route | Page | Type | Permission | Columns | Fields | Plan | Protected function / reason |
|---|---|---|---|---:|---:|---|---|
| `/inventory` | StockPage | List | inventory.view | 8 | 6 | F + I + P |  |
| `/inventory/batches` | BatchesPage | List | inventory.view | 5 | 1 | F + I + P |  |
| `/inventory/batches/:batchId` | BatchTracePage | Details | inventory.view | 1 | 4 | F + I + P |  |
| `/inventory/near-expiry` | NearExpiryPage | Transactional | inventory.view | 8 | 1 | F + I (limited) | business steps |
| `/inventory/recalls` | RecallsPage | List | inventory.view | 7 |  | F + I + P |  |
| `/inventory/movements` | MovementsPage | List | inventory.view | 7 | 3 | F + I + P |  |
| `/inventory/serials` | SerialsPage | List | inventory.view | 9 | 2 | F + I + P |  |
| `/inventory/locations` | LocationsPage | List | inventory.view | 6 | 13 | F + I + P |  |
| `/inventory/valuation` | ValuationPage | Reports | products.view_cost | 3 | 1 | F + I |  |
| `/inventory/adjustments` | AdjustmentsPage | List | inventory.view | 6 | 2 | F + I + P |  |
| `/inventory/adjustments/new` | NewAdjustmentPage | Create | inventory.adjust |  | 5 | F + I (limited) | stock posting |
| `/inventory/adjustments/:adjustmentId` | AdjustmentPage | Details | inventory.view | 6 |  | F + I + P |  |
| `/inventory/transfers` | TransfersPage | List | inventory.view | 5 | 2 | F + I + P |  |
| `/inventory/transfers/new` | NewTransferPage | Create | inventory.transfer |  | 5 | F + I (limited) | stock posting |
| `/inventory/transfers/request` | RequestTransferPage | Create | inventory.transfer |  | 5 | F + I + P |  |
| `/inventory/transfers/:transferId` | TransferPage | Details | inventory.view | 8 | 5 | F + I (limited) | stock posting |
| `/inventory/assemblies` | AssembliesPage | List | inventory.view | 7 | 4 | F + I + P |  |
| `/inventory/assemblies/new` | NewAssemblyPage | Create | inventory.assemble | 5 | 8 | F + I (limited) | stock posting |
| `/inventory/assemblies/:assemblyId` | AssemblyPage | Details | inventory.view | 5 |  | F + I + P |  |
| `/inventory/stocktakes` | StocktakesPage | List | STOCKTAKE_PERMISSIONS | 7 | 10 | F + I + P |  |
| `/inventory/stocktakes/:stocktakeId` | StocktakePage | Transactional | STOCKTAKE_PERMISSIONS | 7 | 11 | F + I (limited) | stock posting |
| `/inventory/settings` | InventorySettingsPage | Settings | inventory.manage |  | 14 | F + I |  |

### layaways

| Route | Page | Type | Permission | Columns | Fields | Plan | Protected function / reason |
|---|---|---|---|---:|---:|---|---|
| `/layaways` | LayawaysPage | List | pos.sell, sales.view | 7 | 13 | F + I (limited) | deposits |

### loyalty

| Route | Page | Type | Permission | Columns | Fields | Plan | Protected function / reason |
|---|---|---|---|---:|---:|---|---|
| `/loyalty` | LoyaltyPage | Settings | loyalty.view, loyalty.manage |  | 19 | F + I |  |

### marketing

| Route | Page | Type | Permission | Columns | Fields | Plan | Protected function / reason |
|---|---|---|---|---:|---:|---|---|
| `/marketing/campaigns` | CampaignsPage | List | marketing.view | 24 | 10 | F + I + P |  |
| `/marketing/campaigns/:campaignId` | CampaignPage | Details | marketing.view | 19 | 21 | F + I + P |  |
| `/marketing/short-links` | ShortLinksPage | List | marketing.view | 6 | 13 | F + I + P |  |
| `/marketing/social` | SocialPage | List | social.view |  | 16 | F + I + P |  |
| `/marketing/feeds` | ProductFeedsPage | Settings | social.view |  | 2 | F + I |  |
| `/marketing/tracking` | TrackingPage | Settings | marketing.view |  | 14 | F + I |  |
| `/marketing/newsletter` | NewsletterCampaignsPage | List | cms.manage | 4 |  | F + I + P |  |
| `/marketing/newsletter/:campaignId` | NewsletterCampaignPage | Edit | cms.manage |  | 6 | F + I + P |  |

### media

| Route | Page | Type | Permission | Columns | Fields | Plan | Protected function / reason |
|---|---|---|---|---:|---:|---|---|
| `/media` | MediaLibraryPage | List | media.manage |  | 7 | F + I + P |  |

### organization

| Route | Page | Type | Permission | Columns | Fields | Plan | Protected function / reason |
|---|---|---|---|---:|---:|---|---|
| `/organization` | OrganizationPage | Settings | ORGANIZATION_PERMISSIONS |  | 44 | F + I (limited) | security settings |

### payments

| Route | Page | Type | Permission | Columns | Fields | Plan | Protected function / reason |
|---|---|---|---|---:|---:|---|---|
| `/payments` | PaymentsPage | List | payments.view | 6 | 7 | F + I + P |  |
| `/payments/customers` | CustomerPaymentsPage | List | payments.view | 6 | 1 | F + I + P |  |

### platform

| Route | Page | Type | Permission | Columns | Fields | Plan | Protected function / reason |
|---|---|---|---|---:|---:|---|---|
| `/platform/organizations` | PlatformOrganizationsPage | List | (signed in) | 5 | 13 | none | no organization to own a design |

### pos

| Route | Page | Type | Permission | Columns | Fields | Plan | Protected function / reason |
|---|---|---|---|---:|---:|---|---|
| `/pos` | PosTerminalPage | Transactional | pos.sell |  | 48 | F + I (limited) | sale, payment, stock |
| `/pos/sign-in` | TillSignInPage | Transactional | (signed in) |  |  | none | sign-in must always work |

### products

| Route | Page | Type | Permission | Columns | Fields | Plan | Protected function / reason |
|---|---|---|---|---:|---:|---|---|
| `/products` | ProductsPage | List | products.view | 9 | 18 | F + I + P |  |
| `/products/labels` | LabelsPage | Transactional | products.view |  | 5 | F + I (limited) | business steps |
| `/products/new` | ProductEditorPage | Create | products.view_cost | 17 | 69 | F + I + P |  |
| `/products/:productId` | ProductEditorPage | Edit | products.view_cost | 17 | 69 | F + I + P |  |
| `/products/:productId/online-store` | ProductListingPage | Edit | online_catalog.view | 4 | 30 | F + I + P |  |

### profile

| Route | Page | Type | Permission | Columns | Fields | Plan | Protected function / reason |
|---|---|---|---|---:|---:|---|---|
| `/profile` | ProfilePage | Settings | (signed in) | 4 | 20 | F + I (limited) | password, 2FA, sessions |

### promotions

| Route | Page | Type | Permission | Columns | Fields | Plan | Protected function / reason |
|---|---|---|---|---:|---:|---|---|
| `/promotions` | PromotionsPage | List | promotions.view | 6 | 3 | F + I + P |  |
| `/promotions/new` | PromotionEditorPage | Create | promotions.manage | 12 | 41 | F + I + P |  |
| `/promotions/:promotionId` | PromotionEditorPage | Edit | promotions.view | 12 | 41 | F + I + P |  |

### purchasing

| Route | Page | Type | Permission | Columns | Fields | Plan | Protected function / reason |
|---|---|---|---|---:|---:|---|---|
| `/purchasing/orders` | PurchaseOrdersPage | List | purchases.view | 6 | 2 | F + I + P |  |
| `/purchasing/reorder` | ReorderPage | Transactional | purchases.view | 17 | 6 | F + I (limited) | business steps |
| `/purchasing/demand-events` | DemandEventsPage | List | purchases.view | 5 | 12 | F + I + P |  |
| `/purchasing/orders/new` | PurchaseOrderPage | Create | purchases.manage | 12 | 13 | F + I + P |  |
| `/purchasing/requisitions` | RequisitionsPage | List | REQUISITION_PERMISSIONS | 6 | 2 | F + I + P |  |
| `/purchasing/requisitions/new` | RequisitionPage | Create | purchases.request | 9 | 16 | F + I + P |  |
| `/purchasing/requisitions/:requisitionId` | RequisitionPage | Edit | REQUISITION_PERMISSIONS | 9 | 16 | F + I + P |  |
| `/purchasing/approvals` | ApprovalsPage | Transactional | purchases.approve, purchases.approve_high, inventory.approve_write_off | 5 | 1 | F + I (limited) | approval control |
| `/purchasing/rfqs` | RfqsPage | List | purchases.view | 5 | 1 | F + I + P |  |
| `/purchasing/rfqs/new` | RfqPage | Create | purchases.manage | 13 | 23 | F + I + P |  |
| `/purchasing/rfqs/:rfqId` | RfqPage | Edit | purchases.view | 13 | 23 | F + I + P |  |
| `/purchasing/settings` | PurchasingSettingsPage | Settings | purchases.settings | 4 | 10 | F + I |  |
| `/purchasing/orders/:orderId` | PurchaseOrderPage | Edit | purchases.view | 12 | 13 | F + I + P |  |
| `/purchasing/receipts` | ReceiptsPage | List | purchases.view | 6 | 1 | F + I + P |  |
| `/purchasing/receipts/new` | NewReceiptPage | Create | purchases.receive | 12 | 13 | F + I (limited) | stock and supplier ledger |
| `/purchasing/receipts/:receiptId` | ReceiptPage | Details | purchases.view | 15 | 6 | F + I + P |  |
| `/purchasing/returns` | ReturnsPage | List | purchases.view | 5 | 1 | F + I + P |  |
| `/purchasing/returns/new` | NewReturnPage | Create | purchases.return | 12 | 6 | F + I (limited) | stock and supplier ledger |
| `/purchasing/returns/:returnId` | PurchaseReturnPage | Details | purchases.view | 12 | 2 | F + I + P |  |
| `/purchasing/bills` | BillsPage | List | purchases.view | 14 | 3 | F + I + P |  |
| `/purchasing/expected-deliveries` | ExpectedDeliveriesPage | List | purchases.view | 11 | 5 | F + I + P |  |
| `/purchasing/payments` | PaymentsPage | List | purchases.view | 15 | 15 | F + I (limited) | supplier payments |
| `/purchasing/supplier-refunds` | SupplierRefundsPage | List | purchases.view | 7 |  | F + I + P |  |
| `/purchasing/landed-costs` | VouchersPage | List | purchases.view | 7 | 1 | F + I + P |  |
| `/purchasing/landed-costs/new` | VoucherPage | Create | LANDED_COST_MANAGE | 12 | 14 | F + I (limited) | cost posting |
| `/purchasing/landed-costs/:voucherId` | VoucherPage | Edit | purchases.view | 12 | 14 | F + I (limited) | cost posting |
| `/purchasing/supplier-performance` | SupplierPerformancePage | Reports | purchases.view | 2 | 3 | F + I |  |

### reports

| Route | Page | Type | Permission | Columns | Fields | Plan | Protected function / reason |
|---|---|---|---|---:|---:|---|---|
| `/reports` | ReportsPage | Reports | REPORT_PERMISSIONS |  | 1 | F + I |  |
| `/reports/:reportKey` | ReportPage | Reports | REPORT_PERMISSIONS | 8 | 10 | F + I |  |

### returns

| Route | Page | Type | Permission | Columns | Fields | Plan | Protected function / reason |
|---|---|---|---|---:|---:|---|---|
| `/returns` | ReturnsPage | List | returns.view | 10 | 6 | F + I + P |  |
| `/returns/:returnId` | ReturnPage | Details | returns.view | 5 | 5 | F + I + P |  |

### reviews

| Route | Page | Type | Permission | Columns | Fields | Plan | Protected function / reason |
|---|---|---|---|---:|---:|---|---|
| `/reviews` | ReviewsPage | List | reviews.view |  | 4 | F + I + P |  |
| `/reviews/questions` | QuestionsPage | List | reviews.view |  | 2 | F + I + P |  |

### roles

| Route | Page | Type | Permission | Columns | Fields | Plan | Protected function / reason |
|---|---|---|---|---:|---:|---|---|
| `/roles` | RolesPage | List | roles.view | 9 | 11 | F + I (limited) | permission control |

### sales

| Route | Page | Type | Permission | Columns | Fields | Plan | Protected function / reason |
|---|---|---|---|---:|---:|---|---|
| `/sales` | SalesPage | List | sales.view | 6 | 3 | F + I + P |  |
| `/sales/:saleId` | SalePage | Details | sales.view | 22 | 3 | F + I + P |  |
| `/sales/:saleId/return` | NewReturnPage | Create | returns.create | 5 | 11 | F + I (limited) | refund and stock |

### settings

| Route | Page | Type | Permission | Columns | Fields | Plan | Protected function / reason |
|---|---|---|---|---:|---:|---|---|
| `/settings/sms` | SmsPage | Settings | sms.view | 6 | 31 | F + I |  |
| `/settings/webhooks` | WebhooksPage | Settings | webhooks.manage | 8 | 7 | F + I (limited) | secrets |
| `/settings/tills` | TillsPage | Settings | pos.terminals.manage | 6 | 3 | F + I (limited) | till devices |

### storefront

| Route | Page | Type | Permission | Columns | Fields | Plan | Protected function / reason |
|---|---|---|---|---:|---:|---|---|
| `/storefront/builder/:documentId` | StoreBuilderEditorPage | Editor | storefront.manage | 14 | 33 | none | the builder itself |
| `/storefront` | StorefrontSettingsPage | Settings | storefront.view |  | 47 | F + I |  |
| `/storefront/theme` | ThemePage | Settings | storefront.view | 4 | 42 | F + I |  |
| `/storefront/menus` | MenusPage | Settings | storefront.view |  | 15 | F + I |  |
| `/storefront/homepage` | HomepagePage | Settings | storefront.view |  | 87 | F + I |  |
| `/storefront/banners` | BannersPage | List | storefront.view |  | 27 | F + I + P |  |
| `/storefront/pages` | StoreBuilderPagesPage | List | storefront.view |  | 8 | F + I + P |  |
| `/storefront/festivals` | FestivalsPage | List | storefront.view |  | 4 | F + I + P |  |
| `/storefront/shipping` | ShippingPage | Settings | shipping.manage | 10 | 39 | F + I |  |
| `/storefront/shipping/couriers` | CouriersPage | List | shipping.manage | 4 | 18 | F + I + P |  |
| `/storefront/shipping/pickup-points` | PickupPointsPage | List | shipping.manage | 5 | 10 | F + I + P |  |
| `/storefront/payments` | PaymentMethodsPage | Settings | payment_gateways.manage |  | 11 | F + I (limited) | payment gateways |
| `/storefront/categories` | WebCategoriesPage | List | online_catalog.view | 4 | 10 | F + I + P |  |
| `/storefront/brands` | WebBrandsPage | List | online_catalog.view | 4 | 12 | F + I + P |  |
| `/storefront/size-guides` | SizeGuidesPage | List | online_catalog.view | 9 | 12 | F + I + P |  |
| `/storefront/redirects` | RedirectsPage | List | storefront.manage | 6 | 7 | F + I + P |  |
| `/storefront/ai` | AiHelpPage | Other | online_catalog.view | 11 | 18 | F + I |  |
| `/storefront/assistant` | AssistantPage | Settings | storefront.manage | 7 | 9 | F + I |  |

### suppliers

| Route | Page | Type | Permission | Columns | Fields | Plan | Protected function / reason |
|---|---|---|---|---:|---:|---|---|
| `/suppliers` | SuppliersPage | List | suppliers.view | 7 | 23 | F + I + P |  |
| `/suppliers/:supplierId` | SupplierPage | Details | suppliers.view | 26 | 15 | F + I + P |  |

### system-status

| Route | Page | Type | Permission | Columns | Fields | Plan | Protected function / reason |
|---|---|---|---|---:|---:|---|---|
| `/system-status` | SystemStatusPage | Other | (signed in) | 12 |  | F + I |  |
| `/system-status/errors` | SystemErrorsPage | List | (signed in) | 4 | 2 | F + I + P |  |
| `/system-status/errors/:errorId` | SystemErrorPage | Details | (signed in) |  |  | F + I + P |  |

### two-factor

| Route | Page | Type | Permission | Columns | Fields | Plan | Protected function / reason |
|---|---|---|---|---:|---:|---|---|
| `/two-factor/setup` | TwoFactorSetupPage | Transactional | (signed in) |  | 5 | none | sign-in must always work |

### users

| Route | Page | Type | Permission | Columns | Fields | Plan | Protected function / reason |
|---|---|---|---|---:|---:|---|---|
| `/users` | UsersPage | List | users.view | 6 | 16 | F + I (limited) | user access |

### web-orders

| Route | Page | Type | Permission | Columns | Fields | Plan | Protected function / reason |
|---|---|---|---|---:|---:|---|---|
| `/web-orders/print` | WebOrdersPrintPage | Print | web_orders.view | 8 |  | later | needs print rules, not screen rules |
| `/web-orders` | WebOrdersPage | List | web_orders.view | 5 | 29 | F + I + P |  |
| `/web-orders/blocked-numbers` | BlockedNumbersPage | List | web_orders.view | 5 | 5 | F + I + P |  |
| `/web-orders/:orderId` | WebOrderPage | Details | web_orders.view | 5 | 29 | F + I (limited) | order status, refund, courier |
| `/web-orders/new` | NewWebOrderPage | Create | web_orders.create |  | 27 | F + I (limited) | order placement |
| `/web-orders/:orderId/edit` | EditWebOrderPage | Edit | web_orders.edit |  | 27 | F + I (limited) | order change |

### web-returns

| Route | Page | Type | Permission | Columns | Fields | Plan | Protected function / reason |
|---|---|---|---|---:|---:|---|---|
| `/web-returns/:returnId/print` | WebReturnPrintPage | Print | web_orders.view | 6 |  | later | needs print rules, not screen rules |
| `/web-returns` | WebReturnsPage | List | web_orders.view | 10 | 22 | F + I + P |  |
| `/web-returns/:returnId` | WebReturnPage | Details | web_orders.view | 8 | 11 | F + I (limited) | refund and stock |
