
import { common } from './en/common'
import { shell } from './en/shell'
import { nav } from './en/nav'
import { errors } from './en/errors'
import { auth } from './en/auth'
import { profile } from './en/profile'
import { pos } from './en/pos'
import { pay } from './en/pay'
import { exchange } from './en/exchange'
import { till } from './en/till'
import { registers } from './en/registers'
import { hr } from './en/hr'
import { sales } from './en/sales'
import { returns } from './en/returns'
import { customers } from './en/customers'
import { expenses } from './en/expenses'
import { giftCards } from './en/gift-cards'
import { webOrders } from './en/web-orders'
import { webReturns } from './en/web-returns'
import { cod } from './en/cod'
import { products } from './en/products'
import { catalog } from './en/catalog'
import { labels } from './en/labels'
import { imports } from './en/imports'
import { procurement } from './en/procurement'
import { supplyChain } from './en/supply-chain'
import { inventory } from './en/inventory'
import { purchasing } from './en/purchasing'
import { suppliers } from './en/suppliers'
import { landedCost } from './en/landed-cost'
import { supplierPerformance } from './en/supplier-performance'
import { dashboard } from './en/dashboard'
import { reports } from './en/reports'
import { accounting } from './en/accounting'
import { payments } from './en/payments'
import { loyalty } from './en/loyalty'
import { layaways } from './en/layaways'
import { promotions } from './en/promotions'
import { ai } from './en/ai'
import { sms } from './en/sms'
import { webhooks } from './en/webhooks'
import { organization } from './en/organization'
import { branches } from './en/branches'
import { users } from './en/users'
import { roles } from './en/roles'
import { permissions } from './en/permissions'
import { audit } from './en/audit'
import { system } from './en/system'
import { platform } from './en/platform'
import { tills } from './en/tills'
import { exportTexts } from './en/exports'
import { notifications } from './en/notifications'
import { storeAdmin } from './en/store-admin'
import { storeTheme } from './en/store-theme'
import { festivals } from './en/festivals'
import { liveChats } from './en/live-chat'
import { storeAssistant } from './en/store-assistant'
import { onlineCatalog } from './en/online-catalog'
import { aiHelp } from './en/ai-help'
import { onlinePayments } from './en/online-payments'
import { shipping } from './en/shipping'
import { reviews } from './en/reviews'
import { translations } from './en/translations'
import { marketing } from './en/marketing'
import { content } from './en/content'
import { media } from './en/media'
import { builderTools } from './en/builder-tools'
import { builderInspector } from './en/builder-inspector'
import { builderEditor } from './en/builder-editor'
import { builderPanels } from './en/builder-panels'
import { builderChecks } from './en/builder-checks'
import { builderCatalogue } from './en/builder-catalogue'
import { builderForms } from './en/builder-forms'
import { appDesigns } from './en/app-designs'

/**
 * The English admin dictionary (BN1): one namespace file per area under ./en, keys prefixed with
 * the namespace ("pos.cart.title"). English ships with the app; Bangla (./bn.ts) is a lazy chunk.
 */
export const en = {
  ...common,
  ...shell,
  ...nav,
  ...errors,
  ...auth,
  ...profile,
  ...pos,
  ...pay,
  ...exchange,
  ...till,
  ...registers,
  ...hr,
  ...sales,
  ...returns,
  ...customers,
  ...expenses,
  ...giftCards,
  ...webOrders,
  ...webReturns,
  ...cod,
  ...products,
  ...catalog,
  ...labels,
  ...imports,
  ...procurement,
  ...supplyChain,
  ...inventory,
  ...purchasing,
  ...suppliers,
  ...landedCost,
  ...supplierPerformance,
  ...dashboard,
  ...reports,
  ...accounting,
  ...payments,
  ...loyalty,
  ...layaways,
  ...promotions,
  ...ai,
  ...sms,
  ...webhooks,
  ...organization,
  ...branches,
  ...users,
  ...roles,
  ...permissions,
  ...audit,
  ...system,
  ...platform,
  ...tills,
  ...exportTexts,
  ...notifications,
  ...storeAdmin,
  ...storeTheme,
  ...festivals,
  ...liveChats,
  ...storeAssistant,
  ...onlineCatalog,
  ...aiHelp,
  ...onlinePayments,
  ...shipping,
  ...reviews,
  ...translations,
  ...marketing,
  ...content,
  ...media,
  ...builderTools,
  ...builderInspector,
  ...builderEditor,
  ...builderPanels,
  ...builderChecks,
  ...builderCatalogue,
  ...builderForms,
  ...appDesigns,
}
