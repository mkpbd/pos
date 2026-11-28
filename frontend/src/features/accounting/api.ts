import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, toPaginated, type Paginated } from '@/lib/api/client'
import { compareDecimal, isZeroDecimal, MONEY_PATTERN, subtractDecimal, sumDecimals } from '@/lib/money'

/**
 * ACC1 accounting (`/accounting/*`): chart of accounts, journals, the account ledger, opening
 * balances and the posting settings / status. The server computes every balance and total; the
 * only client arithmetic is the exact decimal balance check of a manual journal before saving.
 */

export type AccountType = 'asset' | 'liability' | 'equity' | 'income' | 'expense'

export const ACCOUNT_TYPES: Record<AccountType, string> = {
  asset: 'Asset',
  liability: 'Liability',
  equity: 'Equity',
  income: 'Income',
  expense: 'Expense',
}

export type Account = {
  id: string
  code: string
  name: string
  type: AccountType
  parent_id: string | null
  system_key: string | null
  /** Used by the automatic postings: renamed only, never retyped, deactivated or deleted. */
  is_system: boolean
  is_active: boolean
  /** On the account's normal side, as of the requested day. */
  balance: string | null
  /** Including sub-accounts. */
  total_balance?: string | null
  children?: Account[]
}

/** An account in tree order with its depth (0 = top level). */
export type AccountRow = Account & { depth: number }

type Ref = { id: string; number: string } | null

export type JournalSource = { type: string; id: string | null; number: string | null } | null

export type JournalKind = 'post' | 'reversal' | 'manual' | 'opening'

export const JOURNAL_KINDS: Record<JournalKind, string> = {
  post: 'Automatic',
  reversal: 'Reversal',
  manual: 'Manual',
  opening: 'Opening',
}

export type JournalLine = {
  id: string
  account: { id: string; code: string; name: string; type?: AccountType }
  branch_id: string | null
  debit: string
  credit: string
  description: string | null
  party: { type: 'customer' | 'supplier'; id: string; name: string | null } | null
}

/** A row of GET /accounting/journals. */
export type Journal = {
  id: string
  number: string
  date: string
  memo: string | null
  kind: JournalKind
  branch_id: string | null
  source: JournalSource
  reverses_journal_id: string | null
  reversed_by_number: string | null
  total: string
  created_at: string
}

/** GET /accounting/journals/{id}. */
export type JournalDetail = Journal & {
  reverses: Ref
  reversed_by: Ref
  can_reverse: boolean
  /** The recorder's name (null for automatic journals). */
  created_by: string | null
  lines: JournalLine[]
}

export type JournalsParams = {
  page: number
  date_from?: string
  date_to?: string
  source_type?: string
  account_id?: string
  search?: string
}

export type JournalLineInput = { account_id: string; debit?: string; credit?: string; description?: string | null }

export type JournalInput = { date: string; memo: string; branch_id?: string | null; lines: JournalLineInput[] }

export type LedgerLine = {
  id: string
  journal: { id: string; number: string; kind: JournalKind }
  date: string
  memo: string | null
  description: string | null
  source: JournalSource
  branch_id: string | null
  debit: string
  credit: string
  /** Running balance after this line, on the account's normal side. */
  balance: string
}

export type Ledger = {
  account: { id: string; code: string; name: string; type: AccountType; system_key: string | null }
  date_from: string
  date_to: string
  opening_balance: string
  lines: LedgerLine[]
  total_debit: string
  total_credit: string
  closing_balance: string
}

export type LedgerParams = { date_from: string; date_to: string; branch_id?: string }

export type AccountingSettings = {
  fiscal_year_start_month: number
  posting_enabled: boolean
  posted_from: string | null
  current_fiscal_year_start?: string
}

export type PostingFailure = {
  source_type: string
  source_id: string
  error: string
  attempts: number
  last_attempt_at: string | null
}

export type PostingStatus = { failures: PostingFailure[]; unposted_counts: Record<string, number>; posted_from?: string | null }

/** Source documents the poster knows, for filters and labels. */
export const SOURCE_TYPES: Record<string, string> = {
  sale: 'Sale',
  sale_cancellation: 'Sale cancellation',
  sale_return: 'Sale return',
  customer_payment: 'Customer payment',
  goods_receipt: 'Goods receipt',
  purchase_return: 'Purchase return',
  supplier_payment: 'Supplier payment',
  supplier_payment_void: 'Supplier payment void',
  supplier_refund: 'Supplier refund',
  supplier_refund_void: 'Supplier refund void',
  expense: 'Expense',
  expense_void: 'Expense void',
  stock_adjustment: 'Stock adjustment',
  stocktake: 'Stocktake',
}

export const sourceLabel = (type: string | null | undefined) => (type ? (SOURCE_TYPES[type] ?? type.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase())) : 'Manual')

