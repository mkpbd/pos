import type { Translations } from '@/lib/i18n/types'
import type { translations as en } from '../en/translations'

export const translations: Translations<typeof en> = {
  'translations.section': 'অনুবাদ',
  'translations.status.none': 'অনুবাদ হয়নি',
  'translations.status.all': 'অনুবাদ হয়েছে',
  'translations.status.some': '{total}টির মধ্যে {count}টি অনুবাদ হয়েছে',
  'translations.shownTo': 'যে ক্রেতারা দোকানের ভাষা {bangla} করে নেন, তাঁদের এটি দেখানো হয়।',
  'translations.help': 'কোনো ঘর খালি রাখলে ইংরেজি লেখাটি দেখানো হবে।',
  'translations.inBangla': '{label} (বাংলায়)',
  'translations.english': 'ইংরেজি:',
  'translations.noEnglish': 'এখনো ইংরেজি লেখা নেই।',
  'translations.copyEnglish': 'ইংরেজি থেকে শুরু করুন',
  'translations.copyEnglishHint': 'ইংরেজি লেখা খালি বাংলা ঘরগুলোতে কপি হবে, শুধু শব্দগুলো অনুবাদ করবেন।',
  'translations.maxChars': 'সর্বোচ্চ {max} অক্ষর।',
  'translations.fixFields': 'চিহ্নিত বাংলা ঘরগুলো ঠিক করুন।',
  'translations.en.section': 'ইংরেজি',
  'translations.en.shownTo': 'যে ক্রেতারা দোকান ইংরেজিতে পড়েন, তাঁদের এটি দেখানো হয়। কোনো ঘর খালি রাখলে সেখানেও বাংলা লেখাটি দেখানো হবে।',
  'translations.en.inEnglish': '{label} (ইংরেজিতে)',
  'translations.en.bangla': 'বাংলা:',
  'translations.en.noBangla': 'এখনো বাংলা লেখা নেই।',
}
