import { filters, header, list, needed, pagination, tabs, type PageParts } from '@/features/app-designs/parts'

/** /audit-log/sign-ins */
export const signInsParts: PageParts = {
  header: header(),
  tabs: tabs(),
  filters: filters({
    result: 'audit.signIns.result',
    search: 'audit.signIns.search',
  }),
  table: list({
    when: needed('audit.col.when'),
    who: needed('audit.signIns.who'),
    result: 'audit.signIns.result',
    device: 'audit.signIns.device',
    ip: 'audit.signIns.ip',
  }),
  pagination,
}
