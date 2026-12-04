import type { Translations } from '@/lib/i18n/types'
import type { notifications as en } from '../en/notifications'

export const notifications: Translations<typeof en> = {
  'notifications.batch': 'ব্যাচ {batch}',
  'notifications.expires': 'মেয়াদ {date}',
  'notifications.quantity': 'পরিমাণ {quantity}',
  'notifications.bestSellers': 'সেরা বিক্রীত: {names}',
}
