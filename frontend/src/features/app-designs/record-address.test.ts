import { beforeEach, describe, expect, it, vi } from 'vitest'
import { matchRoutes } from 'react-router'
import { listAddress, needsRecord, pageAddress, rememberRecord } from './record-address'
import { APP_PAGES, appPage } from './registry'

const SALE = appPage('sales.sale')!
const SALES = appPage('sales')!
const FORMS = appPage('content.forms.submission')!

beforeEach(() => window.localStorage.clear())

describe('the record a page is designed with (U2)', () => {
  it('is remembered for each organization and page, on this computer', () => {
    expect(pageAddress(SALE, 'org-1')).toBeNull()
    rememberRecord(SALE, 'org-1', '/sales/s-1')
    rememberRecord(appPage('sales.sale.return')!, 'org-1', '/sales/s-2/return')
    expect(pageAddress(SALE, 'org-1')).toBe('/sales/s-1')
    expect(pageAddress(SALE, 'org-2')).toBeNull()
    rememberRecord(SALE, 'org-1', '/sales/s-3')
    expect(pageAddress(SALE, 'org-1')).toBe('/sales/s-3')
    expect(pageAddress(appPage('sales.sale.return')!, 'org-1')).toBe('/sales/s-2/return')
  })

  it('is not asked for by a page without one, or with an optional one', () => {
    expect([needsRecord(SALES), pageAddress(SALES, 'org-1')]).toEqual([false, '/sales'])
    expect([needsRecord(FORMS), pageAddress(FORMS, 'org-1')]).toEqual([false, '/content/forms'])
    rememberRecord(SALES, 'org-1', '/sales')
    expect(window.localStorage).toHaveLength(0)
  })

  it.each(['not json', '7', 'null', '{"org-1":{"sales.sale":5}}', '{"org-1":{"sales.sale":"https://evil.test/"}}'])('is asked for again when the memory holds %s', (stored) => {
    window.localStorage.setItem('pos.page-designs.records', stored)
    expect(pageAddress(SALE, 'org-1')).toBeNull()
  })

  it('may fail to be remembered', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
      throw new Error('full')
    })
    expect(() => rememberRecord(SALE, 'org-1', '/sales/s-1')).not.toThrow()
  })

  it('is found on a page that can be opened', () => {
    const plain = APP_PAGES.filter((page) => !needsRecord(page)).map(({ route }) => ({ path: route }))
    const lost = APP_PAGES.filter((page) => needsRecord(page) && !matchRoutes(plain, listAddress(page)))
    expect(lost.map((page) => page.route)).toEqual([])
  })
})
