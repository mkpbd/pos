import { filters, header, list, needed, pagination, tabs, wordless, type PageParts } from '@/features/app-designs/parts'

/** U1: the Customers page for the page builder: its parts and what each shows. */
export const customersParts: PageParts = {
  header: header({
    export: wordless('appDesigns.field.export'),
    import: 'appDesigns.field.import',
    create: 'appDesigns.customers.create',
  }),
  tabs: tabs({
    customers: needed('customers.tab.customers'),
    groups: 'customers.tab.groups',
  }),
  // Inside the tab the blocks stand 16 px apart.
  filters: filters(
    {
      search: 'appDesigns.field.search',
      group: wordless('appDesigns.customers.groupFilter'),
      archived: 'customers.archived',
    },
    { gap: 0 },
  ),
  table: list(
    {
      customer: needed('customers.col.customer'),
      phone: 'customers.col.phone',
      group: 'customers.col.group',
      credit_limit: 'customers.col.creditLimit',
      balance: 'customers.col.balance',
      points: 'customers.col.points',
      store_credit: 'customers.col.storeCredit',
      status: 'customers.col.status',
      actions: needed('customers.col.actions', { words: false }),
    },
    { label: 'appDesigns.customers.table', gap: 0 },
  ),
  pagination,
  groups: list(
    {
      name: needed('customers.groups.col.name'),
      discount: 'customers.groups.col.discount',
      price_level: 'customers.groups.col.priceLevel',
      customers: 'customers.groups.col.customers',
      actions: needed('customers.col.actions', { words: false }),
    },
    { label: 'appDesigns.customers.groups', required: undefined, gap: 0 },
  ),
}
