import type { ComponentType } from 'react'
import type { RouteObject } from 'react-router'
import { HomeRedirect } from '@/app/home-redirect'
import { ContentRedirect } from '@/app/content-redirect'
import { MarketingRedirect } from '@/app/marketing-redirect'
import { OnlineStoreAiRedirect } from '@/app/online-store-ai-redirect'
import { AppLayout } from '@/app/layouts/app-layout'
import { NotFoundPage, RouteError } from '@/app/route-error'
import { HrRedirect } from '@/features/hr/components/hr-shell'
import { HR_PERMISSIONS } from '@/features/hr/sections'
import { LoadingState } from '@/components/common/state-views'
import { AdminCloseLabel } from '@/app/admin-close-label'
import { GuestOnly, RequireAuth, RequirePermission, RequirePlatformAdmin } from '@/features/auth/components/route-guards'
import { ForgotPasswordPage } from '@/features/auth/pages/forgot-password-page'
import { LoginPage } from '@/features/auth/pages/login-page'
import { RegisterPage } from '@/features/auth/pages/register-page'
import { ResetPasswordPage } from '@/features/auth/pages/reset-password-page'
import { DesignFrame } from '@/features/app-designs/design-frame'
import { frameId } from '@/features/app-designs/frame-id'

type PageModule = Record<string, unknown>

/**
 * Feature pages are code-split: each is fetched the first time its route is visited.
 * The shell, auth pages and guards stay in the main bundle.
 */
function page(load: () => Promise<PageModule>, exportName: string): Pick<RouteObject, 'lazy'> {
  return {
    lazy: async () => {
      const Component = (await load())[exportName] as ComponentType | undefined
      if (!Component) throw new Error(`Page export ${exportName} not found`)
      return { Component }
    },
  }
}

/** U2: a page of the shell; the page builder can design it (features/app-designs/frames.ts lists it too). */
function framed(path: string, lazyPage: Pick<RouteObject, 'lazy'>): RouteObject {
  return { element: <DesignFrame page={frameId(path)} />, children: [{ path, ...lazyPage }] }
}

function guarded(permission: string | string[], path: string, lazyPage: Pick<RouteObject, 'lazy'>): RouteObject {
  return { element: <RequirePermission permission={permission} />, children: [framed(path, lazyPage)] }
}

/** The same for a page no design is for: print sheets and the page builder itself. */
function plain(permission: string | string[], path: string, lazyPage: Pick<RouteObject, 'lazy'>): RouteObject {
  return { element: <RequirePermission permission={permission} />, children: [{ path, ...lazyPage }] }
}

