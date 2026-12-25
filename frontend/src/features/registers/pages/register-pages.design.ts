import { filters, header, list, needed, pagination, part, tabs, wordless, type PageParts } from '@/features/app-designs/parts'

/** /cash-registers */
export const cashRegistersParts: PageParts = {
  header: header({
    create: 'registers.page.new',
  }),
  tabs: tabs(),
  my_session: part('registers.mine.title'),
  table: list({
    register: needed('registers.register'),
    branch: 'registers.page.branch',
    session: 'registers.page.session',
    actions: needed('registers.page.actions', { words: false }),
  }),
}

/** /cash-registers/sessions */
export const registerSessionsParts: PageParts = {
  header: header({
    export: wordless('appDesigns.field.export'),
  }),
  tabs: tabs(),
  filters: filters({
    status: wordless('registers.sessions.filter'),
  }),
  table: list({
    session: needed('registers.page.session'),
    register: 'registers.register',
    opened: 'registers.report.opened',
    float: 'registers.sessions.float',
    expected: 'registers.report.expected',
    counted: 'registers.report.counted',
    variance: 'registers.report.variance',
  }),
  pagination,
}
