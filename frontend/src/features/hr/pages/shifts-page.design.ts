import { header, list, needed, tabs, type PageParts } from '@/features/app-designs/parts'

/** /hr/shifts */
export const shiftsParts: PageParts = {
  header: header({
    create: 'hr.shifts.add',
  }),
  tabs: tabs(),
  table: list({
    code: needed('hr.shifts.code'),
    name: needed('hr.shifts.name'),
    time: 'hr.shifts.time',
    hours: 'hr.shifts.hours',
    branch: 'hr.shifts.branch',
    status: 'hr.shifts.status',
    actions: needed('hr.actions', { words: false }),
  }),
}
