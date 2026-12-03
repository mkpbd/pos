import { describe, expect, it } from 'vitest'
import { englishLeftovers, screenText } from './english-leftovers'

describe('englishLeftovers (BN2)', () => {
  it('finds whole English UI words, case-insensitive, and ignores Bangla, data and partial words', () => {
    expect(englishLeftovers('সেভ করুন · Save changes · walk-in · ৳1,200.00')).toEqual(['Save', 'walk-in'])
    expect(englishLeftovers('Rina Akter · INV-MAIN-000007 · Saved · Cancellation')).toEqual([])
  })

  it('reads text, aria-labels, titles and placeholders', () => {
    const root = document.createElement('div')
    root.innerHTML = '<p>খরচ</p><button aria-label="Delete row"></button><input placeholder="Search here" /><span title="Total"></span>'
    expect(englishLeftovers(screenText(root))).toEqual(['Delete', 'Search', 'Total'])
  })
})
