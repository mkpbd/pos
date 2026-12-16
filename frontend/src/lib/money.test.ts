import { describe, expect, it } from 'vitest'
import { addPercent, compareDecimal, formatMoney, formatRange, MONEY_PATTERN, percentAbove, splitDecimal, subtractDecimal, sumDecimals, trimDecimal } from '@/lib/money'

describe('money', () => {
  it('splits a total in equal shares that add up to it exactly', () => {
    expect(splitDecimal('20', 5, 0)).toEqual(['4', '4', '4', '4', '4'])
    expect(splitDecimal('20', 3, 0)).toEqual(['7', '7', '6'])
    expect(splitDecimal('2', 3, 0)).toEqual(['1', '1', '0'])
    expect(splitDecimal('1', 3)).toEqual(['0.334', '0.333', '0.333'])
    expect(sumDecimals(splitDecimal('10.5', 7), 3)).toBe('10.500')
    expect(splitDecimal('5', 0)).toEqual([])
  })

  it('formats decimal strings exactly, without float rounding', () => {
    expect(formatMoney('1234.5')).toBe('1,234.50')
    expect(formatMoney('0.1')).toBe('0.10')
    expect(formatMoney('9999999999999999.99')).toBe('9,999,999,999,999,999.99')
    expect(formatMoney('25', 'BDT')).toBe('BDT 25.00')
    expect(formatMoney('-1500.75')).toBe('-1,500.75')
    expect(formatMoney('007.5')).toBe('7.50')
    expect(formatMoney('15.0000', undefined, 4)).toBe('15.0000')
    expect(formatMoney(null)).toBe('—')
    expect(formatMoney('abc')).toBe('abc')
  })

  it('validates money input', () => {
    expect(MONEY_PATTERN.test('10')).toBe(true)
    expect(MONEY_PATTERN.test('10.55')).toBe(true)
    expect(MONEY_PATTERN.test('10.555')).toBe(false)
    expect(MONEY_PATTERN.test('-1')).toBe(false)
    expect(MONEY_PATTERN.test('1e3')).toBe(false)
  })

  it('compares decimals exactly', () => {
    expect(compareDecimal('10.5', '10.50')).toBe(0)
    expect(compareDecimal('9.99', '10')).toBeLessThan(0)
    expect(compareDecimal('100', '99.999')).toBeGreaterThan(0)
    expect(compareDecimal('0.10', '0.09')).toBeGreaterThan(0)
    // Negative values (a due or balance below zero) compare by value, not by string length.
    expect(compareDecimal('-5.00', '0')).toBeLessThan(0)
    expect(compareDecimal('0', '-0.01')).toBeGreaterThan(0)
    expect(compareDecimal('-10', '-2')).toBeLessThan(0)
    expect(compareDecimal('-2.5', '-2.50')).toBe(0)
    expect(compareDecimal('-0', '0')).toBe(0)
    expect(compareDecimal('007.5', '7.50')).toBe(0)
  })

  it('formats price ranges', () => {
    expect(formatRange(['450.00', '480.00', '450.00'])).toBe('450.00 – 480.00')
    expect(formatRange(['25.00'], 'BDT')).toBe('BDT 25.00')
    expect(formatRange([])).toBe('—')
  })

  it('trims insignificant zeros without touching integers', () => {
    expect(trimDecimal('100')).toBe('100')
    expect(trimDecimal('100.000')).toBe('100')
    expect(trimDecimal('0.500')).toBe('0.5')
    expect(trimDecimal('0.000')).toBe('0')
    expect(trimDecimal('-2.250')).toBe('-2.25')
    expect(trimDecimal('12.000000')).toBe('12')
  })

  it('adds a percentage and says how much one amount is above another', () => {
    expect(addPercent('40', '25')).toBe('50.00')
    expect(addPercent('33.33', '25')).toBe('41.66') // 41.6625
    expect(addPercent('0.10', '5')).toBe('0.11') // 0.105, half up
    expect(addPercent('18.50', '0')).toBe('18.50')
    expect(percentAbove('40', '50')).toBe('25.00')
    expect(percentAbove('33.33', '41.66')).toBe('24.99')
    expect(percentAbove('20', '18')).toBe('-10.00')
    expect(percentAbove('0', '5')).toBeNull()
  })

  it('subtracts decimals exactly', () => {
    expect(subtractDecimal('0.3', '0.1')).toBe('0.200')
    expect(subtractDecimal('10.000', '4.000')).toBe('6.000')
    expect(subtractDecimal('1', '2.5')).toBe('-1.500')
    expect(subtractDecimal('100.25', '0.05', 2)).toBe('100.20')
  })
})
