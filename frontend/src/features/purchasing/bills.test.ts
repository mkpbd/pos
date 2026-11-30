import { describe, expect, it } from 'vitest'
import {
  allocatedTotal,
  allocationProblems,
  billKey,
  billsQuery,
  fillOldestFirst,
  hasProblems,
  prefillFromBills,
  toAllocationInput,
  unappliedAmount,
  type SupplierBill,
} from '@/features/purchasing/bills'

const bill = (id: string | null, open: string, due_date: string | null, date = '2026-10-01', type: SupplierBill['type'] = 'goods_receipt') => ({ type, id, open, due_date, date })

describe('SC4a allocation maths', () => {
  const bills = [bill('b', '300.00', '2026-11-20'), bill('a', '100.50', '2026-11-01'), bill(null, '50.00', null, '2026-09-01', 'opening_balance')]

  it('fills the oldest due date first (no due date: its own date) and stops when the money runs out', () => {
    expect(fillOldestFirst('200', bills)).toEqual({ 'opening_balance:': '50.00', 'goods_receipt:a': '100.50', 'goods_receipt:b': '49.50' })
    expect(fillOldestFirst('1000', bills)).toEqual({ 'opening_balance:': '50.00', 'goods_receipt:a': '100.50', 'goods_receipt:b': '300.00' })
    expect(fillOldestFirst('', bills)).toEqual({})
    expect(fillOldestFirst('abc', bills)).toEqual({})
  })

  it('sums what is typed and leaves the rest as an advance, exactly', () => {
    const values = { 'goods_receipt:a': '100.10', 'goods_receipt:b': '0.20', 'opening_balance:': '' }
    expect(allocatedTotal(values)).toBe('100.30')
    expect(unappliedAmount('100.40', values)).toBe('0.10')
    expect(unappliedAmount('', values)).toBe('-100.30')
  })

  it('refuses more than a bill has open, bad amounts, and more than the payment', () => {
    const p = allocationProblems('120', bills, { 'goods_receipt:a': '100.51', 'goods_receipt:b': '1.234', 'opening_balance:': '' })
    expect(p.bills).toEqual({ 'goods_receipt:a': 'More than is open on this bill.', 'goods_receipt:b': 'Amount with up to 2 decimals.' })
    expect(p.total).toBeNull()
    expect(allocationProblems('150', bills, { 'goods_receipt:a': '100.50', 'opening_balance:': '50' }).total).toBe('The bills add up to more than the amount.')
    expect(hasProblems(allocationProblems('150.50', bills, { 'goods_receipt:a': '100.50', 'opening_balance:': '50' }))).toBe(false)
  })

  it('sends one entry per bill with an amount; the opening balance has no id', () => {
    expect(toAllocationInput({ 'goods_receipt:a': '10', 'goods_receipt:b': '0.00', 'opening_balance:': '5.5', 'receipt_charge:c': '' })).toEqual([
      { debit_type: 'goods_receipt', debit_id: 'a', amount: '10' },
      { debit_type: 'opening_balance', debit_id: null, amount: '5.5' },
    ])
  })

  it('prefills chosen bills at their open amounts', () => {
    expect(prefillFromBills([bill('a', '100.50', null), bill('b', '0.25', null)])).toEqual({ amount: '100.75', values: { 'goods_receipt:a': '100.50', 'goods_receipt:b': '0.25' } })
    expect(billKey({ type: 'landed_cost_voucher', id: 'v' })).toBe('landed_cost_voucher:v')
  })

  it('maps the bills page views to the list filters', () => {
    expect(billsQuery('overdue', '', '')).toEqual({ status: 'open', due: 'overdue', supplier_id: undefined, branch_id: undefined })
    expect(billsQuery('this_week', 's-1', 'b-2')).toEqual({ status: 'open', due: 'this_week', supplier_id: 's-1', branch_id: 'b-2' })
    expect(billsQuery('open', '', '')).toMatchObject({ status: 'open', due: 'all' })
    expect(billsQuery('paid', '', '')).toMatchObject({ status: 'paid', due: 'all' })
  })
})
