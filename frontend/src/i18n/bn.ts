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
}
