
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
}
