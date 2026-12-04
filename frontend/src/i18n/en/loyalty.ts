import type { Messages } from '@/lib/i18n/types'

/** Loyalty program settings (BN3a). */
export const loyalty = {
  'loyalty.title': 'Loyalty program',
  'loyalty.description': "Customers earn points on what they spend and pay with them at the till. Balances and adjustments are on each customer's account (Customers page).",
  'loyalty.loading': 'Loading loyalty settings',
  'loyalty.rules': 'Program rules',
  'loyalty.enabled': 'Program is on (points are earned and redeemable)',
  'loyalty.spend': 'For every ({currency} spent)',
  'loyalty.earns': '…the customer earns (points)',
  'loyalty.pointValue': 'One point is worth ({currency})',
  'loyalty.minRedeem': 'Minimum points per redemption',
  'loyalty.example': 'Example: spending {spend} earns {points} points, worth {worth} at the till.',
  'loyalty.exampleRule': 'Points are earned on the invoice total minus any points redeemed, and reversed on cancellations and returns.',
  'loyalty.error.amount': 'An amount greater than zero with up to 2 decimals.',
  'loyalty.error.points': 'A whole number of at least 1.',
  'loyalty.error.minimum': 'A whole number (0 = no minimum).',
  'loyalty.saved': 'Loyalty program saved.',
  'loyalty.history': "See a customer's points history on {customers} → account.",
  'loyalty.customers': 'Customers',
} as const satisfies Messages
