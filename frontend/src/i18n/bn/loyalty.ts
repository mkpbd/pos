import type { Translations } from '@/lib/i18n/types'
import type { loyalty as en } from '../en/loyalty'

export const loyalty: Translations<typeof en> = {
  'loyalty.title': 'লয়্যালটি প্রোগ্রাম',
  'loyalty.description': 'কাস্টমাররা কেনাকাটায় পয়েন্ট পান আর টিলে সেই পয়েন্ট দিয়ে টাকা দিতে পারেন। ব্যালান্স ও সমন্বয় প্রতিটি কাস্টমারের অ্যাকাউন্টে (কাস্টমার পেজে)।',
  'loyalty.loading': 'লয়্যালটি সেটিংস লোড হচ্ছে',
  'loyalty.rules': 'প্রোগ্রামের নিয়ম',
  'loyalty.enabled': 'প্রোগ্রাম চালু (পয়েন্ট পাওয়া ও খরচ করা যাবে)',
  'loyalty.spend': 'প্রতি ({currency} কেনাকাটায়)',
  'loyalty.earns': '…কাস্টমার পাবেন (পয়েন্ট)',
  'loyalty.pointValue': 'এক পয়েন্টের মূল্য ({currency})',
  'loyalty.minRedeem': 'একবারে খরচ করার ন্যূনতম পয়েন্ট',
  'loyalty.example': 'উদাহরণ: {spend} কেনাকাটায় {points} পয়েন্ট, টিলে যার মূল্য {worth}।',
  'loyalty.exampleRule': 'খরচ করা পয়েন্ট বাদে ইনভয়েসের মোটের ওপর পয়েন্ট মেলে; বিক্রি বাতিল বা ফেরত হলে পয়েন্টও ফিরে যায়।',
  'loyalty.error.amount': 'শূন্যের বেশি টাকা, দশমিকের পরে সর্বোচ্চ 2 ঘর।',
  'loyalty.error.points': 'অন্তত 1, পূর্ণ সংখ্যা।',
  'loyalty.error.minimum': 'পূর্ণ সংখ্যা (0 = কোনো ন্যূনতম নেই)।',
  'loyalty.saved': 'লয়্যালটি প্রোগ্রাম সেভ হয়েছে।',
  'loyalty.history': 'কাস্টমারের পয়েন্টের ইতিহাস দেখুন {customers} → অ্যাকাউন্টে।',
  'loyalty.customers': 'কাস্টমার',
}
