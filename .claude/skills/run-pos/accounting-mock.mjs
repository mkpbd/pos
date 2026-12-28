// The server of the accounting pages that post to the ledger (U8; scenarios/app-design-accounting.mjs):
// a new journal, opening balances, one bank reconciliation, and the windows for an account, a transfer
// and a reversal. What is sent is kept in `sent`, what is saved in `saved`.
const envelope = (data, meta = {}) => ({ success: true, data, meta: { request_id: 'run', ...meta } })
const refuse = (details, status = 422, code = 'VALIDATION_FAILED', message = 'The given data was invalid.') => ({ status, json: { success: false, error: { code, message, details }, meta: { request_id: 'run' } } })
const listed = (data) => envelope(data, { pagination: { current_page: 1, per_page: 25, total: data.length, last_page: 1 } })

export const ACCOUNTING_PERMISSIONS = ['accounting.view', 'accounting.manage', 'branches.view']
/** The same person, who may only look at the books. */
export const VIEW_PERMISSIONS = ['accounting.view', 'branches.view']

const account = (code, name, type, more = {}) => ({ id: `a-${code}`, code, name, type, parent_id: null, system_key: null, is_system: false, is_active: true, balance: '0.00', children: [], ...more })
const system = (code, name, type, system_key, more = {}) => account(code, name, type, { system_key, is_system: true, ...more })
const ref = (code, name) => ({ id: `a-${code}`, code, name })
const line = (id, date, number, debit, credit, more = {}) => ({ id, date, journal_id: `j-${id}`, journal_number: number, memo: `Line ${id}`, source: null, debit, credit, ticked: false, ...more })
const journal = (id, number, kind, more = {}) => ({
  id, number, date: '2026-12-01', document_date: null, memo: 'Correction', branch_id: 'b-1', source: null, kind, total: '1150.00', can_reverse: false, reverses: null, reversed_by: null, created_by: 'Nadia Karim',
  lines: [
    { id: 'l-1', account: ref('1010', 'Cash in hand'), branch_id: 'b-1', debit: '1150.00', credit: '0.00', description: null, party: null },
    { id: 'l-2', account: ref('4010', 'Sales'), branch_id: 'b-1', debit: '0.00', credit: '1150.00', description: 'Till 1', party: null },
  ],
  ...more,
})

