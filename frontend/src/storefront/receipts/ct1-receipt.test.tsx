import { screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { BootstrapContext } from '@/storefront/api'
import { ReceiptPage } from '@/storefront/receipts/receipt-page'
import { bootstrapFixture } from '@/storefront/test-fixtures'
import { mockApi, ok, renderRoutes } from '@/test/utils'

const TOKEN = 'AbCdEfGhIjKlMnOpQrStUvWxYz012345'
const cash = { method: 'cash', method_label: 'Cash', amount: '40.00', tendered: null, reference: null }

describe('CT1: the public receipt of a sale on due', () => {
  it.each([
    ['nothing paid', 'completed', [], '0.00', '100.00'],
    ['part paid', 'completed', [cash], '40.00', '60.00'],
    ['cancelled, nothing paid', 'cancelled', [], '0.00', '100.00'],
    ['cancelled, part paid', 'cancelled', [cash], '40.00', '60.00'],
  ])('%s: shows the due and until when to pay it, unless the sale was cancelled', async (_, status, payments, paid, due) => {
    mockApi({
      [`GET /store/receipts/${TOKEN}`]: ok({
        number: 'INV-MAIN-000061', status, sold_at: '2027-01-02T06:00:00Z', currency: 'BDT', tax_mode: 'exclusive',
        receipt: { organization_name: 'Berry Kids', tax_number: null, is_tax_invoice: false, header: null, footer: null, branch: null, timezone: 'Asia/Dhaka' },
        lines: [{ product_name: 'Rice', variant_name: null, quantity: '1.000', unit_code: 'pcs', unit_price: '100.00', discount_amount: '0.00', line_total: '100.00' }],
        totals: { subtotal: '100.00', item_discount_total: '0.00', invoice_discount_total: '0.00', tax_total: '0.00', total: '100.00', paid_total: paid, change_total: '0.00', due_total: due, due_date: '2027-02-01' },
        payments, exchange: null, customer: { name: 'Rahim Uddin' }, cashier: { name: 'Pos' },
      }),
    })
    renderRoutes([{ path: '/receipt/:token', element: <BootstrapContext value={bootstrapFixture()}><ReceiptPage /></BootstrapContext> }], `/receipt/${TOKEN}`)
    const receipt = await screen.findByTestId('public-receipt')
    if (status === 'cancelled') {
      expect(receipt).not.toHaveTextContent(/Balance due|Pay by/)
      return
    }
    const box = screen.getByTestId('receipt-payments')
    expect(box).toHaveTextContent(`Balance due৳${due}`)
    expect(box).toHaveTextContent('Pay by2027-02-01')
  })
})