/** Where a journal's source document opens in the SPA (list pages where there is no detail page), with its permission. */
export function sourceLink(type: string | null | undefined, id: string | null | undefined): { to: string; permission: string } | null {
  if (!type || !id) return null
  const at = encodeURIComponent(id)
  switch (type) {
    case 'sale':
    case 'sale_cancellation':
      return { to: `/sales/${at}`, permission: 'sales.view' }
    case 'sale_return':
      return { to: `/returns/${at}`, permission: 'returns.view' }
    case 'customer_payment':
      return { to: '/payments/customers', permission: 'payments.view' }
    case 'goods_receipt':
      return { to: `/purchasing/receipts/${at}`, permission: 'purchases.view' }
    case 'purchase_return':
      return { to: '/purchasing/returns', permission: 'purchases.view' }
    case 'supplier_payment':
    case 'supplier_payment_void':
      return { to: '/purchasing/payments', permission: 'purchases.view' }
    case 'supplier_refund':
    case 'supplier_refund_void':
      return { to: '/purchasing/supplier-refunds', permission: 'purchases.view' }
    case 'expense':
    case 'expense_void':
      return { to: '/expenses', permission: 'expenses.view' }
    case 'stock_adjustment':
      return { to: `/inventory/adjustments/${at}`, permission: 'inventory.view' }
    case 'stocktake':
      return { to: `/inventory/stocktakes/${at}`, permission: 'inventory.view' }
    default:
      return null
  }
}

/** The tree (nested `children`, or a flat list with `parent_id`) in display order: parents first, children by code. */
export function flattenAccounts(raw: Account[]): AccountRow[] {
  const nested = raw.some((a) => Array.isArray(a.children) && a.children.length > 0)
  const all: Account[] = []
  const collect = (list: Account[]) => list.forEach((a) => { all.push(a); if (a.children) collect(a.children) })
  if (nested) collect(raw)
  else all.push(...raw)

  const ids = new Set(all.map((a) => a.id))
  const byParent = new Map<string | null, Account[]>()
  for (const a of all) {
    const parent = a.parent_id && ids.has(a.parent_id) ? a.parent_id : null
    byParent.set(parent, [...(byParent.get(parent) ?? []), a])
  }
  const out: AccountRow[] = []
  const walk = (parent: string | null, depth: number) => {
    for (const a of (byParent.get(parent) ?? []).sort((x, y) => x.code.localeCompare(y.code))) {
      out.push({ ...a, depth })
      walk(a.id, depth + 1)
    }
  }
  walk(null, 0)
  return out
}

export type DraftLine = { accountId: string; debit: string; credit: string; description: string }

export const emptyDraftLine = (): DraftLine => ({ accountId: '', debit: '', credit: '', description: '' })

const amountOk = (v: string) => v.trim() === '' || MONEY_PATTERN.test(v.trim())
const positive = (v: string) => v.trim() !== '' && MONEY_PATTERN.test(v.trim()) && !isZeroDecimal(v)

/**
 * Exact (string-decimal) totals of a journal being typed and whether it may be saved: every
 * filled line has an account and exactly one amount above zero, there are at least two, and
 * debits equal credits. The server checks all of this again and stores what it computes.
 */
export function draftTotals(lines: DraftLine[]) {
  const filled = lines.filter((l) => l.accountId || l.debit.trim() || l.credit.trim())
  const debit = sumDecimals(filled.map((l) => (amountOk(l.debit) ? l.debit : '0')))
  const credit = sumDecimals(filled.map((l) => (amountOk(l.credit) ? l.credit : '0')))
  const difference = subtractDecimal(debit, credit, 2)
  const invalid = filled.some((l) => !l.accountId || !amountOk(l.debit) || !amountOk(l.credit) || positive(l.debit) === positive(l.credit))
  const balanced = compareDecimal(debit, credit) === 0
  return { filled, debit, credit, difference, invalid, balanced, ready: !invalid && filled.length >= 2 && balanced && !isZeroDecimal(debit) }
}

/** The request lines of a draft (filled lines only; one side each). */
export const draftInput = (lines: DraftLine[]): JournalLineInput[] =>
  lines
    .filter((l) => l.accountId)
    .map((l) => ({ account_id: l.accountId, ...(positive(l.debit) ? { debit: l.debit.trim() } : { credit: l.credit.trim() }), description: l.description.trim() || null }))

export const accountingKeys = {
  all: ['accounting'] as const,
  accounts: (params: { as_of?: string; branch_id?: string }) => ['accounting', 'accounts', params] as const,
  journals: (params: JournalsParams) => ['accounting', 'journals', params] as const,
  journal: (id: string) => ['accounting', 'journal', id] as const,
  ledger: (accountId: string, params: LedgerParams) => ['accounting', 'ledger', accountId, params] as const,
  settings: ['accounting', 'settings'] as const,
  postingStatus: ['accounting', 'posting-status'] as const,
}

