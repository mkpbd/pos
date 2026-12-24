import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { CheckoutBodyForm } from '@/features/store-builder/inspector/b14-forms'
import { makeCurrentUser } from '@/test/fixtures'
import { createTestQueryClient, fail, mockApi, ok, renderRoutes, renderWithQuery } from '@/test/utils'
import { QueryClientProvider } from '@tanstack/react-query'
import type { CheckoutBodyElement } from '@/storefront/builder/types'

/*
 * CF2: the checkout fields panel — which standard fields are asked, their names and the store's
 * own fields — in Settings → Checkout and in the page builder's checkout section.
 */

const base = { is_enabled: true, site_name: 'Berry Kids', meta_description: null, fulfilment_store_id: null, updated_at: null, checkout_email: 'optional', checkout_postcode: 'hidden', checkout_notes: 'optional' }
const common = (permissions: string[]) => ({
  'GET /auth/me': ok(makeCurrentUser({ permissions })),
  'GET /storefront/domains': ok([]),
  'GET /branches': ok([], { pagination: { current_page: 1, per_page: 100, total: 0, last_page: 1 } }),
})

describe('checkout fields panel (CF2)', () => {
  it('saves the store’s names, leaving empty ones out, and says which fields are hidden', async () => {
    const user = userEvent.setup()
    const patches: Record<string, unknown>[] = []
    let current: Record<string, unknown> = { ...base, checkout_field_labels: { name: { en: 'Your name' } } }
    mockApi({
      ...common(['storefront.view', 'storefront.manage']),
      'GET /storefront/settings': () => ok(current),
      'PATCH /storefront/settings': (init) => {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>
        patches.push(body)
        current = { ...current, ...body }
        return ok(current)
      },
    })
    renderRoutes(routes, '/storefront')

    const names = await screen.findByTestId('checkout-field-names')
    const save = within(names).getByRole('button', { name: 'Save names' })
    expect(save).toBeDisabled()
    expect(within(names).getByRole('textbox', { name: 'Full name: name in English' })).toHaveValue('Your name')
    // The postcode is switched off in the setting above.
    expect(within(within(names).getByRole('listitem', { name: 'Postcode' })).getByText('Hidden at checkout')).toBeInTheDocument()
    expect(within(within(names).getByRole('listitem', { name: 'District' })).getByText('Shown at checkout')).toBeInTheDocument()

    await user.clear(within(names).getByRole('textbox', { name: 'Full name: name in English' }))
    await user.type(within(names).getByRole('textbox', { name: 'Street address: name in English' }), '  House and road ')
    await user.type(within(names).getByRole('textbox', { name: 'Street address: name in Bangla' }), 'বাড়ি ও রাস্তা')
    await user.click(save)

    await waitFor(() => expect(patches).toHaveLength(1))
    expect(patches[0]).toEqual({ checkout_field_labels: { address_line: { en: 'House and road', bn: 'বাড়ি ও রাস্তা' } } })
    await waitFor(() => expect(within(screen.getByTestId('checkout-field-names')).getByRole('button', { name: 'Save names' })).toBeDisabled())
  })

  it('switches the delivery note off at once', async () => {
    const user = userEvent.setup()
    const patches: Record<string, unknown>[] = []
    let current: Record<string, unknown> = { ...base }
    mockApi({
      ...common(['storefront.view', 'storefront.manage']),
      'GET /storefront/settings': () => ok(current),
      'PATCH /storefront/settings': (init) => {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>
        patches.push(body)
        current = { ...current, ...body }
        return ok(current)
      },
    })
    renderRoutes(routes, '/storefront')

    await user.click(await screen.findByRole('combobox', { name: 'Delivery note at checkout' }))
    await user.click(await screen.findByRole('option', { name: 'Hidden' }))
    await waitFor(() => expect(patches).toEqual([{ checkout_notes: 'hidden' }]))
    expect(await screen.findByText('No note field at checkout.')).toBeInTheDocument()
  })

  it('shows the server’s error for a name on that field', async () => {
    const user = userEvent.setup()
    mockApi({
      ...common(['storefront.view', 'storefront.manage']),
      'GET /storefront/settings': ok(base),
      'PATCH /storefront/settings': fail(422, 'VALIDATION_FAILED', 'Invalid', { 'checkout_field_labels.district.en': ['Use at most 60 characters.'] }),
    })
    renderRoutes(routes, '/storefront')
    const names = await screen.findByTestId('checkout-field-names')
    await user.type(within(names).getByRole('textbox', { name: 'District: name in English' }), 'Zila')
    await user.click(within(names).getByRole('button', { name: 'Save names' }))
    expect(await within(within(names).getByRole('listitem', { name: 'District' })).findByRole('alert')).toHaveTextContent('Use at most 60 characters.')
  })

  it('is read-only without the right to manage the store', async () => {
    mockApi({ ...common(['storefront.view']), 'GET /storefront/settings': ok(base) })
    renderRoutes(routes, '/storefront')
    const names = await screen.findByTestId('checkout-field-names')
    expect(within(names).getByRole('textbox', { name: 'Full name: name in English' })).toBeDisabled()
    expect(within(names).queryByRole('button', { name: 'Save names' })).not.toBeInTheDocument()
  })

  it('is in the page builder’s checkout section', async () => {
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: ['storefront.view', 'storefront.manage'] })),
      'GET /storefront/settings': ok(base),
    })
    const node = { id: 'n1', type: 'checkout_body', props: {} } as unknown as CheckoutBodyElement
    renderWithQuery(
      <MemoryRouter>
        <CheckoutBodyForm node={node} onChange={() => {}} errors={{}} bangla={false} template="checkout" />
      </MemoryRouter>,
    )
    const section = await screen.findByTestId('builder-checkout-fields')
    expect(within(section).getByRole('heading', { name: 'Checkout fields' })).toBeInTheDocument()
    expect(await within(section).findByTestId('checkout-field-names')).toBeInTheDocument()
    expect(within(section).getByTestId('checkout-custom-fields-editor')).toBeInTheDocument()
    expect(within(section).getByRole('combobox', { name: 'Delivery note at checkout' })).toBeInTheDocument()
  })

  it('offers the boxes’, input boxes’ and names’ design in the checkout section (CF3)', async () => {
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: ['storefront.view', 'storefront.manage'] })),
      'GET /storefront/settings': ok(base),
    })
    const changes: unknown[] = []
    const node = { id: 'n1', type: 'checkout_body', props: {} } as unknown as CheckoutBodyElement
    const { rerender } = renderWithQuery(
      <MemoryRouter>
        <CheckoutBodyForm node={node} onChange={(next) => changes.push(next)} errors={{}} bangla={false} template="checkout" />
      </MemoryRouter>,
    )
    expect(screen.getByRole('combobox', { name: 'Box corners' })).toBeInTheDocument()
    expect(screen.getByRole('switch', { name: 'Shadow under the boxes' })).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Input boxes' })).toBeInTheDocument()
    await user.click(screen.getByRole('combobox', { name: 'Field names' }))
    await user.click(await screen.findByRole('option', { name: 'Inside the box' }))
    expect(JSON.stringify(changes.at(-1))).toContain('"label_style":"inside"')

    // "No box, only a line" has no corners, shadow or colour to choose.
    const plain = { ...node, props: { section_style: 'plain' } } as unknown as CheckoutBodyElement
    rerender(
      <QueryClientProvider client={createTestQueryClient()}>
        <MemoryRouter>
          <CheckoutBodyForm node={plain} onChange={() => {}} errors={{}} bangla={false} template="checkout" />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    expect(screen.queryByRole('combobox', { name: 'Box corners' })).not.toBeInTheDocument()
    expect(screen.queryByRole('switch', { name: 'Shadow under the boxes' })).not.toBeInTheDocument()
  })
})
