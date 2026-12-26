import { card, columns, fields, header, inPlace, needed, tabs, wordless, type PageParts } from '@/features/app-designs/parts'

/** /accounting/settings: nowhere else can the books be set and locked, or what is not posted be seen, so the cards stay. */
export const accountingSettingsParts: PageParts = {
  header: header(),
  tabs: tabs(),
  books: card('accounting.settings.books', {
    ...fields({
      // The text below it says when the current year began.
      fiscal_year_start_month: { label: 'accounting.settings.yearStart', help: undefined },
      posted_from: 'accounting.settings.postedFrom',
    }),
    posting_enabled: needed('accounting.settings.auto', { fixed: true }),
    save: needed('accounting.settings.save', { fixed: true }),
  }, { required: true, width: '48rem' }),
  lock: card('accounting.lock.title', {
    // It says through which day the books are locked.
    intro: wordless('appDesigns.field.intro', { fixed: true, required: true }),
    locked_through: needed('accounting.lock.label', { fixed: true, help: true }),
    lock: needed('accounting.lock.lock'),
    clear: needed('accounting.lock.clear'),
  }, { required: true, width: '48rem' }),
  posting: card('accounting.posting.title', {
    unposted: needed('accounting.posting.unposted', { words: false, fixed: true }),
    ...columns({
      document: needed('accounting.posting.document'),
      error: needed('accounting.posting.error'),
      attempts: 'accounting.posting.attempts',
      last_attempt: 'accounting.posting.lastAttempt',
    }),
    from: inPlace('accounting.posting.from'),
    repost: needed('accounting.posting.repost', { fixed: true }),
  }, { required: true, width: '48rem', gap: 0 }),
}
