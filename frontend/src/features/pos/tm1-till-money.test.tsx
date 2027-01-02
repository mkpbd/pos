import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { routes } from '@/app/routes'
import type { Organization } from '@/features/organization/api'
import type { PricedCart } from '@/features/pos/api'
import { cashRounding } from '@/features/pos/cash-rounding'
import { PaymentDialog } from '@/features/pos/components/payment-dialog'
import { makeCurrentUser } from '@/test/fixtures'
import { mockApi, ok, renderRoutes, renderWithQuery } from '@/test/utils'

/** TM1: cash rounding at the till and bank transfer / cheque tenders. */
const priced = (overrides: Partial<PricedCart> = {}): PricedCart => ({
  store: { id: 's-1', code: 'FLOOR', name: 'Shop floor', branch_id: 'b-1', branch_name: 'Main Branch' },
  customer: null, currency: 'BDT', tax_mode: 'exclusive', lines: [], invoice_discount: null,
  subtotal: '99.99', item_discount_total: '0.00', invoice_discount_total: '0.00', discount_total: '0.00', net_total: '99.99', tax_total: '0.00', total: '99.99',
  promotions: [], coupon: null, savings_total: '0.00', discount_approved_by: null, cash_rounding: '1.00',
  ...overrides,
})

describe('TM1 till money', () => {
  it('rounds the cash part of the total like the server', () => {
    expect(cashRounding('99.99', '0.00', '100', '1.00')).toBe('0.01')
    expect(cashRounding('99.40', '0.00', '100', '1.00')).toBe('-0.40')
    expect(cashRounding('99.50', '0.00', '100', '1.00')).toBe('0.50')
    expect(cashRounding('99.30', '0.00', '100', '0.50')).toBe('0.20')
    expect(cashRounding('99.99', '50.00', '50', '1.00')).toBe('0.01')
    expect(cashRounding('99.99', '99.99', '0.00', '1.00')).toBe('0.00')
    expect(cashRounding('99.99', '0.00', '20', '1.00')).toBe('0.00')
    expect(cashRounding('99.99', '0.00', '100', null)).toBe('0.00')
    expect(cashRounding('99.99', '0.00', '100', '5.00')).toBe('0.00')
  })

  it('shows the rounding and the amount to pay, and the change against it', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    renderWithQuery(<PaymentDialog open onOpenChange={() => {}} priced={priced()} canCredit={false} pending={false} onSubmit={onSubmit} />)

    const dialog = await screen.findByRole('dialog', { name: 'Payment' })
    // The first tender starts at the exact invoice total: nothing is rounded until the cash covers 100.
    expect(within(dialog).queryByTestId('cash-rounding')).not.toBeInTheDocument()
    await user.clear(within(dialog).getByLabelText('Amount of payment 1'))
    await user.type(within(dialog).getByLabelText('Amount of payment 1'), '100')
    expect(within(dialog).getByTestId('cash-rounding')).toHaveTextContent('+BDT 0.01')
    expect(within(dialog).getByTestId('payable-total')).toHaveTextContent('BDT 100.00')
    expect(within(dialog).getByTestId('change-due')).toHaveTextContent('BDT 0.00')

    await user.clear(within(dialog).getByLabelText('Amount of payment 1'))
    await user.type(within(dialog).getByLabelText('Amount of payment 1'), '500')
    expect(within(dialog).getByTestId('change-due')).toHaveTextContent('BDT 400.00')

    // Paid by card there is nothing to round.
    await user.click(within(dialog).getByRole('combobox', { name: 'Method of payment 1' }))
    await user.click(await screen.findByRole('option', { name: 'Card' }))
    await user.clear(within(dialog).getByLabelText('Amount of payment 1'))
    await user.type(within(dialog).getByLabelText('Amount of payment 1'), '99.99')
    expect(within(dialog).queryByTestId('cash-rounding')).not.toBeInTheDocument()
    expect(within(dialog).getByTestId('change-due')).toHaveTextContent('BDT 0.00')
  })

  it('takes a cheque with its number and sends it with the reference', async () => {
    const user = userEvent.setup()
    const onSubmit = vi.fn()
    renderWithQuery(<PaymentDialog open onOpenChange={() => {}} priced={priced({ total: '100.00', subtotal: '100.00', net_total: '100.00', cash_rounding: null })} canCredit={false} pending={false} onSubmit={onSubmit} />)

    const dialog = await screen.findByRole('dialog', { name: 'Payment' })
    await user.click(within(dialog).getByRole('combobox', { name: 'Method of payment 1' }))
    await user.click(await screen.findByRole('option', { name: 'Cheque' }))
    await user.click(within(dialog).getByRole('button', { name: 'Complete sale' }))
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Enter the cheque number or transfer reference of each bank payment.')
    expect(onSubmit).not.toHaveBeenCalled()

    await user.type(within(dialog).getByPlaceholderText('Cheque number'), 'CHQ 4471')
    await user.click(within(dialog).getByRole('button', { name: 'Complete sale' }))
    expect(onSubmit).toHaveBeenCalledWith([{ method: 'cheque', amount: '100.00', reference: 'CHQ 4471' }], {})
  })

  it('lets the organization choose the cash rounding', async () => {
    const user = userEvent.setup()
    const patches: { settings?: Organization['settings'] }[] = []
    let current: Organization = {
      id: 'o-1', name: 'Corner Shop', slug: 'corner-shop', legal_name: null, tax_number: null, email: null, phone: null, address: null,
      base_currency: 'BDT', timezone: 'Asia/Dhaka', tax_mode: 'exclusive', status: 'active', settings: {},
    }
    mockApi({
      'GET /auth/me': ok(makeCurrentUser()),
      'GET /organization': () => ok(current),
      'PATCH /organization': (init) => {
        const patch = JSON.parse(String(init.body)) as { settings?: Organization['settings'] }
        patches.push(patch)
        current = { ...current, settings: { ...current.settings, ...patch.settings } }
        return ok(current)
      },
    })
    renderRoutes(routes, '/organization')

    const select = await screen.findByRole('combobox', { name: 'Cash rounding at the till' })
    expect(select).toHaveTextContent('No rounding')
    await user.click(select)
    await user.click(await screen.findByRole('option', { name: 'To the nearest 1.00' }))
    await user.click(screen.getByRole('button', { name: 'Save settings' }))

    await waitFor(() => expect(patches).toHaveLength(1))
    expect(patches[0]?.settings).toMatchObject({ cash_rounding: '1.00' })
  })
})
