import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/* CF1: Online store → Settings → Checkout → the store's own checkout fields. */

const SLOT = { key: 'cf_slot', label: 'Delivery time', label_bn: null, type: 'select', required: true, options: ['Morning', 'Evening'] }
const base = { is_enabled: true, site_name: 'Berry Kids', meta_description: null, fulfilment_store_id: null, updated_at: null, checkout_email: 'optional' }
const common = (permissions: string[]) => ({
  'GET /auth/me': ok(makeCurrentUser({ permissions })),
  'GET /storefront/domains': ok([]),
  'GET /branches': ok([], { pagination: { current_page: 1, per_page: 100, total: 0, last_page: 1 } }),
})

describe('checkout custom fields editor', () => {
  it('adds a required field, edits drop-down choices and saves the whole list', async () => {
    const user = userEvent.setup()
    const patches: Record<string, unknown>[] = []
    let current: Record<string, unknown> = { ...base, checkout_custom_fields: [SLOT] }
    mockApi({
      ...common(['storefront.view', 'storefront.manage']),
      'GET /storefront/settings': () => ok(current),
      'PATCH /storefront/settings': (init) => {
        const body = JSON.parse(String(init.body)) as { checkout_custom_fields: Record<string, unknown>[] }
        patches.push(body)
        current = { ...current, checkout_custom_fields: body.checkout_custom_fields.map((f, i) => ({ key: `cf_new${i}`, ...f })) }
        return ok(current)
      },
    })
    renderRoutes(routes, '/storefront')

    const editor = await screen.findByTestId('checkout-custom-fields-editor')
    const save = within(editor).getByRole('button', { name: 'Save fields' })
    expect(save).toBeDisabled()
    const choices = within(editor).getByLabelText('Choices (one per line)')
    expect(choices).toHaveValue('Morning\nEvening')
    await user.type(choices, '\nNight')

    await user.click(within(editor).getByRole('button', { name: 'Add field' }))
    const names = within(editor).getAllByLabelText('Field name')
    await user.type(names[1]!, 'Gift message')
    await user.click(within(editor).getAllByRole('switch', { name: 'Required' })[1]!)
    await user.click(save)

    await waitFor(() => expect(patches).toHaveLength(1))
    expect(patches[0]).toEqual({
      checkout_custom_fields: [
        { key: 'cf_slot', label: 'Delivery time', label_bn: null, type: 'select', required: true, options: ['Morning', 'Evening', 'Night'] },
        { label: 'Gift message', label_bn: null, type: 'text', required: true, options: [] },
      ],
    })
    // The saved list comes back with keys; nothing is left to save.
    await waitFor(() => expect(within(screen.getByTestId('checkout-custom-fields-editor')).getByRole('button', { name: 'Save fields' })).toBeDisabled())
  })

  it('removes a field and shows the server’s error on its row', async () => {
    const user = userEvent.setup()
    mockApi({
      ...common(['storefront.view', 'storefront.manage']),
      'GET /storefront/settings': ok({ ...base, checkout_custom_fields: [SLOT] }),
      'PATCH /storefront/settings': fail(422, 'VALIDATION_FAILED', 'Invalid', { 'checkout_custom_fields.0.label': ['Enter the field name.'] }),
    })
    renderRoutes(routes, '/storefront')

    const editor = await screen.findByTestId('checkout-custom-fields-editor')
    await user.click(within(editor).getByRole('button', { name: 'Remove field Delivery time' }))
    expect(within(editor).getByText('No fields of your own yet.')).toBeInTheDocument()
    await user.click(within(editor).getByRole('button', { name: 'Add field' }))
    await user.click(within(editor).getByRole('button', { name: 'Save fields' }))
    expect(await within(editor).findByText('Enter the field name.')).toBeInTheDocument()
  })

  it('is read-only without storefront.manage', async () => {
    mockApi({ ...common(['storefront.view']), 'GET /storefront/settings': ok({ ...base, checkout_custom_fields: [SLOT] }) })
    renderRoutes(routes, '/storefront')
    const editor = await screen.findByTestId('checkout-custom-fields-editor')
    expect(within(editor).getByLabelText('Field name')).toBeDisabled()
    expect(within(editor).queryByRole('button', { name: 'Add field' })).not.toBeInTheDocument()
  })
})
