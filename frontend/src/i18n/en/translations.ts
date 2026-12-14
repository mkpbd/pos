import type { Messages } from '@/lib/i18n/types'

/** The shared "বাংলা (Bangla)" section of content editors and the single Bangla input (BN3b). */
export const translations = {
  'translations.section': '(Bangla)',
  'translations.status.none': 'Not translated',
  'translations.status.all': 'Translated',
  'translations.status.some': '{count} of {total} translated',
  'translations.shownTo': 'Shown to shoppers who switch the store to {bangla}.',
  'translations.help': 'Leave a field empty to show the English text.',
  'translations.inBangla': '{label} in Bangla',
  'translations.english': 'English:',
  'translations.noEnglish': 'No English text yet.',
  'translations.copyEnglish': 'Start from English',
  'translations.copyEnglishHint': 'Copies the English text into the empty Bangla fields, so you only translate the words.',
  'translations.maxChars': 'At most {max} characters.',
  'translations.fixFields': 'Please correct the highlighted Bangla fields.',
} as const satisfies Messages
