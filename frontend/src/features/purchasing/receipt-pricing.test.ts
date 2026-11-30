import { describe, expect, it } from 'vitest'
import {
  allocateBillDiscount,
  billDiscountAmount,
  formatVariance,
  isOverTolerance,
  netUnitCost,
  overToleranceLines,
  previewBillDiscount,
  priceVariancePercent,
} from '@/features/purchasing/receipt-pricing'

describe('bill discount (SC4b)', () => {
  it('takes an amount or a percentage of the net total', () => {
    expect(billDiscountAmount({ type: 'amount', value: '100' }, '1000.00')).toBe('100.00')
    expect(billDiscountAmount({ type: 'percent', value: '2.5' }, '1234.50')).toBe('30.86') // 30.8625
    expect(billDiscountAmount({ type: 'percent', value: '' }, '100.00')).toBeNull()
    expect(billDiscountAmount({ type: 'amount', value: 'abc' }, '100.00')).toBeNull()
  })

  it('spreads pro rata by net value; the rounding remainder goes to the largest line', () => {
    // 100 over 1:1:1 → 33.33 each, the remaining cent to the largest (the first of equals).
    expect(allocateBillDiscount('100.00', ['10.00', '10.00', '10.00'])).toEqual(['33.34', '33.33', '33.33'])
    // 10 over 300 / 600 / 100 → 3 / 6 / 1 exactly.
    expect(allocateBillDiscount('10.00', ['300.00', '600.00', '100.00'])).toEqual(['3.00', '6.00', '1.00'])
    expect(allocateBillDiscount('0.05', ['1.00', '1.00', '2.00'])).toEqual(['0.01', '0.01', '0.03'])
    // Shares rounded half up overshoot by a cent: the largest line gives it back.
    expect(allocateBillDiscount('0.02', ['1.00', '1.00', '1.00'])).toEqual(['0.00', '0.01', '0.01'])
    const shares = allocateBillDiscount('47.47', ['950.00', '1800.00', '13.37'])
    expect(shares.reduce((s, x) => s + Math.round(Number(x) * 100), 0)).toBe(4747)
    expect(allocateBillDiscount('10.00', ['0.00', '0.00'])).toEqual(['0.00', '0.00'])
  })

  it('previews the shares and refuses a discount above the net total or over 100 %', () => {
    expect(previewBillDiscount(undefined, ['10.00'])).toEqual({ amount: null, shares: ['0.00'], problem: null })
    expect(previewBillDiscount({ type: 'percent', value: '10' }, ['950.00', '1800.00'])).toEqual({ amount: '275.00', shares: ['95.00', '180.00'], problem: null })
    expect(previewBillDiscount({ type: 'amount', value: '2750.01' }, ['950.00', '1800.00']).problem).toBe("The bill discount is more than the lines' net total.")
    expect(previewBillDiscount({ type: 'percent', value: '101' }, ['950.00']).problem).toBe('A percentage up to 100.')
  })
})

describe('price check against the order (SC4b)', () => {
  it('compares net prices after the line discounts', () => {
    expect(netUnitCost('100.0000', '5.0000')).toBe('95.0000')
    expect(netUnitCost('99.99', '')).toBe('99.9900')
    expect(priceVariancePercent('95.0000', '98.0000')).toBe('3.16')
    expect(priceVariancePercent('95.0000', '90.0000')).toBe('-5.26')
    expect(priceVariancePercent('0', '10')).toBeNull()
  })

  it('flags only lines above +tolerance; a lower price is fine', () => {
    expect(isOverTolerance('2.00', '2.00')).toBe(false)
    expect(isOverTolerance('2.01', '2.00')).toBe(true)
    expect(isOverTolerance('-30.00', '2.00')).toBe(false)
    expect(isOverTolerance(null, '2.00')).toBe(false)

    const ordered = { 'pol-1': '95.0000', 'pol-2': '60.0000' }
    const lines = [
      { variant: { label: 'Mango Juice 1L' }, unit_cost: '100', discount_percent: '2', source_line_id: 'pol-1' }, // 98 → +3.16 %
      { variant: { label: 'Miniket Rice' }, unit_cost: '55', discount_percent: '', source_line_id: 'pol-2' }, // lower
      { variant: { label: 'Extra' }, unit_cost: '500', discount_percent: '' }, // no order line
    ]
    expect(overToleranceLines(lines, ordered, '2.00')).toEqual([{ line: 0, product: 'Mango Juice 1L', ordered: '95.0000', received: '98.0000', variance_percent: '3.16' }])
    expect(overToleranceLines(lines, ordered, '5')).toEqual([])
    expect(formatVariance('3.16')).toBe('+3.16 %')
    expect(formatVariance('-5.26')).toBe('−5.26 %')
  })
})
