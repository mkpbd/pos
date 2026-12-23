import type { CodCandidate } from '@/features/cod-remittances/api'
import { ok } from '@/test/utils'

/** CR1: a delivered COD order still to be paid by the courier, as GET /cod-remittances/candidates gives it. */
export const candidate = (overrides: Partial<CodCandidate> = {}): CodCandidate => ({
  id: 'wo-1',
  number: 'WEB-000001',
  placed_at: '2026-10-20T09:00:00Z',
  delivered_at: '2026-10-22T09:00:00Z',
  contact_name: 'Karim Ahmed',
  contact_phone: '01711000000',
  tracking_number: null,
  total: '1560.00',
  paid_total: '0.00',
  amount: '1560.00',
  currency: 'BDT',
  ...overrides,
})

export const candidatesReply = (orders: CodCandidate[], total = orders.length) => ok(orders, { total, truncated: total > orders.length })
