import { filters, header, part, type PageParts } from '@/features/app-designs/parts'

/**
 * /reports. A design names the groups, puts them in another order and leaves some out; the reports
 * in a group are what the server lets this person run. A search finds a report in every group.
 */
export const reportsParts: PageParts = {
  header: header(),
  filters: filters({
    search: 'appDesigns.field.search',
  }),
  groups: part('reports.title', {
    sales: 'reports.group.sales',
    inventory: 'reports.group.inventory',
    purchasing: 'reports.group.purchasing',
    finance: 'reports.group.finance',
    customers: 'reports.group.customers',
  }, { required: true }),
}
