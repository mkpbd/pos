import type { Translations } from '@/lib/i18n/types'
import type { en } from './en'
import { common } from './bn/common'
import { shell } from './bn/shell'
import { nav } from './bn/nav'
import { errors } from './bn/errors'
import { auth } from './bn/auth'
import { profile } from './bn/profile'
import { pos } from './bn/pos'
import { pay } from './bn/pay'
import { exchange } from './bn/exchange'
import { till } from './bn/till'
import { registers } from './bn/registers'
import { hr } from './bn/hr'
import { sales } from './bn/sales'
import { returns } from './bn/returns'
import { customers } from './bn/customers'
import { expenses } from './bn/expenses'
import { giftCards } from './bn/gift-cards'
import { webOrders } from './bn/web-orders'
import { webReturns } from './bn/web-returns'
import { cod } from './bn/cod'
import { products } from './bn/products'
import { catalog } from './bn/catalog'
import { labels } from './bn/labels'
import { imports } from './bn/imports'
import { procurement } from './bn/procurement'
import { supplyChain } from './bn/supply-chain'
import { inventory } from './bn/inventory'
import { purchasing } from './bn/purchasing'
import { suppliers } from './bn/suppliers'
import { landedCost } from './bn/landed-cost'
import { supplierPerformance } from './bn/supplier-performance'
import { dashboard } from './bn/dashboard'
import { reports } from './bn/reports'
import { accounting } from './bn/accounting'
import { payments } from './bn/payments'
import { loyalty } from './bn/loyalty'
import { layaways } from './bn/layaways'
import { promotions } from './bn/promotions'
import { ai } from './bn/ai'
import { sms } from './bn/sms'
import { webhooks } from './bn/webhooks'
import { organization } from './bn/organization'
import { branches } from './bn/branches'
import { users } from './bn/users'
import { roles } from './bn/roles'
import { permissions } from './bn/permissions'
import { audit } from './bn/audit'
import { system } from './bn/system'
import { platform } from './bn/platform'
import { tills } from './bn/tills'
import { exportTexts } from './bn/exports'
import { notifications } from './bn/notifications'
import { storeAdmin } from './bn/store-admin'
import { storeTheme } from './bn/store-theme'
import { festivals } from './bn/festivals'
import { liveChats } from './bn/live-chat'
import { storeAssistant } from './bn/store-assistant'
import { onlineCatalog } from './bn/online-catalog'
import { aiHelp } from './bn/ai-help'
import { onlinePayments } from './bn/online-payments'
import { shipping } from './bn/shipping'
import { reviews } from './bn/reviews'
import { translations } from './bn/translations'
import { marketing } from './bn/marketing'
import { content } from './bn/content'
import { media } from './bn/media'
import { builderTools } from './bn/builder-tools'
import { builderInspector } from './bn/builder-inspector'
import { builderEditor } from './bn/builder-editor'
import { builderPanels } from './bn/builder-panels'
import { builderChecks } from './bn/builder-checks'
import { builderCatalogue } from './bn/builder-catalogue'
import { builderForms } from './bn/builder-forms'
import { appDesigns } from './bn/app-designs'

/** The Bangla admin dictionary: every English key (type-checked per namespace and here). */
export const bn: Translations<typeof en> = {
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