const pages = {
  dashboard: page(() => import('@/features/dashboard/pages/dashboard-page'), 'DashboardPage'),
  reports: page(() => import('@/features/reports/pages/reports-page'), 'ReportsPage'),
  aiInsights: page(() => import('@/features/ai/pages/ai-insights-page'), 'AiInsightsPage'),
  report: page(() => import('@/features/reports/pages/report-page'), 'ReportPage'),
  products: page(() => import('@/features/products/pages/products-page'), 'ProductsPage'),
  productEditor: page(() => import('@/features/products/pages/product-editor-page'), 'ProductEditorPage'),
  catalog: page(() => import('@/features/catalog/pages/catalog-page'), 'CatalogPage'),
  customers: page(() => import('@/features/customers/pages/customers-page'), 'CustomersPage'),
  customer: page(() => import('@/features/customers/pages/customer-page'), 'CustomerPage'),
  suppliers: page(() => import('@/features/suppliers/pages/suppliers-page'), 'SuppliersPage'),
  branches: page(() => import('@/features/branches/pages/branches-page'), 'BranchesPage'),
  users: page(() => import('@/features/users/pages/users-page'), 'UsersPage'),
  roles: page(() => import('@/features/roles/pages/roles-page'), 'RolesPage'),
  organization: page(() => import('@/features/organization/pages/organization-page'), 'OrganizationPage'),
  // BD1a: SMS gateway, templates and message log; changes need sms.manage (page and API).
  sms: page(() => import('@/features/sms/pages/sms-page'), 'SmsPage'),
  // WH1: outbound webhooks (webhooks.manage).
  webhooks: page(() => import('@/features/webhooks/pages/webhooks-page'), 'WebhooksPage'),
  // POS1a: till devices (PIN sign-in); pos.terminals.manage.
  tills: page(() => import('@/features/tills/pages/tills-page'), 'TillsPage'),
  auditLog: page(() => import('@/features/audit/pages/audit-log-page'), 'AuditLogPage'),
  signIns: page(() => import('@/features/audit/pages/sign-ins-page'), 'SignInsPage'),
  platformOrganizations: page(() => import('@/features/platform/pages/platform-organizations-page'), 'PlatformOrganizationsPage'),
  profile: page(() => import('@/features/profile/pages/profile-page'), 'ProfilePage'),
  // G1a: two-factor setup when the organization requires it (full screen, outside the shell).
  twoFactorSetup: page(() => import('@/features/auth/pages/two-factor-setup-page'), 'TwoFactorSetupPage'),
  systemStatus: page(() => import('@/features/system/pages/system-status-page'), 'SystemStatusPage'),
  // G1b: the built-in error log (platform admins only).
  systemErrors: page(() => import('@/features/system/pages/system-errors-page'), 'SystemErrorsPage'),
  systemError: page(() => import('@/features/system/pages/system-error-page'), 'SystemErrorPage'),
  stock: page(() => import('@/features/inventory/pages/stock-page'), 'StockPage'),
  batches: page(() => import('@/features/inventory/pages/stock-page'), 'BatchesPage'),
  // SC6: batch trace and recall, recalled batches, and the near-expiry worklist.
  batchTrace: page(() => import('@/features/inventory/pages/batch-trace-page'), 'BatchTracePage'),
  recalls: page(() => import('@/features/inventory/pages/recalls-page'), 'RecallsPage'),
  nearExpiry: page(() => import('@/features/inventory/pages/near-expiry-page'), 'NearExpiryPage'),
  movements: page(() => import('@/features/inventory/pages/stock-page'), 'MovementsPage'),
  // ST2d: stock value as of a past date, and the serial number register.
  valuation: page(() => import('@/features/inventory/pages/stock-page'), 'ValuationPage'),
  serials: page(() => import('@/features/inventory/pages/serials-page'), 'SerialsPage'),
  locations: page(() => import('@/features/inventory/pages/locations-page'), 'LocationsPage'),
  adjustments: page(() => import('@/features/inventory/pages/adjustment-pages'), 'AdjustmentsPage'),
  newAdjustment: page(() => import('@/features/inventory/pages/adjustment-pages'), 'NewAdjustmentPage'),
  adjustment: page(() => import('@/features/inventory/pages/adjustment-pages'), 'AdjustmentPage'),
  transfers: page(() => import('@/features/inventory/pages/transfer-pages'), 'TransfersPage'),
  // ST1: stocktake sessions (count with a scanner, post the differences).
  // SC9: kit assemblies; posting needs inventory.assemble (page and API).
  assemblies: page(() => import('@/features/inventory/pages/assembly-pages'), 'AssembliesPage'),
  newAssembly: page(() => import('@/features/inventory/pages/assembly-pages'), 'NewAssemblyPage'),
  assembly: page(() => import('@/features/inventory/pages/assembly-pages'), 'AssemblyPage'),
  stocktakes: page(() => import('@/features/inventory/pages/stocktake-pages'), 'StocktakesPage'),
  stocktake: page(() => import('@/features/inventory/pages/stocktake-pages'), 'StocktakePage'),
  newTransfer: page(() => import('@/features/inventory/pages/transfer-pages'), 'NewTransferPage'),
  // ST2b: transfer requests and the transfer detail (receive short / damaged, dispatch a request, challan).
  requestTransfer: page(() => import('@/features/inventory/pages/transfer-pages'), 'RequestTransferPage'),
  transfer: page(() => import('@/features/inventory/pages/transfer-pages'), 'TransferPage'),
  purchaseOrders: page(() => import('@/features/purchasing/pages/order-pages'), 'PurchaseOrdersPage'),
  purchaseOrder: page(() => import('@/features/purchasing/pages/order-pages'), 'PurchaseOrderPage'),
  receipts: page(() => import('@/features/purchasing/pages/receipt-pages'), 'ReceiptsPage'),
  newReceipt: page(() => import('@/features/purchasing/pages/receipt-pages'), 'NewReceiptPage'),
  receipt: page(() => import('@/features/purchasing/pages/receipt-pages'), 'ReceiptPage'),
  purchaseReturns: page(() => import('@/features/purchasing/pages/receipt-pages'), 'ReturnsPage'),
  newPurchaseReturn: page(() => import('@/features/purchasing/pages/receipt-pages'), 'NewReturnPage'),
  purchaseReturn: page(() => import('@/features/purchasing/pages/return-page'), 'PurchaseReturnPage'),
  payments: page(() => import('@/features/purchasing/pages/payment-pages'), 'PaymentsPage'),
  supplierBills: page(() => import('@/features/purchasing/pages/bills-page'), 'BillsPage'),
  expectedDeliveries: page(() => import('@/features/purchasing/pages/expected-deliveries-page'), 'ExpectedDeliveriesPage'),
  supplierRefunds: page(() => import('@/features/purchasing/pages/refund-pages'), 'SupplierRefundsPage'),
  reorder: page(() => import('@/features/supply-chain/pages/reorder-page'), 'ReorderPage'),
  demandEvents: page(() => import('@/features/supply-chain/pages/demand-events-page'), 'DemandEventsPage'),
  supplier: page(() => import('@/features/supply-chain/pages/supplier-page'), 'SupplierPage'),
  inventorySettings: page(() => import('@/features/supply-chain/pages/inventory-settings-page'), 'InventorySettingsPage'),
  requisitions: page(() => import('@/features/procurement/pages/requisition-pages'), 'RequisitionsPage'),
  requisition: page(() => import('@/features/procurement/pages/requisition-pages'), 'RequisitionPage'),
  approvals: page(() => import('@/features/procurement/pages/approvals-page'), 'ApprovalsPage'),
  rfqs: page(() => import('@/features/procurement/pages/rfq-pages'), 'RfqsPage'),
  rfq: page(() => import('@/features/procurement/pages/rfq-pages'), 'RfqPage'),
  landedCosts: page(() => import('@/features/landed-cost/pages/voucher-pages'), 'VouchersPage'),
  landedCost: page(() => import('@/features/landed-cost/pages/voucher-pages'), 'VoucherPage'),
  supplierPerformance: page(() => import('@/features/supplier-performance/pages/supplier-performance-page'), 'SupplierPerformancePage'),
  purchasingSettings: page(() => import('@/features/procurement/pages/purchasing-settings-page'), 'PurchasingSettingsPage'),
  posTerminal: page(() => import('@/features/pos/pages/pos-terminal-page'), 'PosTerminalPage'),
  // POS1a: user tiles and a PIN pad on a device set up as a till (no sign-in needed to open it).
  tillSignIn: page(() => import('@/features/pos/pages/till-sign-in-page'), 'TillSignInPage'),
  sales: page(() => import('@/features/sales/pages/sales-pages'), 'SalesPage'),
  sale: page(() => import('@/features/sales/pages/sales-pages'), 'SalePage'),
  storefrontSettings: page(() => import('@/features/storefront/pages/storefront-settings-page'), 'StorefrontSettingsPage'),
  storefrontTheme: page(() => import('@/features/storefront/pages/theme-page'), 'ThemePage'),
  storefrontMenus: page(() => import('@/features/storefront/pages/menus-page'), 'MenusPage'),
  mediaLibrary: page(() => import('@/features/media/pages/media-library-page'), 'MediaLibraryPage'),
  storefrontHomepage: page(() => import('@/features/storefront/pages/homepage-page'), 'HomepagePage'),
  storefrontProductGroups: page(() => import('@/features/storefront/pages/homepage-page'), 'ProductGroupsPage'),
  storefrontBanners: page(() => import('@/features/storefront/pages/banners-page'), 'BannersPage'),
  // B17: festival calendar and one-click setup.
  storefrontFestivals: page(() => import('@/features/storefront/pages/festivals-page'), 'FestivalsPage'),
  storeBuilderPages: page(() => import('@/features/store-builder/pages/pages-page'), 'StoreBuilderPagesPage'),
  // U1: the designs of the admin's own pages (app_design.manage).
  pageDesigns: page(() => import('@/features/app-designs/pages/page-designs-page'), 'PageDesignsPage'),
  adminStyles: page(() => import('@/features/admin-styles/pages/admin-styles-page'), 'AdminStylesPage'),
  storeBuilderEditor: page(() => import('@/features/store-builder/pages/editor-page'), 'StoreBuilderEditorPage'),
  webCategories: page(() => import('@/features/online-catalog/pages/web-taxonomy-pages'), 'WebCategoriesPage'),
  webBrands: page(() => import('@/features/online-catalog/pages/web-taxonomy-pages'), 'WebBrandsPage'),
  sizeGuides: page(() => import('@/features/storefront/pages/size-guides-page'), 'SizeGuidesPage'),
  storefrontRedirects: page(() => import('@/features/storefront/pages/redirects-page'), 'RedirectsPage'),
  productListing: page(() => import('@/features/online-catalog/pages/product-listing-page'), 'ProductListingPage'),
  // AI2a: Online store → AI help (drafts, category suggestions, bundle ideas).
  onlineAiHelp: page(() => import('@/features/online-catalog/pages/ai-help-page'), 'AiHelpPage'),
  // LC1a: the online store's live chat (inbox, settings).
  liveChats: page(() => import('@/features/live-chat/pages/live-chats-page'), 'LiveChatsPage'),
  liveChatSettings: page(() => import('@/features/live-chat/pages/live-chat-settings-page'), 'LiveChatSettingsPage'),
  // AI2b: Online store → Assistant (shopper support assistant settings, summary and chats).
  storefrontAssistant: page(() => import('@/features/storefront/pages/assistant-page'), 'AssistantPage'),
  contentPages: page(() => import('@/features/content/pages/pages-page'), 'PagesPage'),
  contentPage: page(() => import('@/features/content/pages/page-editor-page'), 'PageEditorPage'),
  contentBlog: page(() => import('@/features/content/pages/blog-posts-page'), 'BlogPostsPage'),
  contentBlogPost: page(() => import('@/features/content/pages/blog-post-editor-page'), 'BlogPostEditorPage'),
  contentFaq: page(() => import('@/features/content/pages/faq-page'), 'FaqPage'),
  contentMessages: page(() => import('@/features/content/pages/messages-page'), 'MessagesPage'),
  contentNewsletter: page(() => import('@/features/content/pages/newsletter-page'), 'NewsletterPage'),
  contentForms: page(() => import('@/features/content/pages/form-submissions-page'), 'FormSubmissionsPage'),
  newReturn: page(() => import('@/features/returns/pages/return-pages'), 'NewReturnPage'),
  returns: page(() => import('@/features/returns/pages/return-pages'), 'ReturnsPage'),
  saleReturn: page(() => import('@/features/returns/pages/return-pages'), 'ReturnPage'),
  cashRegisters: page(() => import('@/features/registers/pages/register-pages'), 'CashRegistersPage'),
  registerSessions: page(() => import('@/features/registers/pages/register-pages'), 'RegisterSessionsPage'),
  registerSession: page(() => import('@/features/registers/pages/register-pages'), 'RegisterSessionPage'),
  paymentsLedger: page(() => import('@/features/payments/pages/payment-pages'), 'PaymentsPage'),
  customerPayments: page(() => import('@/features/payments/pages/payment-pages'), 'CustomerPaymentsPage'),
  expenses: page(() => import('@/features/expenses/pages/expenses-page'), 'ExpensesPage'),
  // ACC1: the books.
  chartOfAccounts: page(() => import('@/features/accounting/pages/accounts-page'), 'ChartOfAccountsPage'),
  journals: page(() => import('@/features/accounting/pages/journal-pages'), 'JournalsPage'),
  newJournal: page(() => import('@/features/accounting/pages/journal-pages'), 'NewJournalPage'),
  journal: page(() => import('@/features/accounting/pages/journal-pages'), 'JournalPage'),
  accountLedger: page(() => import('@/features/accounting/pages/ledger-page'), 'LedgerPage'),
  openingBalances: page(() => import('@/features/accounting/pages/opening-balances-page'), 'OpeningBalancesPage'),
  accountingSettings: page(() => import('@/features/accounting/pages/accounting-settings-page'), 'AccountingSettingsPage'),
  financialReports: page(() => import('@/features/accounting/pages/financial-reports-page'), 'FinancialReportsPage'),
  accountMapping: page(() => import('@/features/accounting/pages/account-mapping-page'), 'AccountMappingPage'),
  // ACC2: bank reconciliation.
  reconciliations: page(() => import('@/features/accounting/pages/reconcile-pages'), 'ReconciliationsPage'),
  reconcile: page(() => import('@/features/accounting/pages/reconcile-pages'), 'ReconcilePage'),
  loyalty: page(() => import('@/features/loyalty/pages/loyalty-page'), 'LoyaltyPage'),
  // LAY1: layaways (deposits, set-aside goods, pickup sale).
  layaways: page(() => import('@/features/layaways/pages/layaways-page'), 'LayawaysPage'),
  // POS1b: gift cards, vouchers and credit notes; issuing and voiding need gift_cards.manage (page and API).
  giftCards: page(() => import('@/features/gift-cards/pages/gift-cards-page'), 'GiftCardsPage'),
  webOrders: page(() => import('@/features/web-orders/pages/web-order-pages'), 'WebOrdersPage'),
  webOrder: page(() => import('@/features/web-orders/pages/web-order-pages'), 'WebOrderPage'),
  webOrdersPrint: page(() => import('@/features/web-orders/pages/print-page'), 'WebOrdersPrintPage'),
  webReturnPrint: page(() => import('@/features/web-returns/pages/return-print-page'), 'WebReturnPrintPage'),
  // BD1b: orders taken by phone / chat, and changes to unpaid orders before they ship.
  newWebOrder: page(() => import('@/features/web-orders/pages/order-entry-pages'), 'NewWebOrderPage'),
  editWebOrder: page(() => import('@/features/web-orders/pages/order-entry-pages'), 'EditWebOrderPage'),
  blockedNumbers: page(() => import('@/features/web-orders/pages/blocked-numbers-page'), 'BlockedNumbersPage'),
  webReturns: page(() => import('@/features/web-returns/pages/web-return-pages'), 'WebReturnsPage'),
  webReturn: page(() => import('@/features/web-returns/pages/web-return-pages'), 'WebReturnPage'),
  codRemittances: page(() => import('@/features/cod-remittances/pages/remittance-pages'), 'CodRemittancesPage'),
  newCodRemittance: page(() => import('@/features/cod-remittances/pages/remittance-pages'), 'NewCodRemittancePage'),
  codRemittance: page(() => import('@/features/cod-remittances/pages/remittance-pages'), 'CodRemittancePage'),
  codRemittancePrint: page(() => import('@/features/cod-remittances/pages/remittance-print-page'), 'CodRemittancePrintPage'),
  promotions: page(() => import('@/features/promotions/pages/promotions-page'), 'PromotionsPage'),
  promotion: page(() => import('@/features/promotions/pages/promotion-editor-page'), 'PromotionEditorPage'),
  reviews: page(() => import('@/features/reviews/pages/reviews-page'), 'ReviewsPage'),
  productQuestions: page(() => import('@/features/reviews/pages/questions-page'), 'QuestionsPage'),
  storefrontShipping: page(() => import('@/features/shipping/pages/shipping-page'), 'ShippingPage'),
  storefrontCouriers: page(() => import('@/features/shipping/pages/couriers-page'), 'CouriersPage'),
  storefrontPickupPoints: page(() => import('@/features/shipping/pages/pickup-points-page'), 'PickupPointsPage'),
  storefrontPayments: page(() => import('@/features/online-payments/pages/payment-methods-page'), 'PaymentMethodsPage'),
  campaigns: page(() => import('@/features/marketing/pages/campaigns-page'), 'CampaignsPage'),
  campaign: page(() => import('@/features/marketing/pages/campaigns-page'), 'CampaignPage'),
  shortLinks: page(() => import('@/features/marketing/pages/short-links-page'), 'ShortLinksPage'),
  socialPosts: page(() => import('@/features/marketing/pages/social-page'), 'SocialPage'),
  productFeeds: page(() => import('@/features/marketing/pages/feeds-page'), 'ProductFeedsPage'),
  // BD1c: ad pixels, Conversions API and pasted tracking code.
  newsletterCampaigns: page(() => import('@/features/marketing/pages/newsletter-pages'), 'NewsletterCampaignsPage'),
  newsletterCampaign: page(() => import('@/features/marketing/pages/newsletter-pages'), 'NewsletterCampaignPage'),
  trackingPixels: page(() => import('@/features/marketing/pages/tracking-page'), 'TrackingPage'),
  // ST1: bulk import wizard and label printing.
  imports: page(() => import('@/features/imports/pages/import-pages'), 'ImportsPage'),
  newImport: page(() => import('@/features/imports/pages/import-pages'), 'NewImportPage'),
  importDetail: page(() => import('@/features/imports/pages/import-pages'), 'ImportPage'),
  productLabels: page(() => import('@/features/labels/pages/labels-page'), 'LabelsPage'),
  // HR1: staff, attendance, leave, holidays and HR settings.
  hrEmployees: page(() => import('@/features/hr/pages/employees-page'), 'EmployeesPage'),
  hrEmployee: page(() => import('@/features/hr/pages/employee-page'), 'EmployeePage'),
  hrAttendance: page(() => import('@/features/hr/pages/attendance-page'), 'AttendancePage'),
  hrAttendanceSummary: page(() => import('@/features/hr/pages/attendance-summary-page'), 'AttendanceSummaryPage'),
  hrMyLeave: page(() => import('@/features/hr/pages/leave-pages'), 'MyLeavePage'),
  hrLeaveRequests: page(() => import('@/features/hr/pages/leave-pages'), 'LeaveRequestsPage'),
  hrHolidays: page(() => import('@/features/hr/pages/holidays-page'), 'HolidaysPage'),
  hrSettings: page(() => import('@/features/hr/pages/hr-settings-page'), 'HrSettingsPage'),
  // HR2: payroll runs, advances and own payslips.
  hrPayrollRuns: page(() => import('@/features/hr/pages/payroll-runs-page'), 'PayrollRunsPage'),
  hrPayrollRun: page(() => import('@/features/hr/pages/payroll-run-page'), 'PayrollRunPage'),
  hrAdvances: page(() => import('@/features/hr/pages/advances-page'), 'AdvancesPage'),
  hrMyPayslips: page(() => import('@/features/hr/pages/my-payslips-page'), 'MyPayslipsPage'),
  // HR3a: duty roster, shifts and the caller's own roster.
  hrRoster: page(() => import('@/features/hr/pages/roster-page'), 'RosterPage'),
  hrShifts: page(() => import('@/features/hr/pages/shifts-page'), 'ShiftsPage'),
  hrMyRoster: page(() => import('@/features/hr/pages/my-roster-page'), 'MyRosterPage'),
  // HR3b: the late / absence report.
  hrLateReport: page(() => import('@/features/hr/pages/late-absence-page'), 'LateAbsencePage'),
  hrCommission: page(() => import('@/features/hr/pages/commission-page'), 'CommissionPage'),
}

