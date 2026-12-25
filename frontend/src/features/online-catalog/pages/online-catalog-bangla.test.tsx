import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import type { WebCategoryRow } from '@/features/online-catalog/api'
import { listingResponse } from '@/features/online-catalog/test-data'
import { bn } from '@/i18n/bn'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/** BN3b: a product's online listing, categories on the web and AI help in Bangla; listing and AI-written texts are data. */

const MANAGER = ['storefront.view', 'storefront.manage', 'online_catalog.view', 'online_catalog.manage', 'media.manage', 'products.view', 'products.manage']
const storeManager = () => makeCurrentUser({ permissions: MANAGER, ai_enabled: true })
const page = (total: number) => ({ pagination: { current_page: 1, per_page: 20, total, last_page: 1 } })

afterEach(() => resetAdminLocale())

describe('Online catalog in Bangla (BN3b)', () => {
  it('edits a product listing in Bangla and puts a refused compare-at price on its row in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(storeManager()),
      'GET /online-catalog/products/p-1': ok(listingResponse()),
      'PUT /online-catalog/products/p-1': fail(422, 'COMPARE_AT_NOT_ABOVE_PRICE', 'The compare-at price of MJ-2L must be higher than its selling price (150.00).', { variant_id: 'v-2', selling_price: '150.00' }),
    })
    renderRoutes(routes, '/products/p-1/online-store')

    const form = await screen.findByRole('form', { name: 'অনলাইন লিস্টিং' })
    const card = form.closest('#online-store') as HTMLElement
    expect(within(card).getByText('চালু আছে')).toBeInTheDocument()
    expect(within(card).getByRole('link', { name: 'দোকানে দেখুন' })).toHaveAttribute('href', '/product/mango-juice')
    expect(within(form).getByRole('switch', { name: 'বিশেষ পণ্য' })).not.toBeChecked()
    expect(within(form).getByRole('columnheader', { name: 'নিয়মিত দাম' })).toBeInTheDocument()
    expect(within(form).getByRole('button', { name: 'AI দিয়ে লিখুন: বিবরণ' })).toBeInTheDocument()
    expect(within(form).getByText(/দামের পাশে ও পণ্যের কার্ডে দেখানো হয়। 6\/500/)).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])

    await user.click(within(form).getByRole('button', { name: 'AI দিয়ে লিখুন: বিবরণ' }))
    const writer = await screen.findByTestId('listing-ai-writer')
    expect(within(writer).getByRole('radio', { name: /ইংরেজি/ })).toBeChecked()
    expect(within(writer).getByText('আন্তরিক ও আপন, যেন সাহায্যকারী দোকানদার।')).toBeInTheDocument()
    expect(englishLeftovers(screenText(writer))).toEqual([])
    await user.click(within(writer).getByRole('button', { name: 'বাতিল' }))

    await user.click(within(form).getByRole('switch', { name: 'বিশেষ পণ্য' }))
    await user.click(within(form).getByRole('button', { name: 'অনলাইন লিস্টিং সেভ করুন' }))
    expect(await within(form).findByText(bn['errors.COMPARE_AT_NOT_ABOVE_PRICE'].replace('{selling_price}', '150.00'))).toBeInTheDocument()
  })

  it('lists categories on the web in Bangla', async () => {
    await setAdminLocale('bn')
    const rows: WebCategoryRow[] = [
      { id: 'c-1', name: 'Drinks', parent_id: null, depth: 0, is_active: true, listing: { slug: 'drinks', is_visible: true } },
      { id: 'c-2', name: 'Juices', parent_id: 'c-1', depth: 1, is_active: true, listing: null },
      { id: 'c-3', name: 'Snacks', parent_id: null, depth: 0, is_active: true, listing: { slug: 'snacks', is_visible: false } },
    ]
    mockApi({ 'GET /auth/me': ok(storeManager()), 'GET /online-catalog/categories': ok(rows) })
    renderRoutes(routes, '/storefront/categories')

    const row = (await screen.findByText('Drinks')).closest('tr') as HTMLElement
    expect(row).toHaveTextContent('দেখা যাচ্ছে')
    expect(within(row).getByRole('link', { name: /\/category\/drinks/ })).toBeInTheDocument()
    expect((screen.getByText(/Juices/).closest('tr') as HTMLElement)).toHaveTextContent('তালিকায় নেই')
    expect((screen.getByText('Snacks').closest('tr') as HTMLElement)).toHaveTextContent('লুকানো')
    expect(screen.getByRole('button', { name: 'Drinks-এর ওয়েব লিস্টিং সম্পাদনা' })).toBeInTheDocument()
    // The shop's web addresses ("/category/drinks") are paths, not words.
    expect(englishLeftovers(screenText(screen.getByRole('main')).replace(/\/category\/[\w-]+/g, ''))).toEqual([])
  })

  it('shows AI help in Bangla and an AI error in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    const draft = {
      id: 'd-1', batch_id: 'b-1', subject: 'product', subject_id: 'p-1', subject_name: 'Cotton Panjabi', language: 'bn', status: 'pending', error: null, stale: false,
      fields: { seo_title: { proposed: 'সুতির পাঞ্জাবি', current: null, changed: false } },
      missing_info: [], reviewed_by: null, reviewed_at: null, created_at: '2026-11-20T10:00:00Z',
    }
    mockApi({
      'GET /auth/me': ok(storeManager()),
      'GET /online-catalog/ai/batches': ok([], page(0)),
      'GET /online-catalog/ai/drafts': ok([draft], page(1)),
      'POST /online-catalog/ai/category-suggestions': fail(422, 'NO_CATEGORIES', 'Create some categories first: there is nothing to suggest from.'),
    })
    renderRoutes(routes, '/storefront/ai')

    expect(await screen.findByRole('tab', { name: 'খসড়া' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('form', { name: 'খসড়া লেখান' })).toBeInTheDocument()
    const row = await screen.findByTestId('draft-d-1')
    expect(row).toHaveTextContent('দেখার অপেক্ষায়')
    expect(within(row).getByRole('button', { name: 'Cotton Panjabi (বাংলা) দেখে নিন' })).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])

    await user.click(within(row).getByRole('button', { name: 'Cotton Panjabi (বাংলা) দেখে নিন' }))
    const sheet = await screen.findByRole('dialog', { name: 'Cotton Panjabi' })
    expect(within(sheet).getByText('সার্চ ইঞ্জিনের শিরোনাম')).toBeInTheDocument()
    expect(within(sheet).getByRole('button', { name: 'অনুমোদন দিন' })).toBeInTheDocument()
    expect(englishLeftovers(screenText(sheet))).toEqual([])
    await user.keyboard('{Escape}')

    await user.click(screen.getByRole('tab', { name: 'ক্যাটাগরি' }))
    await user.click(await screen.findByRole('button', { name: 'ক্যাটাগরির পরামর্শ নিন' }))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(bn['aiHelp.error.noCategories.title'])
    expect(alert).toHaveTextContent(bn['aiHelp.error.noCategories.text'])
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])
  })
})
