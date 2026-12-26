import { card, header, inPlace, needed, part, tabs, type PageParts } from '@/features/app-designs/parts'

const width = '56rem'

/**
 * /accounting/mapping. A purpose that is left out keeps its account, and shows when the server
 * refuses that one. A card is nowhere else, so each stays.
 */
export const accountMappingParts: PageParts = {
  header: header(),
  tabs: tabs(),
  money: card('accounting.mapping.group.money', {
    cash: 'accounting.system.cash',
    card: 'accounting.system.card',
    mobile: 'accounting.system.mobile',
    mobile_bkash: 'accounting.system.mobile_bkash',
    mobile_nagad: 'accounting.system.mobile_nagad',
    mobile_rocket: 'accounting.system.mobile_rocket',
    mobile_upay: 'accounting.system.mobile_upay',
    bank: 'accounting.system.bank',
    cash_transfers: 'accounting.system.cash_transfers',
  }, { required: true, width }),
  sales: card('accounting.mapping.group.sales', {
    sales: 'accounting.system.sales',
    sales_returns: 'accounting.system.sales_returns',
    delivery_income: 'accounting.system.delivery_income',
    other_income: 'accounting.system.other_income',
    promotional_vouchers: 'accounting.system.promotional_vouchers',
    cash_over_short: 'accounting.system.cash_over_short',
  }, { required: true, width }),
  stock: card('accounting.mapping.group.stock', {
    inventory: 'accounting.system.inventory',
    cogs: 'accounting.system.cogs',
    inventory_adjustments: 'accounting.system.inventory_adjustments',
    payables: 'accounting.system.payables',
    vat_input: 'accounting.system.vat_input',
  }, { required: true, width }),
  customers: card('accounting.mapping.group.customers', {
    receivables: 'accounting.system.receivables',
    courier_receivables: 'accounting.system.courier_receivables',
    courier_charges: 'accounting.system.courier_charges',
    vat_output: 'accounting.system.vat_output',
    store_credit: 'accounting.system.store_credit',
    gift_cards: 'accounting.system.gift_cards',
  }, { required: true, width }),
  staff: card('accounting.mapping.group.staff', {
    salaries: 'accounting.system.salaries',
    salaries_payable: 'accounting.system.salaries_payable',
    tds_payable: 'accounting.system.tds_payable',
    pf_payable: 'accounting.system.pf_payable',
    employee_advances: 'accounting.system.employee_advances',
  }, { required: true, width }),
  // The shop's own expense categories stand below it; they have no id a design could name.
  expenses: card('accounting.mapping.group.expenses', { expenses: inPlace('accounting.system.expenses') }, { required: true, width }),
  actions: part('appDesigns.part.windowButtons', {
    note: 'appDesigns.part.note',
    undo: needed('accounting.mapping.undo'),
    save: needed('accounting.mapping.save'),
  }, { required: true, width, gap: 0 }),
}
