import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { ELEMENT_REGISTRY } from '@/storefront/builder/registry'
import { cloneSample } from '@/storefront/builder/test-payload'
import { bootstrapFixture } from '@/storefront/test-fixtures'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'
import { detail, seedFullMode } from './test-helpers'

/**
 * BN3c (FB1): the page builder editor shell in Bangla — toolbar, Add / Layers panels, the
 * shortcut sheet and the publish dialog. The page on the canvas (and its texts in Layers) is
 * the shopper's data and stays as typed.
 */

const toastError = vi.hoisted(() => vi.fn())
vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, error: toastError, success: vi.fn(), info: vi.fn(), message: vi.fn(), warning: vi.fn() }) }
})

function mockEditor(extra: Parameters<typeof mockApi>[0] = {}) {
  mockApi({
    ...extra,
    'GET /auth/me': ok(makeCurrentUser({ permissions: ['storefront.view', 'storefront.manage', 'storefront.publish'] })),
    'GET /storefront/builder/documents/doc-1': ok(detail(cloneSample(), 3)),
    'GET /storefront/builder/elements': ok({ types: ELEMENT_REGISTRY, limits: {}, enums: {} }),
    'GET /storefront/builder/canvas-context': ok({ bootstrap: bootstrapFixture(), store_url: 'https://shop.test', locales: ['en'] }),
    'POST /storefront/builder/resolve': ok({ data: {}, media: {}, errors: {} }),
    'GET /storefront/link-targets': ok({ pages: [], categories: [], brands: [], blog_categories: [], blog_posts: [] }),
  })
}

beforeEach(() => seedFullMode())
afterEach(() => {
  resetAdminLocale()
  toastError.mockReset()
})

describe('page builder editor in Bangla (BN3c)', () => {
  it('shows the toolbar, the Add and Layers panels and the shortcut sheet in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    mockEditor()
    renderRoutes(routes, '/storefront/builder/doc-1')

    const toolbar = await screen.findByRole('banner', { name: 'এডিটরের টুলবার' })
    expect(within(toolbar).getByRole('button', { name: /পাবলিশ করুন/ })).toBeEnabled()
    expect(within(toolbar).getByRole('textbox', { name: 'পেজের শিরোনাম' })).toHaveValue('Home')
    expect(within(toolbar).getByRole('button', { name: 'আনডু' })).toBeDisabled()
    expect(within(toolbar).getByRole('group', { name: 'ক্যানভাসের চওড়া' })).toBeInTheDocument()
    expect(screen.getByTitle('পেজের ক্যানভাস: ক্রেতারা আপনার পেজ যেভাবে দেখবেন')).toBeInTheDocument()
    expect(englishLeftovers(screenText(toolbar))).toEqual([])

    // The Add panel: its own words (element names and hints come from the catalogue).
    const panels = screen.getByRole('navigation', { name: 'এলিমেন্ট যোগ, পেজের লেয়ার ও টেমপ্লেট' })
    expect(within(panels).getByRole('searchbox', { name: 'এলিমেন্ট খুঁজুন' })).toBeInTheDocument()
    expect(within(panels).getByText('এলিমেন্ট টেনে পেজে ছাড়ুন, অথবা ক্লিক করে বেছে নেওয়া অংশের পরে যোগ করুন।')).toBeInTheDocument()

    // Layers: the tree and its search in Bangla; the row names are the page's own texts.
    await user.click(within(panels).getByRole('button', { name: 'লেয়ার' }))
    expect(screen.getByRole('tree', { name: 'পেজের লেয়ার' })).toBeInTheDocument()
    expect(screen.getByRole('searchbox', { name: 'লেয়ারে খুঁজুন' })).toHaveAttribute('placeholder', 'নাম বা ধরন দিয়ে খুঁজুন (Ctrl+F)')

    // The keyboard shortcut sheet (keys keep their keyboard names).
    await user.click(within(toolbar).getByRole('button', { name: 'পেজের আরও কাজ' }))
    await user.click(await screen.findByRole('menuitem', { name: /কিবোর্ড শর্টকাট/ }))
    const sheet = await screen.findByRole('dialog', { name: 'কিবোর্ড শর্টকাট' })
    expect(within(sheet).getByRole('heading', { name: 'এডিটরের যেকোনো জায়গায়' })).toBeInTheDocument()
    expect(within(sheet).getByRole('rowheader', { name: 'এই শর্টকাটগুলো দেখান' })).toBeInTheDocument()
    expect(within(sheet).getAllByText('অথবা').length).toBeGreaterThan(0)
  })

  it('opens the publish dialog in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    mockEditor({ 'POST /storefront/builder/documents/doc-1/check': ok({ issues: [] }) })
    renderRoutes(routes, '/storefront/builder/doc-1')

    const toolbar = await screen.findByRole('banner', { name: 'এডিটরের টুলবার' })
    await user.click(within(toolbar).getByRole('button', { name: /পাবলিশ করুন/ }))
    const dialog = await screen.findByRole('dialog', { name: 'এই পেজ পাবলিশ করবেন?' })
    expect(within(dialog).getByLabelText('নোট (ঐচ্ছিক)')).toHaveAttribute('placeholder', 'কী বদলেছে? যেমন: ঈদ সেলের ব্যানার')
    expect(within(dialog).getByRole('button', { name: 'বাতিল' })).toBeInTheDocument()
  })

  it('shows a refused rename in Bangla (the error code, not the server’s English)', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    mockEditor({ 'PATCH /storefront/builder/documents/doc-1': fail(423, 'DOCUMENT_LOCKED', 'Nadia is editing this page. Ask to edit or take over.') })
    renderRoutes(routes, '/storefront/builder/doc-1')

    const title = await screen.findByRole('textbox', { name: 'পেজের শিরোনাম' })
    await user.clear(title)
    await user.type(title, 'Front page{Enter}')
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('অন্য কেউ এই পেজ এডিট করছেন। এডিটের অনুরোধ করুন বা এডিট নিজের হাতে নিন।'))
  })
})
