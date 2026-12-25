import { filters, header, list, needed, tabs, wordless, type PageParts } from '@/features/app-designs/parts'

/** /hr/holidays */
export const holidaysParts: PageParts = {
  header: header({
    bulk: 'hr.holidays.bulk',
    create: 'hr.holidays.add',
  }),
  tabs: tabs(),
  filters: filters({
    year: wordless('hr.holidays.year'),
  }),
  table: list({
    date: needed('hr.holidays.date'),
    name: needed('hr.holidays.name'),
    applies_to: 'hr.holidays.appliesTo',
    actions: needed('hr.actions', { words: false }),
  }),
}
