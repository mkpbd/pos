import { filters, header, inPlace, list, needed, pagination, tabs, wordless, type PageParts } from '@/features/app-designs/parts'

/** /hr/leave */
export const myLeaveParts: PageParts = {
  header: header({
    create: 'hr.leave.new',
  }),
  tabs: tabs(),
  balances: list({
    heading: inPlace('appDesigns.field.title', { words: false }),
    type: needed('hr.balance.type'),
    entitled: 'hr.balance.entitled',
    carried: 'hr.balance.carried',
    taken: 'hr.balance.taken',
    pending: 'hr.balance.pending',
    remaining: 'hr.balance.remaining',
  }, { label: 'appDesigns.hr.balances', required: undefined }),
  table: list({
    heading: inPlace('appDesigns.field.title'),
    type: needed('hr.leave.type'),
    dates: needed('hr.leave.dates'),
    days: 'hr.leave.days',
    status: 'hr.col.status',
    actions: needed('hr.actions', { words: false }),
  }, { label: 'hr.leave.myRequests', gap: 0 }),
  pagination,
}

/** /hr/leave/requests */
export const leaveRequestsParts: PageParts = {
  header: header({
    create: 'hr.leave.forStaff',
  }),
  tabs: tabs(),
  filters: filters({
    status: wordless('hr.filter.status'),
    leave_type: wordless('hr.filter.leaveType'),
    branch: wordless('hr.filter.branch'),
    from: 'hr.leave.from',
    to: 'hr.leave.to',
  }),
  table: list({
    employee: needed('hr.col.employee'),
    type: 'hr.leave.type',
    dates: 'hr.leave.dates',
    days: 'hr.leave.days',
    status: 'hr.col.status',
    actions: needed('hr.actions', { words: false }),
  }),
  pagination,
}
