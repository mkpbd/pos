import { definePage } from '@/features/app-designs/define-page'

/** U1: the Customers page for the page builder: its parts and what each shows. */
export const customersListPage = definePage({
  id: 'customers.list',
  title: 'customers.title',
  route: '/customers',
  permission: 'customers.view',
  parts: {
    header: {
      label: 'appDesigns.part.header',
      class: 'functional',
      required: true,
      gap: 8,
      fields: {
        title: { label: 'appDesigns.field.title', required: true, fixed: true },
        description: { label: 'appDesigns.field.description', fixed: true },
        export: { label: 'appDesigns.field.export', words: false },
        import: { label: 'appDesigns.field.import' },
        create: { label: 'appDesigns.customers.create' },
      },
    },
    tabs: {
      label: 'appDesigns.part.tabs',
      class: 'functional',
      gap: 8,
      fields: {
        customers: { label: 'customers.tab.customers', required: true },
        groups: { label: 'customers.tab.groups' },
      },
    },
    filters: {
      label: 'appDesigns.part.filters',
      class: 'functional',
      fields: {
        search: { label: 'appDesigns.field.search' },
        group: { label: 'appDesigns.customers.groupFilter', words: false },
        archived: { label: 'customers.archived' },
      },
    },
    table: {
      label: 'appDesigns.customers.table',
      class: 'functional',
      required: true,
      fields: {
        customer: { label: 'customers.col.customer', required: true, width: true },
        phone: { label: 'customers.col.phone', width: true },
        group: { label: 'customers.col.group', width: true },
        credit_limit: { label: 'customers.col.creditLimit', width: true },
        balance: { label: 'customers.col.balance', width: true },
        points: { label: 'customers.col.points', width: true },
        store_credit: { label: 'customers.col.storeCredit', width: true },
        status: { label: 'customers.col.status', width: true },
        actions: { label: 'customers.col.actions', required: true, words: false, width: true },
      },
    },
    pagination: { label: 'appDesigns.part.pagination', class: 'functional', required: true },
    groups: {
      label: 'appDesigns.customers.groups',
      class: 'functional',
      fields: {
        name: { label: 'customers.groups.col.name', required: true, width: true },
        discount: { label: 'customers.groups.col.discount', width: true },
        price_level: { label: 'customers.groups.col.priceLevel', width: true },
        customers: { label: 'customers.groups.col.customers', width: true },
        actions: { label: 'customers.col.actions', required: true, words: false, width: true },
      },
    },
  },
})