export function useAccountsQuery(params: { as_of?: string; branch_id?: string } = {}) {
  return useQuery({
    queryKey: accountingKeys.accounts(params),
    queryFn: ({ signal }) => api.get<Account[]>('/accounting/accounts', { signal, query: params }).then((r) => flattenAccounts(r.data)),
    placeholderData: (previous) => previous,
  })
}

export function useJournalsQuery(params: JournalsParams) {
  return useQuery<Paginated<Journal>>({
    queryKey: accountingKeys.journals(params),
    queryFn: ({ signal }) => api.get<Journal[]>('/accounting/journals', { signal, query: params }).then(toPaginated),
    placeholderData: (previous) => previous,
  })
}

export function useJournalQuery(id: string) {
  return useQuery({
    queryKey: accountingKeys.journal(id),
    queryFn: ({ signal }) => api.get<JournalDetail>(`/accounting/journals/${encodeURIComponent(id)}`, { signal }).then((r) => r.data),
  })
}

export function useLedgerQuery(accountId: string | null, params: LedgerParams) {
  return useQuery({
    queryKey: accountingKeys.ledger(accountId ?? '', params),
    queryFn: ({ signal }) => api.get<Ledger>(`/accounting/ledger/${encodeURIComponent(accountId ?? '')}`, { signal, query: params }).then((r) => r.data),
    enabled: accountId !== null,
    placeholderData: (previous) => previous,
  })
}

export function useAccountingSettingsQuery() {
  return useQuery({
    queryKey: accountingKeys.settings,
    queryFn: ({ signal }) => api.get<AccountingSettings>('/accounting/settings', { signal }).then((r) => r.data),
  })
}

export function usePostingStatusQuery() {
  return useQuery({
    queryKey: accountingKeys.postingStatus,
    queryFn: ({ signal }) => api.get<PostingStatus>('/accounting/posting-status', { signal }).then((r) => r.data),
  })
}

/** Anything posted changes balances, journals and the ledger. */
function useInvalidateBooks() {
  const queryClient = useQueryClient()
  return () => void queryClient.invalidateQueries({ queryKey: accountingKeys.all })
}

export function useSaveAccountMutation() {
  const invalidate = useInvalidateBooks()
  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: Partial<Pick<Account, 'code' | 'name' | 'type' | 'parent_id' | 'is_active'>> }) =>
      (id ? api.patch<Account>(`/accounting/accounts/${encodeURIComponent(id)}`, input) : api.post<Account>('/accounting/accounts', input)).then((r) => r.data),
    onSuccess: invalidate,
  })
}

/** Idempotent: pass the same key when retrying the same journal. */
export function useCreateJournalMutation() {
  const invalidate = useInvalidateBooks()
  return useMutation({
    mutationFn: ({ input, idempotencyKey }: { input: JournalInput; idempotencyKey: string }) => api.post<JournalDetail>('/accounting/journals', input, { idempotencyKey }).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export function useReverseJournalMutation() {
  const invalidate = useInvalidateBooks()
  return useMutation({
    mutationFn: ({ id, date, idempotencyKey }: { id: string; date: string; idempotencyKey: string }) =>
      api.post<JournalDetail>(`/accounting/journals/${encodeURIComponent(id)}/reverse`, { date }, { idempotencyKey }).then((r) => r.data),
    onSuccess: invalidate,
  })
}

/** The opening journal in force for a branch (or the organization), or null. */
export function useCurrentOpeningQuery(branchId: string | null) {
  return useQuery({
    queryKey: [...accountingKeys.all, 'opening', branchId ?? 'org'] as const,
    queryFn: ({ signal }) => api.get<JournalDetail | null>('/accounting/opening-balances', { signal, query: { branch_id: branchId ?? undefined } }).then((r) => r.data),
  })
}

/** Only unused, non-system accounts without sub-accounts (the server checks). */
export function useDeleteAccountMutation() {
  const invalidate = useInvalidateBooks()
  return useMutation({
    mutationFn: (id: string) => api.delete(`/accounting/accounts/${encodeURIComponent(id)}`),
    onSuccess: invalidate,
  })
}

export function useOpeningBalancesMutation() {
  const invalidate = useInvalidateBooks()
  return useMutation({
    mutationFn: ({ input, idempotencyKey }: { input: { date: string; branch_id?: string | null; lines: JournalLineInput[] }; idempotencyKey: string }) =>
      api.post<JournalDetail | null>('/accounting/opening-balances', input, { idempotencyKey }).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export function useSaveAccountingSettingsMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: Partial<AccountingSettings>) => api.patch<AccountingSettings>('/accounting/settings', input).then((r) => r.data),
    onSuccess: (data) => {
      queryClient.setQueryData(accountingKeys.settings, data)
      void queryClient.invalidateQueries({ queryKey: accountingKeys.postingStatus })
    },
  })
}

export function useRepostMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: { from?: string; source_type?: string }) => api.post<unknown>('/accounting/repost', input).then((r) => r.data),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: accountingKeys.all }),
  })
}
