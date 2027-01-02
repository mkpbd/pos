import { header, needed, part, row, tabs, values, wordless, type PageLayout, type PageParts } from '@/features/app-designs/parts'

/** CU1b: /customers/:customerId */
export const customerParts: PageParts = {
  header: header({
    back: 'customers.page.back',
    receive: 'customers.statement.receive',
    edit: 'customers.page.edit',
    // Call, WhatsApp, archive and restore.
    more: wordless('customers.col.actions'),
  }),
  status: part('customers.col.status', {
    status: needed('customers.col.status', { words: false }),
    group: wordless('customers.col.group'),
    online: wordless('customers.page.onlineAccount'),
    joined: wordless('customers.page.joined'),
  }, { required: true }),
  figures: part('customers.page.figures', {
    due: 'customers.col.balance',
    // CT1: only while something is overdue.
    overdue: 'customers.filter.overdue',
    total_spent: 'customers.col.totalSpent',
    orders: 'customers.col.orders',
    last_purchase: 'customers.col.lastPurchase',
    points: 'customers.col.points',
    store_credit: 'customers.col.storeCredit',
  }),
  // Each tab has something to show; who does not want one leaves out its button.
  profile_tabs: tabs({
    timeline: needed('customers.page.tab.timeline'),
    statement: 'customers.sheet.statement',
    loyalty: 'customers.sheet.loyalty',
    online: 'customers.page.tab.online',
    details: 'customers.page.tab.details',
  }, { label: 'customers.page.tabs', required: true }),
  timeline: part('customers.page.tab.timeline', {}, { required: true }),
  statement: part('customers.sheet.statement', {}, { required: true }),
  loyalty: part('customers.sheet.loyalty', {}, { required: true }),
  online: part('customers.page.tab.online', {}, { required: true }),
  details: part('customers.page.tab.details', values({
    phone: 'customers.form.phone',
    email: 'customers.form.email',
    tax_number: 'customers.form.bin',
    date_of_birth: 'customers.form.dateOfBirth',
    group: 'customers.form.group',
    credit_limit: 'customers.form.creditLimit',
    opening_balance: 'customers.page.openingBalance',
    joined: 'customers.page.joined',
    address: 'customers.form.address',
    notes: 'customers.form.notes',
  }), { required: true }),
  // Staff notes are written nowhere else.
  notes: part('customers.notes.title', {}, { required: true }),
  store_credit: part('customers.col.storeCredit'),
}

export const customerLayout: PageLayout = {
  width: '72rem',
  rows: [row('laptop', [66.67, 'profile_tabs', 'timeline', 'statement', 'loyalty', 'online', 'details'], [33.33, 'notes', 'store_credit'])],
}
