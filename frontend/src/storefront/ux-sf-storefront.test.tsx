import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { mockApi, ok, renderRoutes } from '@/test/utils'
import { storefrontRoutes } from './routes'
import { addressFixture, bootstrapFixture, cartFixture, cartLine, customerFixture } from './test-fixtures'
import type { Cart, Customer, MyReview } from './types'

/** UX-SF-01..03: the Public storefront UI/UX review fixes (docs/audit/modules/storefront-ui-ux-improvement.md). */

type Routes = Parameters<typeof mockApi>[0]

function serve(routes: Routes = {}, me: Customer | null = customerFixture(), cart: () => Cart = () => cartFixture()) {
  return mockApi({
    'GET /store/bootstrap': ok(bootstrapFixture()),
    'GET /store/homepage': ok({ sections: [], preview: false }),
    'GET /store/account/me': ok(me),
    'GET /store/cart': () => ok(cart()),
    'GET /store/wishlist': ok({ items: [] }),
    ...routes,
  })
}

const overlay = () => document.querySelector('[data-slot="dialog-overlay"]') as Element

const review: MyReview = {
  id: 'r-1', product: { id: 'p-tee', name: 'Kids Tee', slug: 'kids-tee', image_url: null }, rating: 4, title: 'Soft and comfy',
  body: 'My son loves wearing it every day.', status: 'pending', rejection_reason: null, created_at: '2026-10-25T10:00:00+06:00',
}

describe('Address and review windows keep their work on a stray tap (UX-SF-01)', () => {
  it('keeps a half-typed address open on a click outside', async () => {
    serve({
      'GET /store/account/addresses': ok([addressFixture('a-1')]),
      'GET /store/geo/divisions': ok([{ id: 3, name: 'Dhaka', name_bn: 'ঢাকা' }]),
      'GET /store/geo/districts': ok([]),
    })
    renderRoutes(storefrontRoutes, '/account/addresses')
    const user = userEvent.setup({ pointerEventsCheck: 0 })

    await user.click(await screen.findByRole('button', { name: 'Add address' }))
    const dialog = await screen.findByRole('dialog', { name: 'Add an address' })
    await user.type(within(dialog).getByLabelText('Recipient name'), 'Rina Akter')
    await user.click(overlay())
    expect(screen.getByRole('dialog', { name: 'Add an address' })).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Recipient name')).toHaveValue('Rina Akter')

    // The X still closes it.
    await user.click(within(dialog).getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('keeps an edited review open on a click outside', async () => {
    serve({ 'GET /store/account/reviews': ok([review]) })
    renderRoutes(storefrontRoutes, '/account/reviews')
    const user = userEvent.setup({ pointerEventsCheck: 0 })

    await user.click(await screen.findByRole('button', { name: 'Edit or delete your review of Kids Tee' }))
    const dialog = await screen.findByRole('dialog', { name: 'Edit your review' })
    await user.type(within(dialog).getByLabelText('Your review'), ' Washes well.')
    await user.click(overlay())
    expect(screen.getByRole('dialog', { name: 'Edit your review' })).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Your review')).toHaveValue('My son loves wearing it every day. Washes well.')
  })
})

describe('Passwords can be shown while typing (UX-SF-02)', () => {
  it('toggles the sign-in password between hidden and shown', async () => {
    serve({}, null)
    renderRoutes(storefrontRoutes, '/account/login')
    const user = userEvent.setup()

    const password = await screen.findByLabelText('Password')
    const toggle = screen.getByRole('button', { name: 'Show password' })
    expect(password).toHaveAttribute('type', 'password')
    expect(toggle).toHaveAttribute('aria-pressed', 'false')

    await user.type(password, 'secret-123')
    await user.click(toggle)
    expect(password).toHaveAttribute('type', 'text')
    expect(password).toHaveValue('secret-123')
    expect(toggle).toHaveAttribute('aria-pressed', 'true')

    await user.click(toggle)
    expect(password).toHaveAttribute('type', 'password')
  })

  it('gives each password field of the registration form its own toggle', async () => {
    serve({}, null)
    renderRoutes(storefrontRoutes, '/account/register')
    const user = userEvent.setup()

    const toggles = await screen.findAllByRole('button', { name: 'Show password' })
    expect(toggles).toHaveLength(2)
    await user.click(toggles[1] as HTMLElement)
    expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'password')
    expect(screen.getByLabelText('Confirm password')).toHaveAttribute('type', 'text')
    // The e-mail and name fields get no toggle.
    expect(screen.getByLabelText('E-mail')).toHaveAttribute('type', 'email')
  })
})

describe('Removing a cart line is confirmed (UX-SF-03)', () => {
  const cap = cartLine('l-2', { product: { slug: 'kids-cap', name: 'Kids Cap', url: '/product/kids-cap', image: null }, variant_name: null, option_values: {}, quantity: '1', line_total: '450.00' })

  it('says which line was removed and keeps the focus on the cart page heading', async () => {
    let cart = cartFixture([cartLine('l-1'), cap], { item_count: '3', subtotal: '1350.00', total: '1350.00' })
    serve({
      'DELETE /store/cart/items/l-2': () => {
        cart = { ...cart, items: cart.items.filter((l) => l.id !== 'l-2'), item_count: '2', subtotal: '900.00', total: '900.00' }
        return ok(cart)
      },
    }, null, () => cart)
    renderRoutes(storefrontRoutes, '/cart')
    const user = userEvent.setup()

    const page = await screen.findByTestId('cart-page')
    await user.click(await within(page).findByRole('button', { name: 'Remove Kids Cap from the cart' }))
    expect(await within(screen.getByTestId('notices')).findByText('Kids Cap was removed from your cart.')).toBeInTheDocument()
    expect(within(page).getAllByTestId('cart-line')).toHaveLength(1)
    expect(within(page).getByRole('heading', { level: 1, name: 'Your cart' })).toHaveFocus()
  })

  it('in the drawer, keeps the focus on the drawer title', async () => {
    let cart = cartFixture([cartLine('l-1'), cap], { item_count: '3', subtotal: '1350.00', total: '1350.00' })
    serve({
      'DELETE /store/cart/items/l-2': () => {
        cart = { ...cart, items: cart.items.filter((l) => l.id !== 'l-2'), item_count: '2', subtotal: '900.00', total: '900.00' }
        return ok(cart)
      },
    }, null, () => cart)
    renderRoutes(storefrontRoutes)
    const user = userEvent.setup()

    await user.click(await screen.findByRole('button', { name: 'Cart, 3 items' }))
    const drawer = await screen.findByRole('dialog', { name: 'Your cart (3)' })
    await user.click(within(drawer).getByRole('button', { name: 'Remove Kids Cap from the cart' }))
    expect(await within(screen.getByTestId('notices')).findByText('Kids Cap was removed from your cart.')).toBeInTheDocument()
    await waitFor(() => expect(within(drawer).getByRole('heading', { name: 'Your cart (2)' })).toHaveFocus())
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })
})
