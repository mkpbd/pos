import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import type { PaymentGateway } from '@/features/online-payments/api'
import type { MenuItemNode } from '@/features/storefront/api'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'

vi.mock('sonner', async (importOriginal) => {
  const original = await importOriginal<typeof import('sonner')>()
  return { ...original, toast: Object.assign(vi.fn(), { ...original.toast, error: vi.fn(), success: vi.fn(), message: vi.fn() }) }
})

/** UX-OS-01..04: the Online store (admin) UI/UX review fixes (docs/audit/modules/online-store-ui-ux-improvement.md). */

const manager = () => makeCurrentUser({ permissions: ['storefront.view', 'storefront.manage', 'media.manage', 'online_catalog.view', 'online_catalog.manage', 'payment_gateways.manage'] })
const overlay = () => document.querySelector('[data-slot="dialog-overlay"]') as Element
const NOTE = 'Fields marked * are required.'

describe('Menus ask before unsaved items are dropped (UX-OS-01)', () => {
  const item = (label: string): MenuItemNode => ({
    id: `i-${label}`, type: 'custom', label, url: `/${label.toLowerCase()}`, target_id: null, open_in_new_tab: false, is_visible: true, is_mega: false, mega_columns: null, image_media_id: null, children: [],
  })
  const main = { id: 'm-1', name: 'Main', location: 'main' as const, location_label: 'Main navigation', is_active: true, updated_at: null }
  const mobile = { id: 'm-2', name: 'Phone menu', location: 'mobile' as const, location_label: 'Mobile', is_active: true, updated_at: null }

  it('switches at once without changes, and asks before another menu or a link drops them', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(manager()),
      'GET /storefront/menus': ok([main, mobile]),
      'GET /storefront/menus/m-1': ok({ ...main, items: [item('Shoes')] }),
      'GET /storefront/menus/m-2': ok({ ...mobile, items: [item('Sale')] }),
      'GET /storefront/link-targets': ok({ pages: [] }),
    })
    const { router } = renderRoutes(routes, '/storefront/menus?menu=m-1')

    // Nothing changed: another menu opens at once.
    await screen.findByRole('textbox', { name: 'Item 1 label' })
    await user.click(screen.getByRole('button', { name: /Phone menu/ }))
    await waitFor(() => expect(router.state.location.search).toBe('?menu=m-2'))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    await waitFor(() => expect((screen.getByRole('textbox', { name: 'Item 1 label' }) as HTMLInputElement).value).toBe('Sale'))

    // A changed item: another menu asks first; Cancel keeps the change.
    await user.type(screen.getByRole('textbox', { name: 'Item 1 label' }), ' now')
    await user.click(screen.getByRole('button', { name: /Main/ }))
    let confirm = await screen.findByRole('alertdialog', { name: 'Discard unsaved changes to Phone menu?' })
    await user.click(within(confirm).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(router.state.location.search).toBe('?menu=m-2')
    expect(screen.getByRole('textbox', { name: 'Item 1 label' })).toHaveValue('Sale now')

    act(() => { void router.navigate('/storefront') })
    const leave = await screen.findByRole('alertdialog', { name: 'Leave without saving?' })
    await user.click(within(leave).getByRole('button', { name: 'Cancel' }))
    expect(router.state.location.pathname).toBe('/storefront/menus')

    await user.click(screen.getByRole('button', { name: /Main/ }))
    confirm = await screen.findByRole('alertdialog', { name: 'Discard unsaved changes to Phone menu?' })
    await user.click(within(confirm).getByRole('button', { name: 'Discard changes' }))
    await waitFor(() => expect(router.state.location.search).toBe('?menu=m-1'))
    await waitFor(() => expect(screen.getByRole('textbox', { name: 'Item 1 label' })).toHaveValue('Shoes'))
  })
})

