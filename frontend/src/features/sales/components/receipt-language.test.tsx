import { render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { saleDocument } from '@/features/pos/printing/receipt-document'
import type { Mushak, Sale } from '@/features/sales/api'
import { Receipt } from '@/features/sales/components/receipt'
import { receiptText } from '@/features/sales/receipt-text'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { documentNeedsRaster, type PrintBlock } from '@/lib/escpos/document'

/* BN4: the printed sale receipt follows the store's receipt language, not the cashier's screen language. */

const line = {
  id: 'l-1', variant_id: 'v-1', product_name: 'Mango Juice', variant_name: '1 L', sku: 'MJ-1', unit_code: 'pcs', quantity: '2.000', unit_price: '100.00',
  discount: null, line_subtotal: '200.00', discount_amount: '10.00', invoice_discount_share: '0.00', net_amount: '190.00', tax_rate: '15.00', tax_amount: '28.50', line_total: '218.50',
  unit_cost: null, batches: [{ batch_number: 'B-77', expires_on: '2027-03-31' }], serials: [], returned_serials: [], returned_quantity: '0.000', pending_return_quantity: '0.000',
}

const mushak: Mushak = {
  form: 'Mushak-6.3',
  seller: { name: 'Corner Shop Ltd', bin: '000123456-0101', address: null },
  buyer: { name: 'Rina Traders', bin: null, address: null },
  invoice_number: 'INV-MAIN-000001',
  issued_at: '2026-10-31T12:00:00+06:00',
  lines: [{ description: 'Mango Juice — 1 L', unit: 'pcs', quantity: '2.000', unit_price: '100.00', value: '190.00', sd_rate: '0.00', sd_amount: '0.00', vat_rate: '15.00', vat_amount: '28.50', total: '218.50' }],
  totals: { value: '190.00', sd: '0.00', vat: '28.50', total: '218.50' },
  prices_include_tax: false,
  cancelled: false,
} as Mushak

function sale(language: 'en' | 'bn' | undefined, over: Partial<Sale> = {}): Sale {
  return {
    id: 'sa-1', number: 'INV-MAIN-000001', status: 'completed', sold_at: '2026-10-31T06:00:00Z',
    store: null, branch: { id: 'b-1', name: 'Main Branch' }, customer: null, cashier: { id: 'u-4', name: 'Pos Cashier' },
    tax_mode: 'exclusive', currency: 'BDT', subtotal: '200.00', item_discount_total: '10.00', invoice_discount_total: '0.00', tax_total: '28.50', total: '218.50',
    paid_total: '300.00', change_total: '81.50', due_total: '0.00', cancelled_at: null, cancelled_by: null, cancellation_reason: null,
    notes: null, invoice_discount: null, cost_total: null,
    lines: [line],
    returns: [],
    payments: [{ id: 'p-1', kind: 'payment', method: 'cash', method_label: 'Cash', amount: '218.50', tendered: '300.00', reference: null }],
    receipt: { organization_name: 'Corner Shop', tax_number: null, is_tax_invoice: false, header: null, footer: null, branch: null, timezone: 'Asia/Dhaka', ...(language ? { language } : {}) },
    ...over,
  } as unknown as Sale
}

const blockText = (blocks: PrintBlock[]) => blocks.map((b) => (b.kind === 'text' ? b.text : b.kind === 'columns' ? `${b.left} | ${b.right}` : `[${b.kind}]`))

afterEach(() => resetAdminLocale())

describe('Receipt language (BN4)', () => {
  it('prints a Bangla receipt with Latin digits while the screen stays English', () => {
    render(<Receipt sale={sale('bn')} format="80mm" />)

    const receipt = screen.getByTestId('receipt')
    for (const text of ['রসিদ: INV-MAIN-000001', 'ক্যাশিয়ার: Pos Cashier', 'কাস্টমার: সাধারণ কাস্টমার', 'Mango Juice', 'ব্যাচ B-77 মেয়াদ 2027-03-31', 'সাবটোটাল', 'ছাড়', 'মোট', 'ক্যাশ', 'ফেরত', '81.50', 'কেনাকাটার জন্য ধন্যবাদ!']) {
      expect(receipt).toHaveTextContent(text)
    }
    expect(receipt).toHaveTextContent(/অক্টো.*2026/)
    expect(receipt.textContent).not.toMatch(/[০-৯]/)
    for (const text of ['Receipt', 'Walk-in', 'Subtotal', 'TOTAL', 'Change', 'Thank you']) {
      expect(receipt).not.toHaveTextContent(text)
    }
  })

  it('prints English when the store says so, even on a Bangla screen; unset is English', async () => {
    await setAdminLocale('bn')
    const { unmount } = render(<Receipt sale={sale('en')} format="a4" />)
    let receipt = screen.getByTestId('receipt')
    for (const text of ['Receipt: INV-MAIN-000001', 'Cashier: Pos Cashier', 'Customer: Walk-in', 'ItemQtyPriceDiscountTaxAmount', 'MJ-1 · Batch B-77', 'Subtotal', 'TOTAL', 'Cash', 'Change', 'Thank you for shopping with us!']) {
      expect(receipt).toHaveTextContent(text)
    }
    unmount()

    render(<Receipt sale={sale(undefined)} format="58mm" />)
    receipt = screen.getByTestId('receipt')
    expect(receipt).toHaveTextContent('Receipt: INV-MAIN-000001')
    expect(receipt).toHaveTextContent('Batch B-77 exp 2027-03-31')
  })

  it('prints the Mushak-6.3 A4 invoice in Bangla', () => {
    render(<Receipt sale={sale('bn', { mushak, receipt: { ...sale('bn').receipt, tax_number: '000123456-0101', is_tax_invoice: true } })} format="a4" />)

    const receipt = screen.getByTestId('receipt')
    for (const text of ['মূসক-6.3 — কর চালানপত্র', 'বিক্রেতা', 'ক্রেতা', 'বিআইএন: 000123456-0101', 'চালানপত্র নং: INV-MAIN-000001', 'ইস্যুর তারিখ ও সময়:', 'ভ্যাটের হার', 'মূল্য (ভ্যাট ছাড়া)', 'অনুমোদিত স্বাক্ষর']) {
      expect(receipt).toHaveTextContent(text)
    }
    expect(receipt).not.toHaveTextContent('Tax invoice')
    expect(receipt.textContent).not.toMatch(/[০-৯]/)
  })

  it('builds the till print in Bangla, which the printer takes as a picture', () => {
    const bangla = blockText(saleDocument(sale('bn'), 'https://shop.test/r/abc'))
    for (const text of ['রসিদ: INV-MAIN-000001', 'ক্যাশিয়ার: Pos Cashier', 'কাস্টমার: সাধারণ কাস্টমার', '  ব্যাচ B-77 মেয়াদ 2027-03-31', 'সাবটোটাল | 200.00', 'মোট | BDT 218.50', 'ক্যাশ | 300.00', 'ফেরত | 81.50', 'কেনাকাটার জন্য ধন্যবাদ!', 'অনলাইনে আপনার রসিদ:']) {
      expect(bangla).toContain(text)
    }
    expect(documentNeedsRaster(saleDocument(sale('bn')), 'cp437')).toBe(true)

    const english = blockText(saleDocument(sale('en'), 'https://shop.test/r/abc'))
    for (const text of ['Receipt: INV-MAIN-000001', 'Cashier: Pos Cashier', 'Customer: Walk-in', '  Batch B-77 exp 2027-03-31', 'Subtotal | 200.00', 'TOTAL | BDT 218.50', 'Cash | 300.00', 'Change | 81.50', 'Thank you for shopping with us!', 'Your receipt online:']) {
      expect(english).toContain(text)
    }
    expect(documentNeedsRaster(saleDocument(sale('en')), 'cp437')).toBe(false)
  })

  it('keeps every Bangla text and fills its values', () => {
    const { t } = receiptText('bn')
    expect(t('exchangeFor', { sale: 'INV-1', return: 'RET-1' })).toBe('INV-1 (RET-1)-এর এক্সচেঞ্জ')
    expect(receiptText('en').t('exchangeFor', { sale: 'INV-1', return: 'RET-1' })).toBe('Exchange for INV-1 (RET-1)')
    expect(receiptText('bn').date('2026-10-31T06:00:00Z', 'Asia/Dhaka')).not.toMatch(/[০-৯]/)
  })
})
