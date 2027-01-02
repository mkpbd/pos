import { accountMappingParts } from '@/features/accounting/pages/account-mapping-page.design'
import { accountingSettingsParts } from '@/features/accounting/pages/accounting-settings-page.design'
import { chartOfAccountsParts } from '@/features/accounting/pages/accounts-page.design'
import { statementsLayout, statementsParts } from '@/features/accounting/pages/financial-reports-page.design'
import { journalParts, journalsParts, newJournalParts } from '@/features/accounting/pages/journal-pages.design'
import { ledgerParts } from '@/features/accounting/pages/ledger-page.design'
import { openingBalancesParts } from '@/features/accounting/pages/opening-balances-page.design'
import { reconciliationParts, reconciliationsParts } from '@/features/accounting/pages/reconcile-pages.design'
import { aiInsightsLayout, aiInsightsParts } from '@/features/ai/pages/ai-insights-page.design'
import { auditLogParts } from '@/features/audit/pages/audit-log-page.design'
import { signInsParts } from '@/features/audit/pages/sign-ins-page.design'
import { branchesParts } from '@/features/branches/pages/branches-page.design'
import { catalogParts } from '@/features/catalog/pages/catalog-page.design'
import { codRemittanceLayout, codRemittanceParts, codRemittancesParts } from '@/features/cod-remittances/pages/remittance-pages.design'
import { blogPostLayout, blogPostParts, newBlogPostLayout, newBlogPostParts } from '@/features/content/pages/blog-post-editor-page.design'
import { blogPostsParts } from '@/features/content/pages/blog-posts-page.design'
import { faqParts } from '@/features/content/pages/faq-page.design'
import { formSubmissionsParts } from '@/features/content/pages/form-submissions-page.design'
import { contactMessagesParts } from '@/features/content/pages/messages-page.design'
import { subscribersParts } from '@/features/content/pages/newsletter-page.design'
import { contentPageLayout, contentPageParts, newContentPageLayout, newContentPageParts } from '@/features/content/pages/page-editor-page.design'
import { contentPagesParts } from '@/features/content/pages/pages-page.design'
import { customerLayout, customerParts } from '@/features/customers/pages/customer-page.design'
import { customersParts } from '@/features/customers/pages/customers-page.design'
import { dashboardLayout, dashboardParts } from '@/features/dashboard/pages/dashboard-page.design'
import { expensesParts } from '@/features/expenses/pages/expenses-page.design'
import { advancesParts } from '@/features/hr/pages/advances-page.design'
import { employeeParts } from '@/features/hr/pages/employee-page.design'
import { employeesParts } from '@/features/hr/pages/employees-page.design'
import { holidaysParts } from '@/features/hr/pages/holidays-page.design'
import { hrSettingsParts } from '@/features/hr/pages/hr-settings-page.design'
import { attendanceSummaryParts, commissionParts, lateAbsenceParts } from '@/features/hr/pages/report-pages.design'
import { leaveRequestsParts, myLeaveParts } from '@/features/hr/pages/leave-pages.design'
import { loyaltyLayout, loyaltyParts } from '@/features/loyalty/pages/loyalty-page.design'
import { myPayslipsParts } from '@/features/hr/pages/my-payslips-page.design'
import { myRosterParts } from '@/features/hr/pages/my-roster-page.design'
import { payrollRunsParts } from '@/features/hr/pages/payroll-runs-page.design'
import { shiftsParts } from '@/features/hr/pages/shifts-page.design'
import { importLayout, importParts, importsParts, newImportLayout, newImportParts } from '@/features/imports/pages/import-pages.design'
import { adjustmentLayout, adjustmentParts, adjustmentsParts } from '@/features/inventory/pages/adjustment-pages.design'
import { assembliesParts, assemblyLayout, assemblyParts } from '@/features/inventory/pages/assembly-pages.design'
import { batchTraceLayout, batchTraceParts } from '@/features/inventory/pages/batch-trace-page.design'
import { locationsParts } from '@/features/inventory/pages/locations-page.design'
import { recallsParts } from '@/features/inventory/pages/recalls-page.design'
import { serialsParts } from '@/features/inventory/pages/serials-page.design'
import { batchesParts, movementsParts, stockParts, valuationParts } from '@/features/inventory/pages/stock-page.design'
import { stocktakesParts } from '@/features/inventory/pages/stocktake-pages.design'
import { stockRequestLayout, stockRequestParts, transfersParts } from '@/features/inventory/pages/transfer-pages.design'
import { landedCostsParts } from '@/features/landed-cost/pages/voucher-pages.design'
import { campaignLayout, campaignParts, campaignsParts } from '@/features/marketing/pages/campaigns-page.design'
import { feedsParts } from '@/features/marketing/pages/feeds-page.design'
import { newsletterCampaignLayout, newsletterCampaignParts, newsletterCampaignsParts } from '@/features/marketing/pages/newsletter-pages.design'
import { shortLinksParts } from '@/features/marketing/pages/short-links-page.design'
import { trackingLayout, trackingParts } from '@/features/marketing/pages/tracking-page.design'
import { socialParts } from '@/features/marketing/pages/social-page.design'
import { mediaParts } from '@/features/media/pages/media-library-page.design'
import { productListingLayout, productListingParts } from '@/features/online-catalog/pages/product-listing-page.design'
import { webBrandsParts, webCategoriesParts } from '@/features/online-catalog/pages/web-taxonomy-pages.design'
import { customerPaymentsParts, paymentsParts } from '@/features/payments/pages/payment-pages.design'
import { purchasingSettingsParts } from '@/features/procurement/pages/purchasing-settings-page.design'
import { newRequisitionLayout, newRequisitionParts, requisitionLayout, requisitionParts, requisitionsParts } from '@/features/procurement/pages/requisition-pages.design'
import { newRfqLayout, newRfqParts, rfqLayout, rfqParts, rfqsParts } from '@/features/procurement/pages/rfq-pages.design'
import { newProductLayout, newProductParts, productLayout, productParts } from '@/features/products/pages/product-editor-page.design'
import { productsParts } from '@/features/products/pages/products-page.design'
import { newPromotionLayout, newPromotionParts, promotionLayout, promotionParts } from '@/features/promotions/pages/promotion-editor-page.design'
import { promotionsParts } from '@/features/promotions/pages/promotions-page.design'
import { billsParts } from '@/features/purchasing/pages/bills-page.design'
import { expectedDeliveriesParts } from '@/features/purchasing/pages/expected-deliveries-page.design'
import { newPurchaseOrderLayout, newPurchaseOrderParts, purchaseOrderLayout, purchaseOrderParts, purchaseOrdersParts } from '@/features/purchasing/pages/order-pages.design'
import { purchaseReturnsParts, receiptLayout, receiptParts, receiptsParts } from '@/features/purchasing/pages/receipt-pages.design'
import { supplierRefundsParts } from '@/features/purchasing/pages/refund-pages.design'
import { purchaseReturnLayout, purchaseReturnParts } from '@/features/purchasing/pages/return-page.design'
import { cashRegistersParts, registerSessionsParts } from '@/features/registers/pages/register-pages.design'
import { reportParts } from '@/features/reports/pages/report-page.design'
import { reportsParts } from '@/features/reports/pages/reports-page.design'
import { saleReturnLayout, saleReturnParts, saleReturnsParts } from '@/features/returns/pages/return-pages.design'
import { questionsParts } from '@/features/reviews/pages/questions-page.design'
import { reviewsParts } from '@/features/reviews/pages/reviews-page.design'
import { saleLayout, saleParts, salesParts } from '@/features/sales/pages/sales-pages.design'
import { couriersParts } from '@/features/shipping/pages/couriers-page.design'
import { pickupPointsParts } from '@/features/shipping/pages/pickup-points-page.design'
import { shippingParts } from '@/features/shipping/pages/shipping-page.design'
import { storePagesParts } from '@/features/store-builder/pages/pages-page.design'
import { assistantParts } from '@/features/storefront/pages/assistant-page.design'
import { bannersParts } from '@/features/storefront/pages/banners-page.design'
import { festivalsParts } from '@/features/storefront/pages/festivals-page.design'
import { homepageParts, productGroupsParts } from '@/features/storefront/pages/homepage-page.design'
import { menusLayout, menusParts } from '@/features/storefront/pages/menus-page.design'
import { redirectsParts } from '@/features/storefront/pages/redirects-page.design'
import { sizeGuidesParts } from '@/features/storefront/pages/size-guides-page.design'
import { themeLayout, themeParts } from '@/features/storefront/pages/theme-page.design'
import { storeSettingsLayout, storeSettingsParts } from '@/features/storefront/pages/storefront-settings-page.design'
import { inventorySettingsParts } from '@/features/supply-chain/pages/inventory-settings-page.design'
import { supplierPerformanceParts } from '@/features/supplier-performance/pages/supplier-performance-page.design'
import { suppliersParts } from '@/features/suppliers/pages/suppliers-page.design'
import { smsLayout, smsParts } from '@/features/sms/pages/sms-page.design'
import { organizationLayout, organizationParts } from '@/features/organization/pages/organization-page.design'
import { paymentMethodsParts } from '@/features/online-payments/pages/payment-methods-page.design'
import { profileLayout, profileParts } from '@/features/profile/pages/profile-page.design'
import { tillsLayout, tillsParts } from '@/features/tills/pages/tills-page.design'
import { webhooksLayout, webhooksParts } from '@/features/webhooks/pages/webhooks-page.design'
import { demandEventsParts } from '@/features/supply-chain/pages/demand-events-page.design'
import { supplierLayout, supplierParts } from '@/features/supply-chain/pages/supplier-page.design'
import { blockedNumbersParts } from '@/features/web-orders/pages/blocked-numbers-page.design'
import { webOrdersParts } from '@/features/web-orders/pages/web-orders-board.design'
import { webReturnsParts } from '@/features/web-returns/pages/web-return-pages.design'
import type { AppPageDefinition } from './define-page'
import { FRAMES, type Frame } from './frames'
import { windowsOf } from './windows'
import type { PageLayout, PageParts } from './parts'

