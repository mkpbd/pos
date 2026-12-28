import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import { setWindowDesigns } from '@/components/common/page-window-designs'
import type { BuilderPage } from '@/storefront/builder/types'
import { makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'
import { adminWindows } from './admin-windows'
import { isNeeded } from './define-page'
import { appPagesManifest } from './manifest'
import { appPage } from './registry'

/*
 * U8, accounting: the pages and windows that post to the ledger (a new journal, opening balances, a
 * bank reconciliation, an account, a transfer, a reversal). A design names, moves and styles their
 * pieces. Each design here also tries to hide all of them: everything still shows, works and sends
 * what it sent before.
 */

const PAGES = ['accounting.journals.new', 'accounting.opening-balances', 'accounting.reconciliations.reconciliation']
const WINDOWS = ['window.accounting.account', 'window.accounting.transfer', 'window.accounting.reverse-journal']

type Field = { id: string; label?: string; help?: string }
const partsOf = (page: string) => Object.keys(appPage(page)!.parts).filter((id) => id !== 'page')

/** Every field hidden; `of`: the words of some, and those first. */
const design = (page: string, of: Record<string, Field[]>, parts = partsOf(page)) =>
  ({
    document: { id: 'd', key: `app:${page}`, title: '', version: 1, source: 'published' },
    sections: [{ id: 's_1', type: 'section', props: {}, style: {}, columns: [{ id: 'c_1', width: { base: 100 }, elements: parts.map((id) => {
      const first = of[id] ?? []
      const rest = Object.keys(appPage(page)!.parts[id]!.fields ?? {}).filter((field) => !first.some((one) => one.id === field)).map((field) => ({ id: field }))
      return { id: `e_${id}`, type: 'app_part', props: { part: `${page}:${id}`, fields: [...first, ...rest].map((field) => ({ label: '', width: null, ...field, hidden: true })) }, style: {}, translations: {} }
    }) }] }],
    media: {},
    data: {},
  }) as unknown as BuilderPage

const signedIn = (page: string, permissions = ['accounting.view', 'accounting.manage']) => ok({ ...makeCurrentUser({ permissions }), app_designs: { [page]: 1 } })
const follows = (a: HTMLElement, b: HTMLElement) => expect(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
const account = (code: string, name: string, type: string, more = {}) => ({ id: `a-${code}`, code, name, type, parent_id: null, system_key: null, is_system: false, is_active: true, balance: '0.00', children: [], ...more })
const CHART = [
  account('1010', 'Cash in hand', 'asset', { system_key: 'cash', is_system: true, is_money: true }),
  account('1041', 'City Bank', 'asset', { is_money: true, bank_name: 'City Bank', account_number: '******1234' }),
  account('3020', 'Opening balance equity', 'equity', { system_key: 'opening_equity', is_system: true }),
  account('6011', 'Rent', 'expense'),
]
const JOURNAL = {
  id: 'j-2', number: 'JV-000002', date: '2026-12-01', document_date: null, memo: 'Correction', branch_id: null, source: null, kind: 'manual', total: '10.00', can_reverse: true, reverses: null, reversed_by: null, created_by: null,
  lines: [{ id: 'l-1', account: { id: 'a-1010', code: '1010', name: 'Cash in hand' }, branch_id: null, debit: '10.00', credit: '0.00', description: null, party: null }],
}
/** The number, the answer: kept in `sent` with its Idempotency-Key. */
type Sent = { body: unknown; key: string | null }
const keep = (sent: Sent[], reply: unknown, refuse?: () => Record<string, string[]> | undefined) => (init: RequestInit) => {
  sent.push({ body: init.body ? JSON.parse(String(init.body)) : null, key: new Headers(init.headers).get('Idempotency-Key') })
  const wrong = refuse?.()
  return wrong ? fail(422, 'VALIDATION_FAILED', 'The given data was invalid.', wrong) : ok(reply)
}
const pick = async (press: ReturnType<typeof userEvent.setup>, box: HTMLElement, option: string) => {
  await press.click(box)
  await press.click(await screen.findByRole('option', { name: option }))
}

beforeEach(() => {
  document.cookie = 'XSRF-TOKEN=t'
  setWindowDesigns(adminWindows)
})
afterEach(() => setWindowDesigns(null))

describe('the pieces of the accounting pages and windows that post', () => {
  it.each([...PAGES, ...WINDOWS])('%s: no part and nothing in one can be left out, for the server too', (id) => {
    const page = appPage(id)!
    const listed = appPagesManifest([page], routes)[id]!.parts
    for (const part of partsOf(id).filter((one) => !PAGES.includes(id) || (one !== 'header' && one !== 'tabs'))) {
      const definition = page.parts[part]!
      expect(definition.class, part).toBe('protected')
      expect(isNeeded(definition), part).toBe(true)
      expect(Object.entries(definition.fields ?? {}).filter(([, field]) => field.required !== true), part).toEqual([])
      expect(listed[part]!.required, part).toBe(true)
      expect(listed[part]!.fields.every((field) => field.required), part).toBe(true)
    }
    expect(listed.page!.required).toBe(false)
  })

  it('every button at the top of a reconciliation stays', () => {
    const { fields } = appPage('accounting.reconciliations.reconciliation')!.parts.header!
    for (const id of ['delete_draft', 'save', 'finish', 'undo']) expect(fields![id]!.required, id).toBe(true)
  })
})

describe('a design of the new journal', () => {
  const page = 'accounting.journals.new'
  function open(refuse?: () => Record<string, string[]> | undefined) {
    const sent: Sent[] = []
    mockApi({
      'GET /auth/me': signedIn(page),
      [`GET /app-designs/${page}`]: ok(design(page, {
        details: [{ id: 'memo', label: 'What happened', help: 'One line is enough' }],
        lines: [{ id: 'credit', label: 'Goes out' }, { id: 'debit', label: 'Comes in' }, { id: 'add_line', label: 'One more line' }],
        balance: [{ id: 'credits', label: 'Out' }],
        actions: [{ id: 'cancel' }, { id: 'post', label: 'Write it in the books' }],
      }, ['actions', 'balance', 'lines', 'details', 'required_note', 'tabs', 'header'])),
      'GET /accounting/accounts': ok(CHART),
      'POST /accounting/journals': keep(sent, { id: 'j-2', number: 'JV-000002' }, refuse),
      'GET /accounting/journals/j-2': ok(JOURNAL),
    })
    const { router } = renderRoutes(routes, '/accounting/journals/new')
    return { sent, router }
  }
  const fill = async (press: ReturnType<typeof userEvent.setup>) => {
    await press.type(await screen.findByLabelText('What happened'), 'Rent for December')
    await pick(press, screen.getByRole('combobox', { name: 'Account of line 1' }), '6011 Rent')
    await press.type(screen.getByLabelText('Debit of line 1'), '2500')
    await pick(press, screen.getByRole('combobox', { name: 'Account of line 2' }), '1010 Cash in hand')
    await press.type(screen.getByLabelText('Credit of line 2'), '2500')
  }

  it('has its words and its order; posts only when balanced, and the same as before', async () => {
    const press = userEvent.setup()
    const { sent, router } = open()
    const memo = await screen.findByLabelText('What happened')
    expect(memo).toHaveAccessibleDescription('One line is enough')
    follows(memo, screen.getByLabelText('Date'))
    expect(screen.getAllByRole('columnheader').map((head) => head.textContent)).toEqual(['Goes out', 'Comes in', 'Account', 'Description', 'Remove'])
    const post = screen.getByRole('button', { name: 'Write it in the books' })
    follows(post, memo)
    follows(screen.getByRole('link', { name: 'Cancel' }), post)
    expect(post).toBeDisabled()

    await fill(press)
    await press.type(screen.getByLabelText('Credit of line 2'), '.5')
    expect(screen.getByRole('status', { name: 'Journal balance' })).toHaveTextContent('Out of balance by 0.50')
    expect(post).toBeDisabled()
    await press.clear(screen.getByLabelText('Credit of line 2'))
    await press.type(screen.getByLabelText('Credit of line 2'), '2500')
    await press.clear(memo)
    // Why it is off is always said.
    expect(screen.getByTestId('journal-memo-needed')).toBeInTheDocument()
    await press.type(memo, 'Rent for December')
    await press.click(post)
    await waitFor(() => expect(router.state.location.pathname).toBe('/accounting/journals/j-2'))
    expect(sent).toHaveLength(1)
    expect(sent[0]!.key).toBeTruthy()
    expect(sent[0]!.body).toEqual({
      date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/), memo: 'Rent for December', branch_id: 'b-1',
      lines: [{ account_id: 'a-6011', debit: '2500', description: null }, { account_id: 'a-1010', credit: '2500', description: null }],
    })
  })

  it('what the server refuses is said beside the input, or below the lines', async () => {
    const press = userEvent.setup()
    const { sent } = open(() => ({ memo: ['Too short.'], lines: ['An account is not active.'] }))
    await fill(press)
    await press.click(screen.getByRole('button', { name: 'One more line' }))
    await press.click(screen.getByRole('button', { name: 'Remove line 3' }))
    await press.click(screen.getByRole('button', { name: 'Write it in the books' }))
    await waitFor(() => expect(screen.getByLabelText('What happened')).toHaveAccessibleDescription('Too short.'))
    expect(screen.getByText('An account is not active.')).toHaveAttribute('role', 'alert')
    expect(sent).toHaveLength(1)
  })
})

describe('a design of the opening balances', () => {
  const page = 'accounting.opening-balances'

  it('says which journal is in force and where the difference goes; posts the same as before', async () => {
    const press = userEvent.setup()
    const sent: Sent[] = []
    mockApi({
      'GET /auth/me': signedIn(page),
      [`GET /app-designs/${page}`]: ok(design(page, {
        in_force: [{ id: 'text', label: 'Never shown' }],
        details: [{ id: 'date', label: 'Books start on' }],
        lines: [{ id: 'debit', label: 'We have' }],
        actions: [{ id: 'post', label: 'Start the books' }],
      })),
      'GET /accounting/accounts': ok(CHART),
      'GET /accounting/opening-balances': ok({ ...JOURNAL, kind: 'opening', date: '2026-07-01' }),
      'POST /accounting/opening-balances': keep(sent, JOURNAL),
      'GET /accounting/journals/j-2': ok(JOURNAL),
    })
    const { router } = renderRoutes(routes, '/accounting/opening-balances')
    expect(await screen.findByLabelText('Books start on')).toHaveValue('2026-07-01')
    expect(screen.getByTestId('opening-current')).toHaveTextContent('In force: JV-000002 of 2026-07-01')
    expect(screen.queryByText('Never shown')).toBeNull()
    expect(screen.getAllByRole('columnheader').map((head) => head.textContent)).toEqual(['We have', 'Account', 'Type', 'Credit'])
    await press.clear(screen.getByLabelText('1010 debit'))
    await press.type(screen.getByLabelText('1010 debit'), '15000')
    expect(screen.getByTestId('opening-balancing')).toHaveTextContent('3020 Opening balance equity is credited BDT 15,000.00.')
    await press.click(screen.getByRole('button', { name: 'Start the books' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/accounting/journals/j-2'))
    expect(sent.map(({ body }) => body)).toEqual([{ date: '2026-07-01', branch_id: null, lines: [{ account_id: 'a-1010', debit: '15000', description: null }] }])
    expect(sent[0]!.key).toBeTruthy()
  })
})

describe('a design of a bank reconciliation', () => {
  const page = 'accounting.reconciliations.reconciliation'
  const line = (id: string, debit: string, credit: string) => ({ id, date: '2026-11-10', journal_id: `j-${id}`, journal_number: `JV-${id}`, memo: null, source: null, debit, credit, ticked: false })
  const DRAFT = {
    id: 'r-1', account: { id: 'a-1041', code: '1041', name: 'City Bank' }, statement_date: '2026-11-30', statement_balance: '1300.00', status: 'draft', finished_by: null, finished_at: null,
    opening_balance: '500.00', cleared_balance: '500.00', difference: '800.00', can_undo: false, candidates: [line('1', '1000.00', '0.00'), line('2', '0.00', '200.00')],
  }
  function open(rec: object, permissions?: string[]) {
    const sent: Sent[] = []
    mockApi({
      'GET /auth/me': signedIn(page, permissions),
      [`GET /app-designs/${page}`]: ok(design(page, {
        header: [{ id: 'finish', label: 'Close the month' }],
        figures: [{ id: 'difference', label: 'Still missing' }],
        ticking: [{ id: 'tick_none', label: 'Start over' }],
        lines: [{ id: 'money_out', label: 'Paid' }, { id: 'ticked' }],
      }, ['lines', 'ticking', 'statement', 'figures', 'status', 'back', 'tabs', 'header'])),
      'GET /accounting/accounts': ok(CHART),
      'GET /accounting/reconciliations': ok([rec]),
      'GET /accounting/reconciliations/r-1': ok(rec),
      'PUT /accounting/reconciliations/r-1/lines': keep(sent, rec),
      'POST /accounting/reconciliations/r-1/finish': keep(sent, rec),
    })
    renderRoutes(routes, '/accounting/reconciliations/r-1')
    return sent
  }

  it('lets the month be closed only at a difference of zero, and says why until then', async () => {
    const press = userEvent.setup()
    const sent = open(DRAFT)
    const finish = await screen.findByRole('button', { name: 'Close the month' })
    expect(finish).toBeDisabled()
    expect(screen.getByTestId('finish-blocked')).toHaveTextContent('The difference must be zero to finish.')
    expect(screen.getByRole('status', { name: 'Reconciliation figures' })).toHaveTextContent('Still missing BDT 800.00')
    for (const name of ['Delete draft', 'Save', 'Tick all', 'Start over', 'Update statement']) expect(screen.getByRole('button', { name })).toBeInTheDocument()
    expect(screen.getAllByRole('columnheader').map((head) => head.textContent)).toEqual(['Paid', 'Ticked', 'Date', 'Journal', 'Details', 'Money in'])
    for (const box of screen.getAllByRole('checkbox')) await press.click(box)
    expect(screen.getByTestId('rec-difference')).toHaveTextContent('BDT 0.00')
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument()
    await press.click(finish)
    await waitFor(() => expect(sent.map(({ body }) => body)).toEqual([{ journal_line_ids: ['1', '2'] }, {}]))
  })

  it('shows nothing to change to those who may only look', async () => {
    open(DRAFT, ['accounting.view'])
    expect(await screen.findByText('Still missing')).toBeInTheDocument()
    expect(screen.queryByRole('checkbox')).toBeNull()
    for (const name of ['Close the month', 'Delete draft', 'Save', 'Tick all', 'Update statement']) expect(screen.queryByRole('button', { name })).toBeNull()
  })
})

describe('designs of the accounting windows', () => {
  it('a transfer: named, moved, checked and sent as before', async () => {
    const press = userEvent.setup()
    const sent: Sent[] = []
    const id = 'window.accounting.transfer'
    mockApi({
      'GET /auth/me': signedIn(id),
      [`GET /app-designs/${id}`]: ok(design(id, {
        header: [{ id: 'title', label: 'Move money' }],
        form: [{ id: 'amount', label: 'How much', help: 'Without the fee' }, { id: 'to_account_id', label: 'Into' }],
        footer: [{ id: 'submit', label: 'Move it' }],
      })),
      'GET /accounting/accounts': ok(CHART),
      'POST /accounting/transfers': keep(sent, JOURNAL),
    })
    renderRoutes(routes, '/accounting')
    await press.click(await screen.findByRole('button', { name: 'Transfer money' }))
    const box = within(await screen.findByRole('dialog', { name: 'Move money' }))
    const amount = await box.findByLabelText('How much')
    expect(amount).toHaveAccessibleDescription('Without the fee')
    await press.click(box.getByRole('button', { name: 'Move it' }))
    expect(sent).toEqual([])
    expect(amount).toHaveAccessibleDescription(/above zero/)
    // A list without words of its own keeps the longer name it has for screen readers.
    await pick(press, box.getByRole('combobox', { name: 'From account' }), '1010 Cash in hand')
    await pick(press, box.getByRole('combobox', { name: 'Into' }), '1041 City Bank')
    await press.type(amount, '5000')
    await press.type(box.getByLabelText('Memo'), 'Deposit')
    await press.click(box.getByRole('button', { name: 'Move it' }))
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]).toEqual({ key: expect.any(String), body: { date: expect.any(String), from_account_id: 'a-1010', to_account_id: 'a-1041', amount: '5000', branch_id: 'b-1', memo: 'Deposit' } })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('an account: its title says which; the hidden number stays hidden and is not sent', async () => {
    const press = userEvent.setup()
    const sent: Sent[] = []
    const id = 'window.accounting.account'
    mockApi({
      'GET /auth/me': signedIn(id),
      [`GET /app-designs/${id}`]: ok(design(id, { header: [{ id: 'title', label: 'Never shown' }], form: [{ id: 'name', label: 'We call it' }, { id: 'account_number', label: 'Number at the bank' }] })),
      'GET /accounting/accounts': ok(CHART),
      'PATCH /accounting/accounts/a-1041': keep(sent, CHART[1]),
    })
    renderRoutes(routes, '/accounting')
    await press.click(await screen.findByRole('button', { name: 'Edit 1041 City Bank' }))
    const box = within(await screen.findByRole('dialog', { name: 'Edit 1041 City Bank' }))
    const name = await box.findByLabelText('We call it')
    expect(box.getByLabelText('Number at the bank')).toHaveAccessibleDescription('Now ******1234; leave blank to keep it.')
    expect(box.getByRole('switch', { name: /^Money account/ })).toBeChecked()
    await press.clear(name)
    await press.type(name, 'City Bank Gulshan')
    await press.click(box.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]!.body).toMatchObject({ code: '1041', name: 'City Bank Gulshan', is_money: true, bank_name: 'City Bank' })
    expect(sent[0]!.body).not.toHaveProperty('account_number')
  })

  it('on the editor canvas the windows stand open with their inputs, before anyone presses a button', async () => {
    for (const [id, at, input] of [['window.accounting.account', '/accounting', 'Code'], ['window.accounting.transfer', '/accounting', 'Amount'], ['window.accounting.reverse-journal', '/accounting/journals/j-2', 'Reversal date']] as const) {
      setWindowDesigns({ open: (one) => one === id, draw: (_, content) => content })
      mockApi({ 'GET /auth/me': ok(makeCurrentUser({ permissions: ['accounting.view', 'accounting.manage'] })), 'GET /accounting/accounts': ok(CHART), 'GET /accounting/journals/j-2': ok(JOURNAL) })
      const { unmount } = renderRoutes(routes, at)
      expect(await within(await screen.findByRole('dialog')).findByLabelText(new RegExp(`^${input}`))).toBeInTheDocument()
      unmount()
    }
  })

  it('a reversal the server refuses for its date says so at the date', async () => {
    const press = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(makeCurrentUser({ permissions: ['accounting.view', 'accounting.manage'] })),
      'GET /accounting/journals/j-2': ok(JOURNAL),
      'POST /accounting/journals/j-2/reverse': () => fail(422, 'VALIDATION_FAILED', 'The given data was invalid.', { date: ['Not in the future.'] }),
    })
    renderRoutes(routes, '/accounting/journals/j-2')
    await press.click(await screen.findByRole('button', { name: 'Reverse' }))
    await press.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Reverse' }))
    await waitFor(() => expect(screen.getByLabelText('Reversal date')).toHaveAccessibleDescription('Not in the future.'))
    // Opened again it starts clean.
    await press.click(screen.getByRole('button', { name: 'Keep' }))
    await press.click(await screen.findByRole('button', { name: 'Reverse' }))
    expect(await screen.findByLabelText('Reversal date')).not.toHaveAccessibleDescription()
  })

  it('a reversal: its title says which journal, its text and its button stay', async () => {
    const press = userEvent.setup()
    const sent: Sent[] = []
    const id = 'window.accounting.reverse-journal'
    mockApi({
      'GET /auth/me': signedIn(id),
      [`GET /app-designs/${id}`]: ok(design(id, { form: [{ id: 'date', label: 'Reverse on', help: 'Not in a locked month' }], footer: [{ id: 'cancel', label: 'Leave it' }] })),
      'GET /accounting/journals/j-2': ok(JOURNAL),
      'POST /accounting/journals/j-2/reverse': keep(sent, { ...JOURNAL, id: 'j-3', number: 'JV-000003' }),
      'GET /accounting/journals/j-3': ok({ ...JOURNAL, id: 'j-3', number: 'JV-000003' }),
    })
    const { router } = renderRoutes(routes, '/accounting/journals/j-2')
    await press.click(await screen.findByRole('button', { name: 'Reverse' }))
    const box = within(await screen.findByRole('dialog', { name: 'Reverse JV-000002?' }))
    expect(await box.findByLabelText('Reverse on')).toHaveAccessibleDescription('Not in a locked month')
    expect(box.getByText(/every debit and credit swapped/)).toBeInTheDocument()
    expect(box.getByRole('button', { name: 'Leave it' })).toBeInTheDocument()
    await press.click(box.getByRole('button', { name: 'Reverse' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/accounting/journals/j-3'))
    expect(sent).toEqual([{ key: expect.any(String), body: { date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) } }])
  })
})
