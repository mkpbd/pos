import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { routes } from '@/app/routes'
import type { Account } from '@/features/accounting/api'
import { bn } from '@/i18n/bn'
import { resetAdminLocale, setAdminLocale } from '@/i18n/runtime'
import { useSessionStore } from '@/stores/session-store'
import { englishLeftovers, screenText } from '@/test/english-leftovers'
import { makeCurrentUser } from '@/test/fixtures'
import { fail, mockApi, ok, renderRoutes } from '@/test/utils'

/** BN3a: the chart of accounts and its account form in Bangla; system accounts by key, user accounts as typed. */

const accountant = () => makeCurrentUser({ permissions: ['accounting.manage', 'accounting.view', 'branches.view'] })
const account = (code: string, name: string, type: Account['type'], extra: Partial<Account> = {}): Account => ({
  id: `a-${code}`, code, name, type, parent_id: null, system_key: null, is_system: false, is_active: true, balance: '0.00', children: [], ...extra,
})
const CHART: Account[] = [
  account('1010', 'Cash in hand', 'asset', { system_key: 'cash', is_system: true, is_money: true, balance: '15000.00', total_balance: '15000.00' }),
  // A renamed system account keeps its name.
  account('2010', 'Supplier ledger', 'liability', { system_key: 'payables', is_system: true, balance: '4000.00', total_balance: '4000.00' }),
  account('6010', 'Operating expenses', 'expense', { system_key: 'expenses', is_system: true, total_balance: '2500.00', children: [account('6011', 'Shop rent', 'expense', { parent_id: 'a-6010', balance: '2500.00' })] }),
]

beforeEach(() => useSessionStore.setState({ activeBranchId: 'b-1' }))
afterEach(() => resetAdminLocale())

describe('Accounting in Bangla (BN3a)', () => {
  it('shows the chart of accounts in Bangla and a refused change from the server in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(accountant()),
      'GET /accounting/accounts': ok(CHART),
      'PATCH /accounting/accounts/a-1010': fail(422, 'ACCOUNT_SYSTEM', 'A system account cannot change its type.'),
    })
    renderRoutes(routes, '/accounting')

    expect(await screen.findByRole('heading', { name: 'হিসাব' })).toBeInTheDocument()
    const cash = await screen.findByTestId('account-1010')
    expect(cash).toHaveTextContent('হাতে নগদ')
    expect(cash).toHaveTextContent('৳15,000.00')
    expect(within(cash).getByText('সিস্টেম')).toBeInTheDocument()
    expect(screen.getByTestId('account-6010')).toHaveTextContent('পরিচালন খরচ')
    // Data stays as entered: a renamed system account and a user's account.
    expect(screen.getByTestId('account-2010')).toHaveTextContent('Supplier ledger')
    expect(screen.getByTestId('account-6011')).toHaveTextContent('Shop rent')
    expect(screen.getByRole('link', { name: 'ট্রায়াল ব্যালান্স' })).toHaveAttribute('href', '/reports/trial_balance')
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])

    await user.click(screen.getByRole('button', { name: '1010 হাতে নগদ বদলান' }))
    const dialog = await screen.findByRole('dialog', { name: '1010 হাতে নগদ বদলান' })
    expect(englishLeftovers(screenText(dialog))).toEqual([])
    await user.click(within(dialog).getByRole('button', { name: 'সেভ করুন' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(bn['errors.ACCOUNT_SYSTEM'])
  })

  it('shows journals, a journal and the settings in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    const journal = {
      id: 'j-1', number: 'JV-000001', date: '2026-11-28', memo: 'Shop rent', kind: 'manual', branch_id: null, source: { type: 'sale', id: 's-1', number: 'S-0001' },
      reverses_journal_id: null, reversed_by_number: null, total: '2500.00', created_at: '2026-11-28T10:00:00Z',
    }
    mockApi({
      'GET /auth/me': ok(accountant()),
      'GET /accounting/accounts': ok(CHART),
      'GET /accounting/journals': ok([journal], { pagination: { current_page: 1, per_page: 25, total: 1, last_page: 1 } }),
      'GET /accounting/journals/j-1': ok({
        ...journal, reverses: null, reversed_by: null, can_reverse: true, created_by: null,
        lines: [
          { id: 'l-1', account: { id: 'a-6011', code: '6011', name: 'Shop rent' }, branch_id: null, debit: '2500.00', credit: '0.00', description: null, party: null },
          { id: 'l-2', account: { id: 'a-1010', code: '1010', name: 'Cash in hand' }, branch_id: null, debit: '0.00', credit: '2500.00', description: null, party: null },
        ],
      }),
      'GET /accounting/settings': ok({ fiscal_year_start_month: 7, posting_enabled: true, posted_from: '2026-07-01', current_fiscal_year_start: '2026-07-01', locked_through: '2026-10-31' }),
      'GET /accounting/posting-status': ok({ failures: [], unposted_counts: { sale: 2 } }),
    })
    renderRoutes(routes, '/accounting/journals')

    const row = (await screen.findByRole('link', { name: 'JV-000001' })).closest('tr') as HTMLElement
    expect(row).toHaveTextContent('বিক্রি S-0001')
    expect(row).toHaveTextContent('হাতে লেখা')
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])

    await user.click(screen.getByRole('link', { name: 'JV-000001' }))
    const lines = await screen.findByRole('table', { name: 'জার্নালের লাইন' })
    expect(lines).toHaveTextContent('1010 হাতে নগদ')
    expect(screen.getByText('স্বয়ংক্রিয় পোস্টিং')).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])

    await user.click(screen.getByRole('link', { name: 'সেটিংস' }))
    expect(await screen.findByTestId('locked-through')).toHaveTextContent('2026-10-31')
    expect(screen.getByTestId('unposted-counts')).toHaveTextContent('বিক্রি: 2টি পোস্ট হয়নি')
    expect(screen.getByRole('combobox', { name: 'অর্থবছর শুরু হয়' })).toHaveTextContent('জুলাই')
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])
  })

  it('shows the transfer dialog and the reconciliation list in Bangla', async () => {
    await setAdminLocale('bn')
    const user = userEvent.setup()
    mockApi({
      'GET /auth/me': ok(accountant()),
      'GET /accounting/accounts': ok(CHART),
      'GET /accounting/reconciliations': ok([]),
    })
    renderRoutes(routes, '/accounting/reconciliations')

    expect(await screen.findByTestId('reconcile-1010')).toHaveTextContent('হাতে নগদ')
    expect(screen.getByTestId('reconcile-1010')).toHaveTextContent('কখনো নয়')
    expect(screen.getByRole('button', { name: 'শুরু করুন' })).toBeInTheDocument()
    expect(englishLeftovers(screenText(screen.getByRole('main')))).toEqual([])

    await user.click(screen.getByRole('link', { name: 'হিসাবের তালিকা' }))
    await user.click(await screen.findByRole('button', { name: /টাকা ট্রান্সফার/ }))
    const dialog = await screen.findByRole('dialog', { name: 'টাকা ট্রান্সফার' })
    await user.click(within(dialog).getByRole('button', { name: 'ট্রান্সফার করুন' }))
    expect(await within(dialog).findByText('যে হিসাব থেকে টাকা যাবে তা বাছুন।')).toBeInTheDocument()
    expect(englishLeftovers(screenText(dialog))).toEqual([])
  })
})
