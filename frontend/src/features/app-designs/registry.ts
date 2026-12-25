import { chartOfAccountsParts } from '@/features/accounting/pages/accounts-page.design'
import { journalsParts } from '@/features/accounting/pages/journal-pages.design'
import { reconciliationsParts } from '@/features/accounting/pages/reconcile-pages.design'
import { auditLogParts } from '@/features/audit/pages/audit-log-page.design'
import { signInsParts } from '@/features/audit/pages/sign-ins-page.design'
import { branchesParts } from '@/features/branches/pages/branches-page.design'
import { catalogParts } from '@/features/catalog/pages/catalog-page.design'
import { codRemittancesParts } from '@/features/cod-remittances/pages/remittance-pages.design'
import { blogPostsParts } from '@/features/content/pages/blog-posts-page.design'
import { faqParts } from '@/features/content/pages/faq-page.design'
import { formSubmissionsParts } from '@/features/content/pages/form-submissions-page.design'
import { contactMessagesParts } from '@/features/content/pages/messages-page.design'
import { subscribersParts } from '@/features/content/pages/newsletter-page.design'
import { contentPagesParts } from '@/features/content/pages/pages-page.design'
import { customersParts } from '@/features/customers/pages/customers-page.design'
import { expensesParts } from '@/features/expenses/pages/expenses-page.design'
import { advancesParts } from '@/features/hr/pages/advances-page.design'
import { employeesParts } from '@/features/hr/pages/employees-page.design'
import { holidaysParts } from '@/features/hr/pages/holidays-page.design'
import { leaveRequestsParts, myLeaveParts } from '@/features/hr/pages/leave-pages.design'
import { myPayslipsParts } from '@/features/hr/pages/my-payslips-page.design'
import { myRosterParts } from '@/features/hr/pages/my-roster-page.design'
import { payrollRunsParts } from '@/features/hr/pages/payroll-runs-page.design'
import { shiftsParts } from '@/features/hr/pages/shifts-page.design'
import { importsParts } from '@/features/imports/pages/import-pages.design'
import { adjustmentsParts } from '@/features/inventory/pages/adjustment-pages.design'
import { assembliesParts } from '@/features/inventory/pages/assembly-pages.design'
import { locationsParts } from '@/features/inventory/pages/locations-page.design'
import { recallsParts } from '@/features/inventory/pages/recalls-page.design'
import { serialsParts } from '@/features/inventory/pages/serials-page.design'
import { batchesParts, movementsParts, stockParts } from '@/features/inventory/pages/stock-page.design'
import { stocktakesParts } from '@/features/inventory/pages/stocktake-pages.design'
import { transfersParts } from '@/features/inventory/pages/transfer-pages.design'
import { landedCostsParts } from '@/features/landed-cost/pages/voucher-pages.design'
import { campaignsParts } from '@/features/marketing/pages/campaigns-page.design'
import { newsletterCampaignsParts } from '@/features/marketing/pages/newsletter-pages.design'
import { shortLinksParts } from '@/features/marketing/pages/short-links-page.design'
import { socialParts } from '@/features/marketing/pages/social-page.design'
import { mediaParts } from '@/features/media/pages/media-library-page.design'
import { webBrandsParts, webCategoriesParts } from '@/features/online-catalog/pages/web-taxonomy-pages.design'
import { customerPaymentsParts, paymentsParts } from '@/features/payments/pages/payment-pages.design'
import { requisitionsParts } from '@/features/procurement/pages/requisition-pages.design'
import { rfqsParts } from '@/features/procurement/pages/rfq-pages.design'
import { productsParts } from '@/features/products/pages/products-page.design'
import { promotionsParts } from '@/features/promotions/pages/promotions-page.design'
import { billsParts } from '@/features/purchasing/pages/bills-page.design'
import { expectedDeliveriesParts } from '@/features/purchasing/pages/expected-deliveries-page.design'
import { purchaseOrdersParts } from '@/features/purchasing/pages/order-pages.design'
import { purchaseReturnsParts, receiptsParts } from '@/features/purchasing/pages/receipt-pages.design'
import { supplierRefundsParts } from '@/features/purchasing/pages/refund-pages.design'
import { cashRegistersParts, registerSessionsParts } from '@/features/registers/pages/register-pages.design'
import { saleReturnsParts } from '@/features/returns/pages/return-pages.design'
import { questionsParts } from '@/features/reviews/pages/questions-page.design'
import { reviewsParts } from '@/features/reviews/pages/reviews-page.design'
import { salesParts } from '@/features/sales/pages/sales-pages.design'
import { couriersParts } from '@/features/shipping/pages/couriers-page.design'
import { pickupPointsParts } from '@/features/shipping/pages/pickup-points-page.design'
import { storePagesParts } from '@/features/store-builder/pages/pages-page.design'
import { bannersParts } from '@/features/storefront/pages/banners-page.design'
import { festivalsParts } from '@/features/storefront/pages/festivals-page.design'
import { redirectsParts } from '@/features/storefront/pages/redirects-page.design'
import { sizeGuidesParts } from '@/features/storefront/pages/size-guides-page.design'
import { suppliersParts } from '@/features/suppliers/pages/suppliers-page.design'
import { demandEventsParts } from '@/features/supply-chain/pages/demand-events-page.design'
import { blockedNumbersParts } from '@/features/web-orders/pages/blocked-numbers-page.design'
import { webOrdersParts } from '@/features/web-orders/pages/web-orders-board.design'
import { webReturnsParts } from '@/features/web-returns/pages/web-return-pages.design'
import type { AppPageDefinition } from './define-page'
import { FRAMES, type Frame } from './frames'
import type { PageParts } from './parts'

