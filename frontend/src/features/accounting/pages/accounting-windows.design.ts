import { fields, inPlace, kept, windowButtons, windowHead, windowPart, type PageParts } from '@/features/app-designs/parts'

/*
 * U8: the windows of the accounting pages (features/app-designs/windows.ts). They make accounts and
 * post to the ledger, so nothing in them can be left out. An input's id is its name in what the
 * window sends, a button's the one its `PageItem` has.
 */

const buttons = (submit: Parameters<typeof windowButtons>[0][string]) => kept(windowButtons({ cancel: 'appDesigns.field.cancel', submit }))

/** One account, new or edited (./accounts-page.tsx). Its title says which; the text below it is that of a system account. */
export const accountWindowParts: PageParts = {
  header: kept(windowHead('live')),
  form: kept(windowPart('appDesigns.part.windowForm', {
    required_note: inPlace('common.requiredNote'),
    ...fields({
      code: 'accounting.account.code',
      type: 'accounting.account.type',
      name: 'accounting.account.name',
      parent_id: 'accounting.account.parent',
      statement_group: 'accounting.account.statementGroup',
      is_active: { label: 'accounting.account.active', help: undefined },
      is_money: { label: 'accounting.account.money', help: undefined },
      bank_name: 'accounting.account.bank',
      bank_branch: 'accounting.account.bankBranch',
      // Its help text says which number there is.
      account_number: { label: 'accounting.account.number', help: undefined },
    }),
  })),
  footer: buttons('appDesigns.field.submit'),
}

/** Money from one account to another (./transfer-dialog.tsx), opened from the chart of accounts and from the ledger of a money account: one design for both. */
export const transferWindowParts: PageParts = {
  header: kept(windowHead()),
  form: kept(windowPart('appDesigns.part.windowForm', {
    required_note: inPlace('common.requiredNote'),
    ...fields({
      from_account_id: 'accounting.transfer.from',
      to_account_id: 'accounting.transfer.to',
      amount: 'accounting.transfer.amount',
      date: 'accounting.col.date',
      branch_id: 'accounting.branch',
      memo: 'accounting.memo',
      fee_amount: 'accounting.transfer.fee',
      fee_account_id: 'accounting.transfer.feeAccount',
    }),
  })),
  footer: buttons('accounting.transfer.submit'),
}

/** The reversal of a manual journal (./journal-pages.tsx). Its title says which. */
export const reverseJournalWindowParts: PageParts = {
  header: kept(windowHead('live')),
  form: kept(windowPart('appDesigns.part.windowForm', {
    date: inPlace('accounting.journal.reverseDate', { help: true }),
  })),
  footer: buttons('accounting.journal.reverse'),
}
