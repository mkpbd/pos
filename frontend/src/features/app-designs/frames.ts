import type { AdminMessageKey } from '@/i18n/types'
import type { AppFieldDefinition, AppPartDefinition, PageName } from './define-page'
import { frameId } from './frame-id'

/*
 * U2: the admin pages that can be designed. Every one can be designed as a whole: the page itself
 * is one part that stays as it is, with its title and description in the design's words, spaced,
 * styled and with extra content around it. The pages know nothing of it — app/routes.tsx wraps
 * them (./design-frame.tsx). The parts of those that mark them are added in ./registry.ts (U4).
 */

/**
 * What a design may do with the page's title and description:
 * - `words`: both have the design's words (the description can also be left out);
 * - `title`: the page has a title only;
 * - `title+live`: the description is made of live data, so it can only be left out;
 * - `live`: the title is live too (a number, a name), so it stays;
 * - `none`: a live title and nothing else.
 */
type Head = 'words' | 'title' | 'title+live' | 'live' | 'none'

const TITLE: AppFieldDefinition = { label: 'appDesigns.field.title', required: true, fixed: true }
const TEXT: AppFieldDefinition = { label: 'appDesigns.field.description', fixed: true }
const LIVE_TEXT: AppFieldDefinition = { ...TEXT, words: false }
const HEAD: Record<Head, Record<string, AppFieldDefinition>> = {
  words: { title: TITLE, description: TEXT },
  title: { title: TITLE },
  'title+live': { title: TITLE, description: LIVE_TEXT },
  live: { description: LIVE_TEXT },
  none: {},
}

type Page = readonly [route: string, title: PageName, head?: Head, kind?: 'protected']

const named = (en: string, bn: string): PageName => ({ en, bn })