/** Landed cost vouchers (SC3): creating, editing and posting. Mirrors LANDED_COST_PERMISSIONS.manage. */
const LANDED_COST_MANAGE = 'purchases.landed_cost'
/** Imports (ST1): each type has its own permission (products, stock, customers, suppliers). Mirrors IMPORT_PERMISSIONS. */
const IMPORT_PERMISSIONS = ['products.manage', 'inventory.adjust', 'customers.manage', 'suppliers.manage']
/** Stocktakes (ST1): viewing inventory or counting. Mirrors the Stocktakes tab. */
const STOCKTAKE_PERMISSIONS = ['inventory.view', 'inventory.stocktake']
const REGISTER_PERMISSIONS = ['cash_registers.view', 'cash_registers.operate', 'cash_registers.manage']
/** Requesters see their own requisitions; approvers and purchasing staff see the branch's (SC2). */
const REQUISITION_PERMISSIONS = ['purchases.view', 'purchases.request', 'purchases.approve', 'purchases.approve_high']
/** Operational and financial reports (Phase 7); each report's own permission is checked by the API. */
// accounting.view runs the trial balance, balance sheet and ledger P&L (ACC1).
const REPORT_PERMISSIONS = ['reports.view', 'reports.financial', 'accounting.view']
/** AI Insights (Phase 8): Ask needs ai.ask, the insight tabs ai.insights. Mirrors AI_PAGE_PERMISSIONS. */
const AI_PAGE_PERMISSIONS = ['ai.insights', 'ai.ask']
/** The AI settings card lives on the Organization page (ai.manage). */
const ORGANIZATION_PERMISSIONS = ['organization.view', 'ai.manage']

