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
}