/** `protected`: money, stock, the ledger, approvals, access and secrets — steps nobody may lose. */
const PAGES: readonly (readonly [group: AdminMessageKey, pages: readonly Page[]])[] = [
  ['nav.customers', [['/customers', 'customers.title'], ['/customers/:customerId', named('One customer', 'একজন কাস্টমার'), 'live']]],
  ['nav.reports', [
    ['/dashboard', 'nav.dashboard', 'title+live'],
    ['/reports', 'nav.reports'],
    ['/reports/:reportKey', named('One report', 'একটি রিপোর্ট'), 'live'],
    ['/ai', 'nav.ai'],
  ]],
  ['nav.sales', [
    ['/pos', 'nav.pos', 'none', 'protected'],
    ['/sales', 'nav.sales'],
    ['/sales/:saleId', named('One sale', 'একটি বিক্রি'), 'none'],
    ['/sales/:saleId/return', named('Return of a sale', 'বিক্রির মাল ফেরত'), 'live', 'protected'],
    ['/returns', 'nav.returns'],
    ['/returns/:returnId', named('One return', 'একটি ফেরত'), 'none'],
    ['/layaways', 'nav.layaways', 'words', 'protected'],
    ['/gift-cards', 'nav.giftCards', 'words', 'protected'],
    ['/loyalty', 'nav.loyalty'],
    ['/promotions', 'nav.promotions'],
    ['/promotions/new', 'promotions.new'],
    ['/promotions/:promotionId', named('One promotion', 'একটি অফার'), 'live'],
    ['/cash-registers', 'nav.cashRegisters'],
    ['/cash-registers/sessions', named('Cash register sessions', 'ক্যাশ রেজিস্টারের সেশন')],
    ['/cash-registers/sessions/:sessionId', named('One cash register session', 'ক্যাশ রেজিস্টারের একটি সেশন'), 'none', 'protected'],
  ]],
  ['nav.webOrders', [
    ['/web-orders', 'nav.webOrders'],
    ['/web-orders/new', named('New web order', 'নতুন অনলাইন অর্ডার'), 'title', 'protected'],
    ['/web-orders/:orderId', named('One web order', 'একটি অনলাইন অর্ডার'), 'none', 'protected'],
    ['/web-orders/:orderId/edit', named('Change a web order', 'অনলাইন অর্ডার বদলানো'), 'none', 'protected'],
    ['/web-orders/blocked-numbers', 'nav.blockedNumbers'],
    ['/web-returns', 'nav.webReturns'],
    ['/web-returns/:returnId', named('One web return', 'একটি অনলাইন ফেরত'), 'none', 'protected'],
    ['/live-chats/:chatId?', 'nav.liveChats'],
    ['/live-chats/settings', 'liveChats.settings.title'],
    ['/cod-remittances', 'nav.codRemittances'],
    ['/cod-remittances/new', 'cod.new.title', 'title', 'protected'],
    ['/cod-remittances/:remittanceId', named('One COD remittance', 'একটি COD জমা'), 'none'],
  ]],
  ['nav.products', [
    ['/products', 'nav.products'],
    ['/products/new', 'products.new', 'title'],
    ['/products/:productId', named('One product', 'একটি পণ্য'), 'none'],
    ['/products/:productId/online-store', named('Online listing of a product', 'পণ্যের অনলাইন লিস্টিং'), 'none'],
    ['/products/labels', 'labels.title', 'words', 'protected'],
    ['/catalog', 'nav.catalog'],
    ['/imports', 'imports.title'],
    ['/imports/new', 'imports.wizard.title'],
    ['/imports/:importId', named('One import', 'একটি ইমপোর্ট'), 'none'],
  ]],
  ['nav.inventory', [
    ['/inventory', 'nav.tab.inventory.stock'],
    ['/inventory/movements', 'nav.tab.inventory.movements'],
    ['/inventory/valuation', 'nav.tab.inventory.valuation'],
    ['/inventory/serials', 'nav.tab.inventory.serials'],
    ['/inventory/batches', 'nav.tab.inventory.batches'],
    ['/inventory/batches/:batchId', named('One batch', 'একটি ব্যাচ'), 'none'],
    ['/inventory/near-expiry', 'nav.tab.inventory.nearExpiry', 'words', 'protected'],
    ['/inventory/recalls', 'nav.tab.inventory.recalls'],
    ['/inventory/adjustments', named('Stock adjustments', 'স্টক সমন্বয়')],
    ['/inventory/adjustments/new', 'inventory.adjustments.newTitle', 'title', 'protected'],
    ['/inventory/adjustments/:adjustmentId', named('One stock adjustment', 'একটি স্টক সমন্বয়'), 'none'],
    ['/inventory/transfers', named('Stock transfers', 'স্টক ট্রান্সফার')],
    ['/inventory/transfers/new', 'inventory.transfers.newTitle', 'title', 'protected'],
    ['/inventory/transfers/request', 'inventory.transfers.requestStock', 'title'],
    ['/inventory/transfers/:transferId', named('One stock transfer', 'একটি স্টক ট্রান্সফার'), 'none', 'protected'],
    ['/inventory/assemblies', 'nav.tab.inventory.assemblies'],
    ['/inventory/assemblies/new', 'inventory.assemblies.new', 'title', 'protected'],
    ['/inventory/assemblies/:assemblyId', named('One assembly', 'একটি কিট তৈরি'), 'none'],
    ['/inventory/stocktakes', 'nav.tab.inventory.stocktakes'],
    ['/inventory/stocktakes/:stocktakeId', named('One stocktake', 'একটি স্টক গণনা'), 'none', 'protected'],
    ['/inventory/locations', 'nav.tab.inventory.locations'],
    ['/inventory/settings', named('Inventory settings', 'স্টকের সেটিংস')],
  ]],
  ['nav.purchasing', [
    ['/purchasing/orders', 'nav.tab.purchasing.orders'],
    ['/purchasing/orders/new', 'purchasing.order.new', 'title'],
    ['/purchasing/orders/:orderId', named('One purchase order', 'একটি ক্রয় অর্ডার'), 'none'],
    ['/purchasing/requisitions', 'nav.tab.purchasing.requisitions', 'title+live'],
    ['/purchasing/requisitions/new', 'procurement.reqForm.newTitle', 'title'],
    ['/purchasing/requisitions/:requisitionId', named('One requisition', 'একটি চাহিদাপত্র'), 'none'],
    ['/purchasing/approvals', 'nav.tab.purchasing.approvals', 'words', 'protected'],
    ['/purchasing/rfqs', 'nav.tab.purchasing.rfqs'],
    ['/purchasing/rfqs/new', 'procurement.rfqForm.newTitle', 'title'],
    ['/purchasing/rfqs/:rfqId', named('One RFQ', 'একটি কোটেশন অনুরোধ'), 'none'],
    ['/purchasing/reorder', 'nav.tab.purchasing.reorder', 'words', 'protected'],
    ['/purchasing/demand-events', 'nav.tab.purchasing.demandEvents'],
    ['/purchasing/expected-deliveries', 'nav.tab.purchasing.expectedDeliveries'],
    ['/purchasing/receipts', 'nav.tab.purchasing.receipts'],
    ['/purchasing/receipts/new', 'purchasing.receipts.receive', 'none', 'protected'],
    ['/purchasing/receipts/:receiptId', named('One receipt', 'একটি মাল গ্রহণ'), 'none'],
    ['/purchasing/returns', named('Returns to suppliers', 'সাপ্লায়ারকে ফেরত')],
    ['/purchasing/returns/new', 'purchasing.return.newDirect', 'title', 'protected'],
    ['/purchasing/returns/:returnId', named('One return to a supplier', 'সাপ্লায়ারকে একটি ফেরত'), 'none'],
    ['/purchasing/landed-costs', 'nav.tab.purchasing.landedCosts'],
    ['/purchasing/landed-costs/new', 'landedCost.form.new', 'title', 'protected'],
    ['/purchasing/landed-costs/:voucherId', named('One landed cost voucher', 'একটি ল্যান্ডেড কস্ট ভাউচার'), 'none', 'protected'],
    ['/purchasing/bills', 'nav.tab.purchasing.bills'],
    ['/purchasing/payments', 'nav.tab.purchasing.payments', 'words', 'protected'],
    ['/purchasing/supplier-refunds', 'nav.tab.purchasing.refunds'],
    ['/purchasing/supplier-performance', 'nav.tab.purchasing.performance'],
    ['/purchasing/settings', named('Purchasing settings', 'কেনাকাটার সেটিংস')],
    ['/suppliers', 'nav.suppliers'],
    ['/suppliers/:supplierId', named('One supplier', 'একজন সাপ্লায়ার'), 'none'],
  ]],
  ['nav.accounting', [
    ['/payments', 'nav.tab.payments.ledger'],
    ['/payments/customers', 'nav.tab.payments.customers'],
    ['/expenses', 'nav.expenses'],
    ['/accounting', 'nav.tab.accounting.chart'],
    ['/accounting/journals', 'nav.tab.accounting.journals'],
    ['/accounting/journals/new', 'accounting.journals.new', 'words', 'protected'],
    ['/accounting/journals/:journalId', named('One journal', 'একটি জার্নাল'), 'title+live'],
    ['/accounting/ledger', 'nav.tab.accounting.ledger'],
    ['/accounting/statements', 'nav.tab.accounting.statements'],
    ['/accounting/reconciliations', named('Bank reconciliations', 'ব্যাংকের হিসাব মেলানো')],
    ['/accounting/reconciliations/:reconciliationId', named('One bank reconciliation', 'ব্যাংকের একটি হিসাব মেলানো'), 'title+live', 'protected'],
    ['/accounting/opening-balances', 'nav.tab.accounting.openingBalances', 'words', 'protected'],
    ['/accounting/mapping', 'nav.tab.accounting.mapping'],
    ['/accounting/settings', named('Accounting settings', 'হিসাবের সেটিংস')],
  ]],
  ['nav.hr', [
    ['/hr/employees', 'nav.tab.hr.employees'],
    ['/hr/employees/:employeeId', named('One employee', 'একজন কর্মী'), 'live'],
    ['/hr/attendance', 'nav.tab.hr.attendance', 'words', 'protected'],
    ['/hr/attendance/summary', named('Attendance: month summary', 'হাজিরার মাসিক সারসংক্ষেপ')],
    ['/hr/attendance/late', 'nav.tab.hr.lateReport'],
    ['/hr/roster', 'nav.tab.hr.roster', 'words', 'protected'],
    ['/hr/shifts', 'nav.tab.hr.shifts'],
    ['/hr/leave', 'nav.tab.hr.leave'],
    ['/hr/leave/requests', 'nav.tab.hr.requests'],
    ['/hr/holidays', 'nav.tab.hr.holidays'],
    ['/hr/payroll', 'nav.tab.hr.payroll'],
    ['/hr/payroll/:runId', named('One payroll run', 'এক মাসের বেতন'), 'live', 'protected'],
    ['/hr/advances', 'nav.tab.hr.advances'],
    ['/hr/commission', 'nav.tab.hr.commission'],
    ['/hr/payslips', 'nav.tab.hr.payslips'],
    ['/hr/my-roster', 'nav.tab.hr.myRoster'],
    ['/hr/settings', named('HR settings', 'এইচআর সেটিংস')],
  ]],
  ['nav.marketing', [
    ['/marketing/campaigns', 'nav.tab.marketing.campaigns'],
    ['/marketing/campaigns/:campaignId', named('One campaign', 'একটি ক্যাম্পেইন'), 'none'],
    ['/marketing/short-links', 'nav.tab.marketing.shortLinks'],
    ['/marketing/social', 'nav.tab.marketing.social'],
    ['/marketing/feeds', 'nav.tab.marketing.feeds'],
    ['/marketing/tracking', 'nav.tab.marketing.tracking'],
    ['/marketing/newsletter', named('Newsletter campaigns', 'নিউজলেটার ক্যাম্পেইন')],
    ['/marketing/newsletter/:campaignId', named('One newsletter campaign', 'একটি নিউজলেটার ক্যাম্পেইন'), 'none'],
    ['/reviews', 'nav.tab.reviews.reviews'],
    ['/reviews/questions', named('Product questions', 'পণ্য নিয়ে প্রশ্ন')],
  ]],
  ['nav.storefront', [
    ['/storefront', 'nav.tab.storefront.settings'],
    ['/storefront/theme', 'nav.tab.storefront.theme'],
    ['/storefront/menus', 'nav.tab.storefront.menus'],
    ['/storefront/homepage', 'nav.tab.storefront.homepage'],
    ['/storefront/product-groups', 'nav.tab.storefront.productGroups'],
    ['/storefront/pages', 'nav.tab.storefront.pages'],
    ['/storefront/banners', 'nav.tab.storefront.banners'],
    ['/storefront/festivals', 'nav.tab.storefront.festivals'],
    ['/storefront/categories', 'nav.tab.storefront.categories'],
    ['/storefront/brands', 'nav.tab.storefront.brands'],
    ['/storefront/size-guides', 'nav.tab.storefront.sizeGuides'],
    ['/storefront/shipping', 'nav.tab.shipping.zones'],
    ['/storefront/shipping/couriers', 'nav.tab.shipping.couriers'],
    ['/storefront/shipping/pickup-points', 'nav.tab.shipping.pickupPoints'],
    ['/storefront/payments', named('Payment methods', 'পেমেন্ট পদ্ধতি'), 'words', 'protected'],
    ['/storefront/redirects', 'nav.tab.storefront.redirects'],
    ['/storefront/ai', 'nav.tab.storefront.ai'],
    ['/storefront/assistant', 'nav.tab.storefront.assistant'],
    ['/media', 'nav.media'],
  ]],
  ['nav.content', [
    ['/content/pages', 'nav.tab.content.pages'],
    ['/content/pages/new', 'content.pages.new'],
    ['/content/pages/:pageId', named('One page', 'একটি পেজ'), 'live'],
    ['/content/blog', 'nav.tab.content.blog'],
    ['/content/blog/new', 'content.blog.newTitle'],
    ['/content/blog/:postId', named('One blog post', 'একটি ব্লগ পোস্ট'), 'live'],
    ['/content/faq', 'nav.tab.content.faq'],
    ['/content/messages', 'nav.tab.content.messages'],
    ['/content/forms/:submissionId?', 'nav.tab.content.forms'],
    ['/content/newsletter', named('Newsletter subscribers', 'নিউজলেটারের গ্রাহক')],
  ]],
  ['nav.tab.settings', [
    ['/organization', 'nav.organization', 'words', 'protected'],
    ['/branches', 'nav.branches'],
    ['/users', 'nav.users', 'words', 'protected'],
    ['/roles', 'nav.roles', 'words', 'protected'],
    ['/settings/sms', 'nav.sms'],
    ['/settings/webhooks', 'nav.webhooks', 'words', 'protected'],
    ['/settings/tills', 'nav.tills', 'words', 'protected'],
    ['/audit-log', 'nav.auditLog'],
    ['/audit-log/sign-ins', 'nav.tab.audit.signIns'],
    ['/profile', 'profile.title', 'title+live', 'protected'],
    ['/system-status', 'nav.systemStatus', 'title+live'],
  ]],
]

/** `head`: what a design may say of the title and description; `whole`: the page as one part. */
export type Frame = { id: string; title: PageName; group: AdminMessageKey; route: string; head: Readonly<Record<string, AppFieldDefinition>>; whole: AppPartDefinition }

export const FRAMES: readonly Frame[] = PAGES.flatMap(([group, pages]) =>
  pages.map(([route, title, head = 'words', kind]) => ({
    id: frameId(route),
    title,
    group,
    route,
    head: HEAD[head],
    whole: { label: 'appDesigns.part.page', class: kind ?? 'functional', whole: true, fields: HEAD[head] },
  })),
)
