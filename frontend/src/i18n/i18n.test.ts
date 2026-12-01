import { afterEach, describe, expect, it } from 'vitest'
import { NAV_ITEMS } from '@/app/navigation'
import { adminRequestHeaders } from '@/app/request-headers'
import { ACCOUNTING_TABS, AUDIT_TABS, INVENTORY_TABS, PAYMENTS_TABS, PURCHASING_TABS, REGISTER_TABS } from '@/features/inventory/sections'
import { MARKETING_TABS } from '@/features/marketing/marketing'
import { STOREFRONT_AI_TAB, STOREFRONT_ASSISTANT_TAB, STOREFRONT_TABS } from '@/features/storefront/sections'
import { ApiError } from '@/lib/api/client'
import type { Message } from '@/lib/i18n/types'
import { errorMessage } from './api-errors'
import { bn } from './bn'
import { en } from './en'
import { methodLabel } from './labels'
import { resetAdminLocale, setAdminLocale, useI18nStore } from './runtime'
import { currentI18n, translate } from './use-i18n'

const BENGALI = /[ঀ-৿]/
const placeholders = (message: Message) => {
  const texts = typeof message === 'string' ? [message] : [message.one, message.other]
  return [...new Set(texts.flatMap((text) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1])))].sort()
}

afterEach(() => resetAdminLocale())

describe('admin dictionaries (BN1)', () => {
  it('Bangla has exactly the English keys, the same shapes and the same placeholders', () => {
    expect(Object.keys(bn).sort()).toEqual(Object.keys(en).sort())
    for (const key of Object.keys(en) as (keyof typeof en)[]) {
      const english: Message = en[key]
      const bangla: Message = bn[key]
      expect(typeof bangla, key).toBe(typeof english)
      expect(placeholders(bangla), key).toEqual(placeholders(english))
      const texts = typeof bangla === 'string' ? [bangla] : [bangla.one, bangla.other]
      for (const text of texts) expect(text.trim(), key).not.toBe('')
    }
  })

  it('keeps Latin digits in Bangla texts (Bengali digits are not used)', () => {
    const withBengaliDigits = Object.entries(bn).filter(([, m]) => /[০-৯]/.test(JSON.stringify(m)))
    expect(withBengaliDigits).toEqual([])
  })

  it('names every sidebar entry and section tab in Bangla', async () => {
    await setAdminLocale('bn')
    const tabs = [...INVENTORY_TABS, ...PURCHASING_TABS, ...REGISTER_TABS, ...PAYMENTS_TABS, ...ACCOUNTING_TABS, ...AUDIT_TABS, ...MARKETING_TABS, ...STOREFRONT_TABS, STOREFRONT_AI_TAB, STOREFRONT_ASSISTANT_TAB]
    // "SMS" is the word Bangladeshi shops use too.
    const english = [...NAV_ITEMS, ...tabs].map((item) => translate(item.label)).filter((label) => !BENGALI.test(label) && label !== 'SMS')
    expect(english).toEqual([])
  })
})

describe('admin runtime', () => {
  it('switches in place: the Bangla chunk loads, <html lang> and X-Locale follow, the choice is remembered', async () => {
    expect(adminRequestHeaders()['X-Locale']).toBe('en')
    await setAdminLocale('bn')
    expect(useI18nStore.getState().locale).toBe('bn')
    expect(document.documentElement.lang).toBe('bn')
    expect(adminRequestHeaders()['X-Locale']).toBe('bn')
    expect(localStorage.getItem('pos-locale')).toBe('bn')
    expect(translate('pos.payButtonShort')).toBe('টাকা নিন')
  })

  it('formats money, plurals and payment methods per language (Latin digits, ৳ first in Bangla)', async () => {
    const english = currentI18n()
    expect(english.money('1234.5', 'BDT')).toBe('BDT 1,234.50')
    expect(english.t('pos.held.lines', { count: 1 })).toBe('1 line')
    expect(english.t('pos.held.lines', { count: 3 })).toBe('3 lines')

    await setAdminLocale('bn')
    const bangla = currentI18n()
    expect(bangla.money('1234567.5', 'BDT')).toBe('৳12,34,567.50')
    expect(bangla.money('-20', 'BDT')).toBe('-৳20.00')
    expect(bangla.money(null)).toBe('—')
    expect(bangla.t('pos.held.lines', { count: 1 })).toBe('1টি পণ্য')
    expect(bangla.t('pos.held.lines', { count: 3 })).toBe('3টি পণ্য')
    expect(methodLabel(bangla.t, 'mobile_banking')).toBe('মোবাইল ব্যাংকিং')
    expect(methodLabel(bangla.t, 'bkash_wallet')).toBe('bkash wallet')
  })
})

describe('API errors', () => {
  const stock = new ApiError(422, 'INSUFFICIENT_STOCK', 'Not enough stock of Mango Juice (JUICE-1L) in Shop floor.', { sku: 'JUICE-1L', available: '2.000', requested: '5.000' })

  it('shows the server message in English', () => {
    expect(errorMessage(stock)).toBe('Not enough stock of Mango Juice (JUICE-1L) in Shop floor.')
  })

  it('maps known codes to Bangla with their details, and falls back to the server message', async () => {
    await setAdminLocale('bn')
    expect(errorMessage(stock)).toBe('JUICE-1L পণ্যের স্টক কম: আছে 2.000, লাগবে 5.000।')
    expect(errorMessage(new ApiError(422, 'PIN_INVALID', 'Wrong PIN.', { attempts_left: 2 }))).toBe('PIN ভুল। আর 2 বার চেষ্টা করা যাবে।')
    // A detail the message needs is missing: the server's own words rather than a "{placeholder}".
    expect(errorMessage(new ApiError(422, 'INSUFFICIENT_STOCK', 'Out of stock.'))).toBe('Out of stock.')
    expect(errorMessage(new ApiError(422, 'SOMETHING_NEW', 'A brand-new rule.'))).toBe('A brand-new rule.')
    expect(errorMessage(new ApiError(0, 'NETWORK_ERROR', 'Cannot reach the server.'))).toBe('সার্ভারে যোগাযোগ করা যাচ্ছে না। ইন্টারনেট সংযোগ দেখুন।')
    expect(errorMessage('not an error')).toBe('কিছু একটা সমস্যা হয়েছে।')
  })
})