/**
 * U4: the parts of the pages that mark them (components/common/page-part.tsx), by page id: each
 * page is added here in the same change that marks it. `manifest.test.ts` asks for a new
 * app-pages.json when something changes, `page-marks.test.ts` compares ids and marks.
 */
export const PARTS: Readonly<Record<string, PageParts>> = {
  'customers.list': customersParts,
  sales: salesParts,
  returns: saleReturnsParts,
  promotions: promotionsParts,
  'cash-registers': cashRegistersParts,
  'cash-registers.sessions': registerSessionsParts,
  'web-orders': webOrdersParts,
  'web-orders.blocked-numbers': blockedNumbersParts,
  'web-returns': webReturnsParts,
  'cod-remittances': codRemittancesParts,
  products: productsParts,
  catalog: catalogParts,
  imports: importsParts,
  inventory: stockParts,
  'inventory.movements': movementsParts,
  'inventory.serials': serialsParts,
  'inventory.batches': batchesParts,
  'inventory.recalls': recallsParts,
  'inventory.adjustments': adjustmentsParts,
  'inventory.transfers': transfersParts,
  'inventory.assemblies': assembliesParts,
  'inventory.stocktakes': stocktakesParts,
  'inventory.locations': locationsParts,
  'purchasing.orders': purchaseOrdersParts,
  'purchasing.requisitions': requisitionsParts,
  'purchasing.rfqs': rfqsParts,
  'purchasing.demand-events': demandEventsParts,
  'purchasing.expected-deliveries': expectedDeliveriesParts,
  'purchasing.receipts': receiptsParts,
  'purchasing.returns': purchaseReturnsParts,
  'purchasing.landed-costs': landedCostsParts,
  'purchasing.bills': billsParts,
  'purchasing.supplier-refunds': supplierRefundsParts,
  suppliers: suppliersParts,
  payments: paymentsParts,
  'payments.customers': customerPaymentsParts,
  expenses: expensesParts,
  accounting: chartOfAccountsParts,
  'accounting.journals': journalsParts,
  'accounting.reconciliations': reconciliationsParts,
  'hr.employees': employeesParts,
  'hr.shifts': shiftsParts,
  'hr.leave': myLeaveParts,
  'hr.leave.requests': leaveRequestsParts,
  'hr.holidays': holidaysParts,
  'hr.payroll': payrollRunsParts,
  'hr.advances': advancesParts,
  'hr.payslips': myPayslipsParts,
  'hr.my-roster': myRosterParts,
  'marketing.campaigns': campaignsParts,
  'marketing.short-links': shortLinksParts,
  'marketing.social': socialParts,
  'marketing.newsletter': newsletterCampaignsParts,
  reviews: reviewsParts,
  'reviews.questions': questionsParts,
  'storefront.pages': storePagesParts,
  'storefront.banners': bannersParts,
  'storefront.festivals': festivalsParts,
  'storefront.categories': webCategoriesParts,
  'storefront.brands': webBrandsParts,
  'storefront.size-guides': sizeGuidesParts,
  'storefront.shipping.couriers': couriersParts,
  'storefront.shipping.pickup-points': pickupPointsParts,
  'storefront.redirects': redirectsParts,
  media: mediaParts,
  'content.pages': contentPagesParts,
  'content.blog': blogPostsParts,
  'content.faq': faqParts,
  'content.messages': contactMessagesParts,
  'content.forms.submission': formSubmissionsParts,
  'content.newsletter': subscribersParts,
  branches: branchesParts,
  'audit-log': auditLogParts,
  'audit-log.sign-ins': signInsParts,
}

function pageOf({ id, title, group, route, head, whole }: Frame): AppPageDefinition {
  const own = PARTS[id]
  if (!own) return { id, title, group, route, parts: { page: { ...whole, required: true } } }
  const named = own.header ? { ...own, header: { ...own.header, fields: { ...head, ...own.header.fields } } } : own
  return { id, title, group, route, parts: { ...named, page: whole } }
}

/** U1: the application pages that can be designed. */
export const APP_PAGES: readonly AppPageDefinition[] = FRAMES.map(pageOf)

const byId = new Map(APP_PAGES.map((page) => [page.id, page]))

export const appPage = (id: string | null | undefined): AppPageDefinition | undefined => (id ? byId.get(id) : undefined)
