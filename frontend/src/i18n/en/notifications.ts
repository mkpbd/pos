import type { Messages } from '@/lib/i18n/types'

/** Notification details (BN3a): the extra lines of expiry alerts and the daily summary. Titles and messages come from the server (BN4); the bell itself is in `shell`. */
export const notifications = {
  'notifications.batch': 'batch {batch}',
  'notifications.expires': 'expires {date}',
  'notifications.quantity': 'qty {quantity}',
  'notifications.bestSellers': 'Best sellers: {names}',
} as const satisfies Messages