export function accountingAnswers() {
  const state = { broken: null, wrong: null }
  const sent = []
  const saved = {
    accounts: [
      system('1010', 'Cash in hand', 'asset', 'cash', { is_money: true, balance: '15000.00' }),
      system('1040', 'Bank', 'asset', 'bank', { is_money: true }),
      account('1041', 'City Bank', 'asset', { parent_id: 'a-1040', is_money: true, bank_name: 'City Bank', bank_branch: 'Gulshan', account_number: '******1234', balance: '1300.00' }),
      system('1200', 'Inventory', 'asset', 'inventory'),
      system('2010', 'Accounts payable', 'liability', 'payables'),
      system('3020', 'Opening balance equity', 'equity', 'opening_equity'),
      system('4010', 'Sales', 'income', 'sales'),
      account('6010', 'Bank charges', 'expense'),
      account('6011', 'Rent', 'expense'),
    ],
    opening: {
      ...journal('j-4', 'JV-000004', 'opening', { date: '2026-07-01', total: '15000.00' }),
      lines: [
        { id: 'l-1', account: ref('1010', 'Cash in hand'), branch_id: null, debit: '15000.00', credit: '0.00', description: null, party: null },
        { id: 'l-2', account: ref('3020', 'Opening balance equity'), branch_id: null, debit: '0.00', credit: '15000.00', description: null, party: null },
      ],
    },
    draft: {
      id: 'r-1', account: ref('1041', 'City Bank'), statement_date: '2026-11-30', statement_balance: '1300.00', status: 'draft', finished_by: null, finished_at: null,
      opening_balance: '500.00', cleared_balance: '500.00', difference: '800.00', can_undo: false,
      candidates: [
        line('l-1', '2026-11-10', 'JV-000011', '1000.00', '0.00', { source: { type: 'sale', id: 's-1', number: 'S-0001' } }),
        line('l-2', '2026-11-12', 'JV-000012', '0.00', '200.00'),
        line('l-3', '2026-11-20', 'JV-000013', '0.00', '50.00', { memo: null }),
      ],
    },
    finished: {
      id: 'r-2', account: ref('1041', 'City Bank'), statement_date: '2026-10-31', statement_balance: '500.00', status: 'finished', finished_by: 'Rahim Uddin', finished_at: '2026-11-01T10:00:00Z',
      opening_balance: '0.00', cleared_balance: '500.00', difference: '0.00', can_undo: true, candidates: [line('l-9', '2026-10-10', 'JV-000009', '500.00', '0.00', { ticked: true })],
    },
  }
  const get = (what, data) => () => (state.broken === what ? refuse({}, 500, 'SERVER_ERROR', 'Something went wrong.') : data())
  /** Kept in `sent`; refused while `wrong` is set, else answered with what is kept from now on. */
  const put = (to, keep = () => null) => [to, (_q, body) => {
    sent.push({ to, body })
    return state.wrong ? refuse(state.wrong) : envelope(keep(body))
  }]
  const answers = {
    'GET /accounting/accounts': get('accounts', () => envelope(saved.accounts)),
    'GET /accounting/journals': () => listed([]),
    'GET /accounting/journals/j-2': get('journal', () => envelope(journal('j-2', 'JV-000002', 'manual', { can_reverse: true }))),
    'GET /accounting/journals/j-3': () => envelope(journal('j-3', 'JV-000003', 'reversal', { reverses: { id: 'j-2', number: 'JV-000002' } })),
    'GET /accounting/journals/j-9': () => envelope(journal('j-9', 'JV-000009', 'manual')),
    'GET /accounting/opening-balances': get('opening', () => envelope(saved.opening)),
    'GET /accounting/reconciliations': get('reconciliations', () => envelope([saved.draft, saved.finished])),
    'GET /accounting/reconciliations/r-1': get('draft', () => envelope(saved.draft)),
    'GET /accounting/reconciliations/r-2': get('draft', () => envelope(saved.finished)),
    ...Object.fromEntries([
      put('POST /accounting/journals', () => journal('j-9', 'JV-000009', 'manual')),
      put('POST /accounting/journals/j-2/reverse', () => journal('j-3', 'JV-000003', 'reversal')),
      put('POST /accounting/opening-balances', () => journal('j-9', 'JV-000009', 'opening')),
      put('POST /accounting/transfers', () => journal('j-9', 'JV-000009', 'transfer')),
      put('POST /accounting/accounts', (body) => account(body.code, body.name, body.type ?? 'expense')),
      put('PATCH /accounting/accounts/a-1041', (body) => Object.assign(saved.accounts[2], body, { account_number: '******1234' })),
      put('PUT /accounting/reconciliations/r-1/lines', (body) => { for (const one of saved.draft.candidates) one.ticked = body.journal_line_ids.includes(one.id); return saved.draft }),
      put('PATCH /accounting/reconciliations/r-1', (body) => Object.assign(saved.draft, body)),
      put('POST /accounting/reconciliations/r-1/finish', () => Object.assign(saved.draft, { status: 'finished', finished_by: 'Nadia Karim', finished_at: '2026-12-01T10:00:00Z', cleared_balance: '1300.00', difference: '0.00', can_undo: true })),
      put('POST /accounting/reconciliations/r-2/undo', () => Object.assign(saved.finished, { status: 'draft', can_undo: false })),
      put('DELETE /accounting/reconciliations/r-1'),
    ]),
  }
  return { state, sent, saved, answers }
}