/**
 * U4: the parts of the pages that mark them (components/common/page-part.tsx), by page id: each
 * page is added here in the same change that marks it. `manifest.test.ts` asks for a new
 * app-pages.json when something changes, `page-marks.test.ts` compares ids and marks.
 */
export const PARTS: Readonly<Record<string, PageParts>> = {
  'customers.list': customersParts,
  'customers.customer': customerParts,
  dashboard: dashboardParts,
  reports: reportsParts,
  'reports.report': reportParts,
  ai: aiInsightsParts,
  sales: salesParts,
  'sales.sale': saleParts,
  returns: saleReturnsParts,
  'returns.return': saleReturnParts,
  promotions: promotionsParts,
  'promotions.new': newPromotionParts,
  'promotions.promotion': promotionParts,
  'cash-registers': cashRegistersParts,
  'cash-registers.sessions': registerSessionsParts,
  'web-orders': webOrdersParts,
  'web-orders.blocked-numbers': blockedNumbersParts,
  'web-returns': webReturnsParts,
  'cod-remittances': codRemittancesParts,
  'cod-remittances.remittance': codRemittanceParts,
  products: productsParts,
  'products.new': newProductParts,
  'products.product': productParts,
  'products.product.online-store': productListingParts,
  catalog: catalogParts,
  imports: importsParts,
  'imports.new': newImportParts,
  'imports.import': importParts,
  inventory: stockParts,
  'inventory.movements': movementsParts,
  'inventory.valuation': valuationParts,
  'inventory.serials': serialsParts,
  'inventory.batches': batchesParts,
  'inventory.batches.batch': batchTraceParts,
  'inventory.recalls': recallsParts,
  'inventory.adjustments': adjustmentsParts,
  'inventory.adjustments.adjustment': adjustmentParts,
  'inventory.transfers': transfersParts,
  'inventory.transfers.request': stockRequestParts,
  'inventory.assemblies': assembliesParts,
  'inventory.assemblies.assembly': assemblyParts,
  'inventory.stocktakes': stocktakesParts,
  'inventory.locations': locationsParts,
  'inventory.settings': inventorySettingsParts,
  'purchasing.orders': purchaseOrdersParts,
  'purchasing.orders.new': newPurchaseOrderParts,
  'purchasing.orders.order': purchaseOrderParts,
  'purchasing.requisitions': requisitionsParts,
  'purchasing.requisitions.new': newRequisitionParts,
  'purchasing.requisitions.requisition': requisitionParts,
  'purchasing.rfqs': rfqsParts,
  'purchasing.rfqs.new': newRfqParts,
  'purchasing.rfqs.rfq': rfqParts,
  'purchasing.demand-events': demandEventsParts,
  'purchasing.expected-deliveries': expectedDeliveriesParts,
  'purchasing.receipts': receiptsParts,
  'purchasing.receipts.receipt': receiptParts,
  'purchasing.returns': purchaseReturnsParts,
  'purchasing.returns.return': purchaseReturnParts,
  'purchasing.landed-costs': landedCostsParts,
  'purchasing.supplier-performance': supplierPerformanceParts,
  'purchasing.bills': billsParts,
  'purchasing.supplier-refunds': supplierRefundsParts,
  'purchasing.settings': purchasingSettingsParts,
  loyalty: loyaltyParts,
  'settings.sms': smsParts,
  'settings.webhooks': webhooksParts,
  'settings.tills': tillsParts,
  organization: organizationParts,
  profile: profileParts,
  suppliers: suppliersParts,
  'suppliers.supplier': supplierParts,
  payments: paymentsParts,
  'payments.customers': customerPaymentsParts,
  expenses: expensesParts,
  accounting: chartOfAccountsParts,
  'accounting.ledger': ledgerParts,
  'accounting.statements': statementsParts,
  'accounting.journals': journalsParts,
  'accounting.journals.new': newJournalParts,
  'accounting.journals.journal': journalParts,
  'accounting.reconciliations': reconciliationsParts,
  'accounting.reconciliations.reconciliation': reconciliationParts,
  'accounting.opening-balances': openingBalancesParts,
  'accounting.mapping': accountMappingParts,
  'accounting.settings': accountingSettingsParts,
  'hr.employees': employeesParts,
  'hr.employees.employee': employeeParts,
  'hr.shifts': shiftsParts,
  'hr.leave': myLeaveParts,
  'hr.leave.requests': leaveRequestsParts,
  'hr.holidays': holidaysParts,
  'hr.attendance.summary': attendanceSummaryParts,
  'hr.attendance.late': lateAbsenceParts,
  'hr.commission': commissionParts,
  'hr.payroll': payrollRunsParts,
  'hr.advances': advancesParts,
  'hr.payslips': myPayslipsParts,
  'hr.my-roster': myRosterParts,
  'hr.settings': hrSettingsParts,
  'marketing.campaigns': campaignsParts,
  'marketing.campaigns.campaign': campaignParts,
  'marketing.short-links': shortLinksParts,
  'marketing.social': socialParts,
  'marketing.feeds': feedsParts,
  'marketing.tracking': trackingParts,
  'marketing.newsletter': newsletterCampaignsParts,
  'marketing.newsletter.campaign': newsletterCampaignParts,
  reviews: reviewsParts,
  'reviews.questions': questionsParts,
  storefront: storeSettingsParts,
  'storefront.theme': themeParts,
  'storefront.payments': paymentMethodsParts,
  'storefront.pages': storePagesParts,
  'storefront.banners': bannersParts,
  'storefront.festivals': festivalsParts,
  'storefront.categories': webCategoriesParts,
  'storefront.brands': webBrandsParts,
  'storefront.size-guides': sizeGuidesParts,
  'storefront.menus': menusParts,
  'storefront.homepage': homepageParts,
  'storefront.product-groups': productGroupsParts,
  'storefront.assistant': assistantParts,
  'storefront.shipping': shippingParts,
  'storefront.shipping.couriers': couriersParts,
  'storefront.shipping.pickup-points': pickupPointsParts,
  'storefront.redirects': redirectsParts,
  media: mediaParts,
  'content.pages': contentPagesParts,
  'content.pages.new': newContentPageParts,
  'content.pages.page': contentPageParts,
  'content.blog': blogPostsParts,
  'content.blog.new': newBlogPostParts,
  'content.blog.post': blogPostParts,
  'content.faq': faqParts,
  'content.messages': contactMessagesParts,
  'content.forms.submission': formSubmissionsParts,
  'content.newsletter': subscribersParts,
  branches: branchesParts,
  'audit-log': auditLogParts,
  'audit-log.sign-ins': signInsParts,
}

