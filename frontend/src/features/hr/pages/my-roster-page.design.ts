import { header, list, needed, part, tabs, wordless, type PageParts } from '@/features/app-designs/parts'

/** /hr/my-roster */
export const myRosterParts: PageParts = {
  header: header(),
  tabs: tabs(),
  week: part('hr.roster.week', {
    previous: wordless('hr.myRoster.previous'),
    next: wordless('hr.myRoster.next'),
    today: 'hr.myRoster.today',
  }),
  table: list({
    day: needed('hr.myRoster.day'),
    duty: needed('hr.myRoster.duty'),
    note: 'hr.myRoster.note',
  }),
}
