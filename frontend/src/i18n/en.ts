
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
}