describe('Content windows keep their work on a stray click (UX-OS-02) and mark what is required (UX-OS-03)', () => {
  it('size guide: marks Name and Title and stays open on an outside click', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    mockApi({
      'GET /auth/me': ok(manager()),
      'GET /online-catalog/size-guides': ok([]),
      'GET /online-catalog/categories': ok([]),
    })
    renderRoutes(routes, '/storefront/size-guides')

    await user.click(await screen.findByRole('button', { name: 'New size guide' }))
    const dialog = await screen.findByRole('dialog')
    await user.click(within(dialog).getByRole('button', { name: /Blank table/ }))
    expect(within(dialog).getByText(NOTE)).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Name (for you)')).toHaveAttribute('aria-required', 'true')
    expect(within(dialog).getByLabelText('Title')).toHaveAttribute('aria-required', 'true')
    await user.type(within(dialog).getByLabelText('Name (for you)'), 'Kids shoes')
    await user.click(overlay())
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Name (for you)')).toHaveValue('Kids shoes')
  })

  it('banner: marks Name and the image and stays open on an outside click', async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 })
    mockApi({
      'GET /auth/me': ok(manager()),
      'GET /storefront/banners': ok([]),
    })
    renderRoutes(routes, '/storefront/banners')

    await user.click((await screen.findAllByRole('button', { name: 'Add banner' }))[0]!)
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(NOTE)).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Name')).toHaveAttribute('aria-required', 'true')
    expect(within(dialog).getByText('Image').parentElement).toHaveTextContent('Image*')
    await user.type(within(dialog).getByLabelText('Name'), 'Eid sale')
    await user.click(overlay())
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Name')).toHaveValue('Eid sale')
  })
})

describe('Pages of several forms guard what is unsaved (UX-OS-04)', () => {
  const gateways = (): PaymentGateway[] => [
    { code: 'bank_transfer', display_name: 'Bank transfer', is_enabled: false, instructions: null, settings: { hold_hours: 48 }, sort_order: 1 },
    { code: 'cod', display_name: 'Cash on delivery', is_enabled: true, instructions: null, settings: { max_order_total: null }, sort_order: 0 },
  ]

  it('payment methods: asks before leaving with typed gateway details, not before', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(manager()),
      'GET /payment-gateways': ok(gateways()),
      'GET /storefront/settings': ok({ is_enabled: true, site_name: 'Berry Kids', meta_description: null, fulfilment_store_id: null, updated_at: null }),
      'GET /storefront/domains': ok([]),
      'GET /branches': ok([], { pagination: { current_page: 1, per_page: 100, total: 0, last_page: 1 } }),
    })
    const { router } = renderRoutes(routes, '/storefront/payments')

    const bank = await screen.findByRole('form', { name: 'Bank transfer settings' })
    await user.click(within(bank).getByRole('switch', { name: 'Offer bank transfer at checkout' }))
    await user.type(within(bank).getByLabelText('Instructions'), 'Demo Bank, account 0000000000')
    act(() => { void router.navigate('/storefront') })
    const leave = await screen.findByRole('alertdialog', { name: 'Leave without saving?' })
    await user.click(within(leave).getByRole('button', { name: 'Cancel' }))
    expect(router.state.location.pathname).toBe('/storefront/payments')
    expect(within(bank).getByLabelText('Instructions')).toHaveValue('Demo Bank, account 0000000000')

    // Back as it was: nothing to lose, so no question.
    await user.clear(within(bank).getByLabelText('Instructions'))
    await user.click(within(bank).getByRole('switch', { name: 'Offer bank transfer at checkout' }))
    act(() => { void router.navigate('/storefront') })
    await waitFor(() => expect(router.state.location.pathname).toBe('/storefront'))
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
  })

  it('store settings: asks before leaving with a typed store name', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(manager()),
      'GET /storefront/settings': ok({ is_enabled: true, site_name: 'Berry Kids', meta_description: null, fulfilment_store_id: null, updated_at: null }),
      'GET /storefront/domains': ok([]),
      'GET /branches': ok([], { pagination: { current_page: 1, per_page: 100, total: 0, last_page: 1 } }),
      'GET /payment-gateways': ok(gateways()),
    })
    const { router } = renderRoutes(routes, '/storefront')

    const name = await screen.findByLabelText('Store name')
    await user.type(name, ' BD')
    act(() => { void router.navigate('/storefront/payments') })
    const leave = await screen.findByRole('alertdialog', { name: 'Leave without saving?' })
    await user.click(within(leave).getByRole('button', { name: 'Leave anyway' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/storefront/payments'))
  })
})