/** U5: how those parts stand, for the pages that have more than one column or a width of their own. */
export const LAYOUTS: Readonly<Record<string, PageLayout>> = {
  loyalty: loyaltyLayout,
  'settings.sms': smsLayout,
  'settings.webhooks': webhooksLayout,
  'settings.tills': tillsLayout,
  organization: organizationLayout,
  profile: profileLayout,
  storefront: storeSettingsLayout,
  'storefront.theme': themeLayout,
  'storefront.menus': menusLayout,
  dashboard: dashboardLayout,
  ai: aiInsightsLayout,
  'sales.sale': saleLayout,
  'returns.return': saleReturnLayout,
  'promotions.new': newPromotionLayout,
  'promotions.promotion': promotionLayout,
  'cod-remittances.remittance': codRemittanceLayout,
  'products.new': newProductLayout,
  'products.product': productLayout,
  'products.product.online-store': productListingLayout,
  'imports.new': newImportLayout,
  'imports.import': importLayout,
  'inventory.batches.batch': batchTraceLayout,
  'inventory.adjustments.adjustment': adjustmentLayout,
  'inventory.transfers.request': stockRequestLayout,
  'inventory.assemblies.assembly': assemblyLayout,
  'purchasing.orders.new': newPurchaseOrderLayout,
  'purchasing.orders.order': purchaseOrderLayout,
  'purchasing.requisitions.new': newRequisitionLayout,
  'purchasing.requisitions.requisition': requisitionLayout,
  'purchasing.rfqs.new': newRfqLayout,
  'purchasing.rfqs.rfq': rfqLayout,
  'purchasing.receipts.receipt': receiptLayout,
  'purchasing.returns.return': purchaseReturnLayout,
  'suppliers.supplier': supplierLayout,
  'customers.customer': customerLayout,
  'accounting.statements': statementsLayout,
  'marketing.campaigns.campaign': campaignLayout,
  'marketing.tracking': trackingLayout,
  'marketing.newsletter.campaign': newsletterCampaignLayout,
  'content.pages.new': newContentPageLayout,
  'content.pages.page': contentPageLayout,
  'content.blog.new': newBlogPostLayout,
  'content.blog.post': blogPostLayout,
}

function pageOf({ id, title, group, route, head, whole }: Frame): AppPageDefinition {
  const own = PARTS[id]
  if (!own) return { id, title, group, route, parts: { page: { ...whole, required: true } } }
  const named = own.header ? { ...own, header: { ...own.header, fields: { ...head, ...own.header.fields } } } : own
  return { id, title, group, route, parts: { ...named, page: whole }, layout: LAYOUTS[id] }
}

const windows = windowsOf(FRAMES)

/** U1: the application pages that can be designed. U5b: each is followed by the windows opened from it. */
export const APP_PAGES: readonly AppPageDefinition[] = FRAMES.map(pageOf).flatMap((page) => [page, ...windows.filter((one) => one.window?.page === page.id)])

const byId = new Map(APP_PAGES.map((page) => [page.id, page]))

export const appPage = (id: string | null | undefined): AppPageDefinition | undefined => (id ? byId.get(id) : undefined)
