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
    // CU1c: with customers.manage. Its list takes the place of the customers list (`table`).
    duplicates: 'customers.tab.duplicates',
  }),
  // Inside the tab the blocks stand 16 px apart.
  filters: filters(
    {
      search: 'appDesigns.field.search',
      group: wordless('appDesigns.customers.groupFilter'),
      // CU1: last purchase and due need sales.view; the tier filter shows with loyalty tiers.
      inactive: wordless('customers.filter.inactive'),
      online: wordless('customers.filter.online'),
      tier: wordless('customers.filter.tier'),
      joined: wordless('customers.filter.joined'),
      sort: wordless('customers.sort.label'),
      due: 'customers.filter.due',
      // CT1: needs sales.view too.
      overdue: 'customers.filter.overdue',
      archived: 'customers.archived',
    },
    { gap: 0 },
  ),
  table: list(
    {
      select: wordless('customers.selectAll'),
      customer: needed('customers.col.customer'),
      phone: 'customers.col.phone',
      group: 'customers.col.group',
      credit_limit: 'customers.col.creditLimit',
      balance: 'customers.col.balance',
      total_spent: 'customers.col.totalSpent',
      orders: 'customers.col.orders',
      last_purchase: 'customers.col.lastPurchase',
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
      credit: 'customers.col.creditLimit',
      customers: 'customers.groups.col.customers',
      actions: needed('customers.col.actions', { words: false }),
    },
    { label: 'appDesigns.customers.groups', required: undefined, gap: 0 },
  ),
}