export const routes: RouteObject[] = [
  {
    element: <AdminCloseLabel />,
    errorElement: <RouteError />,
    hydrateFallbackElement: (
      <div className="p-6">
        <LoadingState rows={3} />
      </div>
    ),
    children: [
      // Reset links are valid whether or not someone is signed in on this browser.
      { path: 'reset-password', element: <ResetPasswordPage /> },
      // POS1a: till PIN sign-in, also while someone is signed in (signing in by PIN switches the cashier).
      { path: 'pos/sign-in', ...pages.tillSignIn },
      {
        element: <GuestOnly />,
        children: [
          { path: 'login', element: <LoginPage /> },
          { path: 'register', element: <RegisterPage /> },
          { path: 'forgot-password', element: <ForgotPasswordPage /> },
        ],
      },
      {
        element: <RequireAuth />,
        children: [
          { path: 'two-factor/setup', ...pages.twoFactorSetup },
          // Print sheets: own minimal layout, no admin chrome (E10a).
          plain('web_orders.view', 'web-orders/print', pages.webOrdersPrint),
          // WR1: the return slip, same minimal layout.
          plain('web_orders.view', 'web-returns/:returnId/print', pages.webReturnPrint),
          // CR1: a remittance as an A4 statement, same minimal layout.
          plain('web_orders.remit', 'cod-remittances/:remittanceId/print', pages.codRemittancePrint),
          // Store builder editor (B2): full screen, outside the admin shell; U1: also for the designs of admin pages.
          plain(['storefront.manage', 'app_design.manage'], 'storefront/builder/:documentId', pages.storeBuilderEditor),
          {
            element: <AppLayout />,
            children: [
              { index: true, element: <HomeRedirect /> },
              guarded('dashboard.view', 'dashboard', pages.dashboard),
              guarded(REPORT_PERMISSIONS, 'reports', pages.reports),
              guarded(REPORT_PERMISSIONS, 'reports/:reportKey', pages.report),
              guarded(AI_PAGE_PERMISSIONS, 'ai', pages.aiInsights),
              guarded('pos.sell', 'pos', pages.posTerminal),
              guarded('sales.view', 'sales', pages.sales),
              guarded('sales.view', 'sales/:saleId', pages.sale),
              {
                // Returning needs the invoice (sales.view) and the right to create returns.
                element: <RequirePermission permission="sales.view" />,
                children: [guarded('returns.create', 'sales/:saleId/return', pages.newReturn)],
              },
              guarded('web_orders.view', 'web-orders', pages.webOrders),
              // BD1b: viewers see the list; adding and removing need web_orders.manage.
              guarded('web_orders.view', 'web-orders/blocked-numbers', pages.blockedNumbers),
              guarded('web_orders.view', 'web-orders/:orderId', pages.webOrder),
              guarded('web_orders.create', 'web-orders/new', pages.newWebOrder),
              guarded('web_orders.edit', 'web-orders/:orderId/edit', pages.editWebOrder),
              // Viewers see returns read-only; approve / reject / receive / refund need web_orders.refund (E10b).
              guarded('web_orders.view', 'web-returns', pages.webReturns),
              guarded('web_orders.view', 'web-returns/:returnId', pages.webReturn),
              guarded('live_chat.answer', 'live-chats/:chatId?', pages.liveChats),
              guarded('storefront.manage', 'live-chats/settings', pages.liveChatSettings),
              guarded('web_orders.remit', 'cod-remittances', pages.codRemittances),
              guarded('web_orders.remit', 'cod-remittances/new', pages.newCodRemittance),
              guarded('web_orders.remit', 'cod-remittances/:remittanceId', pages.codRemittance),
              guarded('promotions.view', 'promotions', pages.promotions),
              guarded('promotions.manage', 'promotions/new', pages.promotion),
              // Viewers see the same page read-only; write actions need promotions.manage.
              guarded('promotions.view', 'promotions/:promotionId', pages.promotion),
              // Moderators and viewers share the page; approve / reject / delete need reviews.moderate.
              // P2a: campaigns, their results and short links; changes need marketing.manage (checked on the page and by the API).
              { path: 'marketing', element: <MarketingRedirect /> },
              guarded('marketing.view', 'marketing/campaigns', pages.campaigns),
              guarded('marketing.view', 'marketing/campaigns/:campaignId', pages.campaign),
              guarded('marketing.view', 'marketing/short-links', pages.shortLinks),
              // P2b: Facebook & Instagram posting and product feeds; changes need social.manage (page and API).
              guarded('social.view', 'marketing/social', pages.socialPosts),
              guarded('social.view', 'marketing/feeds', pages.productFeeds),
              // BD1c: changes need marketing.manage; the pasted code also storefront.custom_html (page and API).
              guarded('marketing.view', 'marketing/tracking', pages.trackingPixels),
              // BD2b: newsletter campaigns go to the Cms subscribers, so cms.manage (page and API).
              guarded('cms.manage', 'marketing/newsletter', pages.newsletterCampaigns),
              guarded('cms.manage', 'marketing/newsletter/:campaignId', pages.newsletterCampaign),
              guarded('reviews.view', 'reviews', pages.reviews),
              // P1b: shoppers' questions; answering, rejecting and deleting need reviews.moderate (bell link ?status=pending).
              guarded('reviews.view', 'reviews/questions', pages.productQuestions),
              guarded('returns.view', 'returns', pages.returns),
              guarded('returns.view', 'returns/:returnId', pages.saleReturn),
              guarded(REGISTER_PERMISSIONS, 'cash-registers', pages.cashRegisters),
              guarded(['cash_registers.view', 'cash_registers.operate'], 'cash-registers/sessions', pages.registerSessions),
              guarded(['cash_registers.view', 'cash_registers.operate'], 'cash-registers/sessions/:sessionId', pages.registerSession),
              guarded('payments.view', 'payments', pages.paymentsLedger),
              guarded('payments.view', 'payments/customers', pages.customerPayments),
              guarded('expenses.view', 'expenses', pages.expenses),
              { element: <RequirePermission permission={HR_PERMISSIONS} />, children: [{ path: 'hr', element: <HrRedirect /> }] },
              guarded('hr.view', 'hr/employees', pages.hrEmployees),
              guarded('hr.view', 'hr/employees/:employeeId', pages.hrEmployee),
              guarded('attendance.view', 'hr/attendance', pages.hrAttendance),
              guarded('attendance.view', 'hr/attendance/summary', pages.hrAttendanceSummary),
              guarded('attendance.view', 'hr/attendance/late', pages.hrLateReport),
              guarded('leave.request', 'hr/leave', pages.hrMyLeave),
              guarded(['leave.approve', 'hr.view'], 'hr/leave/requests', pages.hrLeaveRequests),
              guarded('hr.view', 'hr/holidays', pages.hrHolidays),
              guarded('hr.manage', 'hr/settings', pages.hrSettings),
              guarded('payroll.view', 'hr/payroll', pages.hrPayrollRuns),
              guarded('payroll.view', 'hr/payroll/:runId', pages.hrPayrollRun),
              guarded('payroll.view', 'hr/advances', pages.hrAdvances),
              guarded('payroll.view', 'hr/commission', pages.hrCommission),
              // HR2 / AC0: the caller's own payslips — the API needs only a linked employee, so no permission here.
              framed('hr/payslips', pages.hrMyPayslips),
              guarded('attendance.view', 'hr/roster', pages.hrRoster),
              guarded(['hr.view', 'attendance.view'], 'hr/shifts', pages.hrShifts),
              // HR3a: own roster — the API needs only a linked employee, like payslips.
              framed('hr/my-roster', pages.hrMyRoster),
              guarded('accounting.view', 'accounting', pages.chartOfAccounts),
              guarded('accounting.view', 'accounting/journals', pages.journals),
              guarded('accounting.manage', 'accounting/journals/new', pages.newJournal),
              guarded('accounting.view', 'accounting/journals/:journalId', pages.journal),
              guarded('accounting.view', 'accounting/ledger', pages.accountLedger),
              guarded('accounting.manage', 'accounting/opening-balances', pages.openingBalances),
              guarded('accounting.manage', 'accounting/settings', pages.accountingSettings),
              guarded('accounting.view', 'accounting/statements', pages.financialReports),
              guarded('accounting.view', 'accounting/mapping', pages.accountMapping),
              guarded('accounting.view', 'accounting/reconciliations', pages.reconciliations),
              guarded('accounting.view', 'accounting/reconciliations/:reconciliationId', pages.reconcile),
              guarded(['loyalty.view', 'loyalty.manage'], 'loyalty', pages.loyalty),
              guarded(['pos.sell', 'sales.view'], 'layaways', pages.layaways),
              guarded('gift_cards.view', 'gift-cards', pages.giftCards),
              guarded('products.view', 'products', pages.products),
              // ST1: barcode / price / shelf labels (static segment wins over products/:productId).
              guarded('products.view', 'products/labels', pages.productLabels),
              // Editing needs cost prices, so it requires both permissions.
              {
                element: <RequirePermission permission="products.manage" />,
                children: [
                  guarded('products.view_cost', 'products/new', pages.productEditor),
                  guarded('products.view_cost', 'products/:productId', pages.productEditor),
                ],
              },
              // Web listing on its own page for online store staff who do not edit products.
              guarded('online_catalog.view', 'products/:productId/online-store', pages.productListing),
              guarded('products.view', 'catalog', pages.catalog),
              guarded(IMPORT_PERMISSIONS, 'imports', pages.imports),
              guarded(IMPORT_PERMISSIONS, 'imports/new', pages.newImport),
              guarded(IMPORT_PERMISSIONS, 'imports/:importId', pages.importDetail),
              guarded('customers.view', 'customers', pages.customers),
              guarded('customers.view', 'customers/:customerId', pages.customer),
              guarded('suppliers.view', 'suppliers', pages.suppliers),
              // Catalog tab needs purchases.view as well (checked on the page).
              guarded('suppliers.view', 'suppliers/:supplierId', pages.supplier),
              guarded('inventory.view', 'inventory', pages.stock),
              guarded('inventory.view', 'inventory/batches', pages.batches),
              guarded('inventory.view', 'inventory/batches/:batchId', pages.batchTrace),
              guarded('inventory.view', 'inventory/near-expiry', pages.nearExpiry),
              guarded('inventory.view', 'inventory/recalls', pages.recalls),
              guarded('inventory.view', 'inventory/movements', pages.movements),
              guarded('inventory.view', 'inventory/serials', pages.serials),
              guarded('inventory.view', 'inventory/locations', pages.locations),
              {
                // The value needs cost access as well as inventory.view (as the API does).
                element: <RequirePermission permission="inventory.view" />,
                children: [guarded('products.view_cost', 'inventory/valuation', pages.valuation)],
              },
              guarded('inventory.view', 'inventory/adjustments', pages.adjustments),
              guarded('inventory.adjust', 'inventory/adjustments/new', pages.newAdjustment),
              guarded('inventory.view', 'inventory/adjustments/:adjustmentId', pages.adjustment),
              guarded('inventory.view', 'inventory/transfers', pages.transfers),
              guarded('inventory.transfer', 'inventory/transfers/new', pages.newTransfer),
              guarded('inventory.transfer', 'inventory/transfers/request', pages.requestTransfer),
              guarded('inventory.view', 'inventory/transfers/:transferId', pages.transfer),
              guarded('inventory.view', 'inventory/assemblies', pages.assemblies),
              guarded('inventory.assemble', 'inventory/assemblies/new', pages.newAssembly),
              guarded('inventory.view', 'inventory/assemblies/:assemblyId', pages.assembly),
              // ST1: counters may hold inventory.stocktake without inventory.view; posting needs inventory.adjust (page and API).
              guarded(STOCKTAKE_PERMISSIONS, 'inventory/stocktakes', pages.stocktakes),
              guarded(STOCKTAKE_PERMISSIONS, 'inventory/stocktakes/:stocktakeId', pages.stocktake),
              guarded('inventory.manage', 'inventory/settings', pages.inventorySettings),
              guarded('purchases.view', 'purchasing/orders', pages.purchaseOrders),
              guarded('purchases.view', 'purchasing/reorder', pages.reorder),
              guarded('purchases.view', 'purchasing/demand-events', pages.demandEvents),
              guarded('purchases.manage', 'purchasing/orders/new', pages.purchaseOrder),
              guarded(REQUISITION_PERMISSIONS, 'purchasing/requisitions', pages.requisitions),
              guarded('purchases.request', 'purchasing/requisitions/new', pages.requisition),
              guarded(REQUISITION_PERMISSIONS, 'purchasing/requisitions/:requisitionId', pages.requisition),
              guarded(['purchases.approve', 'purchases.approve_high', 'inventory.approve_write_off'], 'purchasing/approvals', pages.approvals),
              // Viewers see RFQs read-only; creating, sending, quotes and awards need purchases.manage.
              guarded('purchases.view', 'purchasing/rfqs', pages.rfqs),
              guarded('purchases.manage', 'purchasing/rfqs/new', pages.rfq),
              guarded('purchases.view', 'purchasing/rfqs/:rfqId', pages.rfq),
              guarded('purchases.settings', 'purchasing/settings', pages.purchasingSettings),
              guarded('purchases.view', 'purchasing/orders/:orderId', pages.purchaseOrder),
              guarded('purchases.view', 'purchasing/receipts', pages.receipts),
              guarded('purchases.receive', 'purchasing/receipts/new', pages.newReceipt),
              guarded('purchases.view', 'purchasing/receipts/:receiptId', pages.receipt),
              guarded('purchases.view', 'purchasing/returns', pages.purchaseReturns),
              guarded('purchases.return', 'purchasing/returns/new', pages.newPurchaseReturn),
              guarded('purchases.view', 'purchasing/returns/:returnId', pages.purchaseReturn),
              guarded('purchases.view', 'purchasing/bills', pages.supplierBills),
              guarded('purchases.view', 'purchasing/expected-deliveries', pages.expectedDeliveries),
              guarded('purchases.view', 'purchasing/payments', pages.payments),
              guarded('purchases.view', 'purchasing/supplier-refunds', pages.supplierRefunds),
              guarded('purchases.view', 'purchasing/landed-costs', pages.landedCosts),
              guarded(LANDED_COST_MANAGE, 'purchasing/landed-costs/new', pages.landedCost),
              guarded('purchases.view', 'purchasing/landed-costs/:voucherId', pages.landedCost),
              guarded('purchases.view', 'purchasing/supplier-performance', pages.supplierPerformance),
              guarded('storefront.view', 'storefront', pages.storefrontSettings),
              guarded('storefront.view', 'storefront/theme', pages.storefrontTheme),
              guarded('storefront.view', 'storefront/menus', pages.storefrontMenus),
              guarded('storefront.view', 'storefront/homepage', pages.storefrontHomepage),
              guarded('storefront.view', 'storefront/product-groups', pages.storefrontProductGroups),
              guarded('storefront.view', 'storefront/banners', pages.storefrontBanners),
              guarded('storefront.view', 'storefront/pages', pages.storeBuilderPages),
              guarded('storefront.view', 'storefront/festivals', pages.storefrontFestivals),
              guarded('shipping.manage', 'storefront/shipping', pages.storefrontShipping),
              guarded('shipping.manage', 'storefront/shipping/couriers', pages.storefrontCouriers),
              guarded('shipping.manage', 'storefront/shipping/pickup-points', pages.storefrontPickupPoints),
              guarded('payment_gateways.manage', 'storefront/payments', pages.storefrontPayments),
              guarded('online_catalog.view', 'storefront/categories', pages.webCategories),
              guarded('online_catalog.view', 'storefront/brands', pages.webBrands),
              // P1a: viewers see guides read-only; creating, editing and deleting need online_catalog.manage.
              guarded('online_catalog.view', 'storefront/size-guides', pages.sizeGuides),
              guarded('storefront.manage', 'storefront/redirects', pages.storefrontRedirects),
              // AI2a: viewers see drafts and bundle ideas; writing, approving and applying need online_catalog.manage (page and API).
              guarded('online_catalog.view', 'storefront/ai', pages.onlineAiHelp),
              // AI2b: settings and chats both need storefront.manage (page and API); the tab also needs AI on.
              guarded('storefront.manage', 'storefront/assistant', pages.storefrontAssistant),
              { path: 'online-store/ai', element: <OnlineStoreAiRedirect /> },
              { path: 'content', element: <ContentRedirect /> },
              guarded('cms.manage', 'content/pages', pages.contentPages),
              guarded('cms.manage', 'content/pages/new', pages.contentPage),
              guarded('cms.manage', 'content/pages/:pageId', pages.contentPage),
              guarded('cms.manage', 'content/blog', pages.contentBlog),
              guarded('cms.manage', 'content/blog/new', pages.contentBlogPost),
              guarded('cms.manage', 'content/blog/:postId', pages.contentBlogPost),
              guarded('cms.manage', 'content/faq', pages.contentFaq),
              guarded('cms.manage', 'content/messages', pages.contentMessages),
              guarded('cms.manage', 'content/newsletter', pages.contentNewsletter),
              // B8b: one route for the list and the opened submission (bell links point at /content/forms/{id}).
              guarded('forms.view', 'content/forms/:submissionId?', pages.contentForms),
              guarded('media.manage', 'media', pages.mediaLibrary),
              guarded('branches.view', 'branches', pages.branches),
              guarded('users.view', 'users', pages.users),
              guarded('roles.view', 'roles', pages.roles),
              guarded(ORGANIZATION_PERMISSIONS, 'organization', pages.organization),
              guarded('sms.view', 'settings/sms', pages.sms),
              guarded('webhooks.manage', 'settings/webhooks', pages.webhooks),
              guarded('pos.terminals.manage', 'settings/tills', pages.tills),
              plain('app_design.manage', 'page-designs', pages.pageDesigns),
              plain('app_design.manage', 'page-designs/styles', pages.adminStyles),
              guarded('audit.view', 'audit-log', pages.auditLog),
              guarded('audit.view', 'audit-log/sign-ins', pages.signIns),
              { element: <RequirePlatformAdmin />, children: [{ path: 'platform/organizations', ...pages.platformOrganizations }] },
              framed('profile', pages.profile),
              framed('system-status', pages.systemStatus),
              {
                element: <RequirePlatformAdmin />,
                children: [
                  { path: 'system-status/errors', ...pages.systemErrors },
                  { path: 'system-status/errors/:errorId', ...pages.systemError },
                ],
              },
              { path: '*', element: <NotFoundPage /> },
            ],
          },
        ],
      },
    ],
  },
]
