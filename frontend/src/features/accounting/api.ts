import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { errorMessage } from '@/i18n/api-errors'
import type { AdminMessageKey } from '@/i18n/types'
import { currentI18n, translate } from '@/i18n/use-i18n'
import { api, ApiError, toPaginated, type Paginated } from '@/lib/api/client'
import { fieldErrorMap } from '@/lib/forms'
import { downloadFile } from '@/lib/api/download'
import { addDecimal, compareDecimal, isZeroDecimal, MONEY_PATTERN, subtractDecimal, sumDecimals } from '@/lib/money'

/**
 * ACC1 accounting (`/accounting/*`): chart of accounts, journals, the account ledger, opening
 * balances and the posting settings / status. The server computes every balance and total; the
 * only client arithmetic is the exact decimal balance check of a manual journal before saving.
 */

export type AccountType = 'asset' | 'liability' | 'equity' | 'income' | 'expense'

/** BN3a: labels read in the current language (`<prefix>.<key>`), enumerable like a plain record. */
function labels<K extends string>(prefix: string, keys: readonly K[]): Record<K, string> {
  const out = {} as Record<K, string>
  for (const key of keys) Object.defineProperty(out, key, { enumerable: true, get: () => translate(`${prefix}.${key}` as AdminMessageKey) })
  return out
}

export const ACCOUNT_TYPES: Record<AccountType, string> = labels('accounting.type', ['asset', 'liability', 'equity', 'income', 'expense'])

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
  /** ACC2: holds money (cash, card, mobile, bank…): transfers and reconciliation. Asset accounts only. */
  is_money?: boolean
  bank_name?: string | null
  /** Masked by the server except the last 4 digits. */
  account_number?: string | null
  bank_branch?: string | null
  /** ACC3b: the statement head chosen for a top-level account (null = its type's default). */
  statement_group?: StatementGroup | null
  /** ACC3b: the head it is reported under (inherited from its top-level account). */
  effective_statement_group?: StatementGroup
}

export type AccountInput = Partial<Pick<Account, 'code' | 'name' | 'type' | 'parent_id' | 'is_active' | 'is_money' | 'bank_name' | 'account_number' | 'bank_branch' | 'statement_group'>>

/** ACC3b: the heads of the financial statements; the first of each type is its default. */
export const STATEMENT_GROUPS_BY_TYPE = {
  asset: ['current_assets', 'non_current_assets'],
  liability: ['current_liabilities', 'non_current_liabilities'],
  equity: ['equity'],
  income: ['revenue', 'other_income'],
  expense: ['operating_expenses', 'cost_of_sales', 'other_expenses'],
} as const satisfies Record<AccountType, readonly string[]>

export type StatementGroup = (typeof STATEMENT_GROUPS_BY_TYPE)[AccountType][number]

/** An account in tree order with its depth (0 = top level). */
export type AccountRow = Account & { depth: number }

type Ref = { id: string; number: string } | null

export type JournalSource = { type: string; id: string | null; number: string | null } | null

export type JournalKind = 'post' | 'reversal' | 'manual' | 'opening'

export const JOURNAL_KINDS: Record<JournalKind, string> = labels('accounting.kind', ['post', 'reversal', 'manual', 'opening'])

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
  /** ACC2: the source document's own date when the period lock moved the journal to the first open day. */
  document_date?: string | null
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
  branch_id?: string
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
  /** ACC2: ticked off in a finished bank reconciliation. */
  reconciled?: boolean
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
  /** ACC2 period lock: no manual journal on or before this day. */
  locked_through?: string | null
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
export const SOURCE_TYPES: Record<string, string> = labels('accounting.source', [
  'sale', 'sale_cancellation', 'sale_return', 'customer_payment', 'customer_payment_void', 'goods_receipt', 'purchase_return', 'supplier_payment', 'supplier_payment_void',
  'supplier_refund', 'supplier_refund_void', 'expense', 'expense_void', 'stock_adjustment', 'stocktake', 'web_order', 'web_order_payment',
  'web_order_refund', 'web_order_return', 'web_order_cancellation', 'cod_remittance', 'landed_cost_voucher', 'store_credit_top_up',
  'store_credit_withdrawal', 'store_credit_adjustment', 'gift_card_sale', 'gift_card_issue', 'gift_card_void', 'cash_in', 'cash_out', 'register_close',
])

export const sourceLabel = (type: string | null | undefined) => (type ? (SOURCE_TYPES[type] ?? type.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase())) : translate('accounting.kind.manual'))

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
    case 'customer_payment_void':
      return { to: '/payments/customers', permission: 'payments.view' }
    case 'goods_receipt':
      return { to: `/purchasing/receipts/${at}`, permission: 'purchases.view' }
    case 'purchase_return':
      return { to: `/purchasing/returns/${at}`, permission: 'purchases.view' }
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
    case 'web_order':
    case 'web_order_cancellation':
      return { to: `/web-orders/${at}`, permission: 'web_orders.view' }
    case 'web_order_payment':
    case 'web_order_refund':
      return { to: '/web-orders', permission: 'web_orders.view' }
    case 'web_order_return':
      return { to: `/web-returns/${at}`, permission: 'web_orders.view' }
    case 'cod_remittance':
      return { to: `/cod-remittances/${at}`, permission: 'web_orders.remit' }
    case 'landed_cost_voucher':
      return { to: `/purchasing/landed-costs/${at}`, permission: 'purchases.view' }
    case 'store_credit_top_up':
    case 'store_credit_withdrawal':
    case 'store_credit_adjustment':
      return { to: '/customers', permission: 'customers.view' }
    case 'gift_card_sale':
    case 'gift_card_issue':
    case 'gift_card_void':
      return { to: '/gift-cards', permission: 'gift_cards.view' }
    // A cash movement's source is its payments-ledger row: the sessions list.
    case 'cash_in':
    case 'cash_out':
      return { to: '/cash-registers/sessions', permission: 'cash_registers.view' }
    case 'register_close':
      return { to: `/cash-registers/sessions/${at}`, permission: 'cash_registers.view' }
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
  reconciliations: (accountId?: string) => ['accounting', 'reconciliations', accountId ?? 'all'] as const,
  reconciliation: (id: string) => ['accounting', 'reconciliation', id] as const,
  mappings: ['accounting', 'mappings'] as const,
  statement: (statement: StatementKind, params: StatementParams) => ['accounting', 'statement', statement, params] as const,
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

/** ACC3a: a posting purpose of Settings → Account mapping. */
export type MappingPurpose = {
  /** A system key (`sales`, `cash`…) or `expense_category:<uuid>`. */
  purpose: string
  type: AccountType
  /** Money purposes take money accounts and may differ per branch. */
  money: boolean
  /** The expense category's name (null for system purposes). */
  name: string | null
  is_active: boolean
  /** Where the purpose posts when unmapped (null: an expense category's account, made on first posting). */
  default_account_id: string | null
  /** WAL1: a mobile wallet's purpose posts to this purpose (`mobile`) until mapped; absent from older servers. */
  fallback?: string | null
}

export type AccountMapping = { purpose: string; branch_id: string | null; account_id: string }

export type AccountMappings = { purposes: MappingPurpose[]; mappings: AccountMapping[] }

export function useAccountMappingsQuery() {
  return useQuery({
    queryKey: accountingKeys.mappings,
    queryFn: ({ signal }) => api.get<AccountMappings>('/accounting/mappings', { signal }).then((r) => r.data),
  })
}

/** Replaces every mapping (an empty list: every purpose on its default account). */
export function useSaveAccountMappingsMutation() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (mappings: AccountMapping[]) => api.put<AccountMappings>('/accounting/mappings', { mappings }).then((r) => r.data),
    onSuccess: (data) => queryClient.setQueryData(accountingKeys.mappings, data),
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
    mutationFn: ({ id, input }: { id?: string; input: AccountInput }) =>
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

// ---------------------------------------------------------------------------------------------
// ACC2: money accounts, transfers, bank reconciliation, the period lock and the books export.
// ---------------------------------------------------------------------------------------------

/**
 * Form errors of a failed books write: a 422 PERIOD_LOCKED becomes a readable message under
 * `form`; anything else as fieldErrorMap.
 */
export function bookErrors(error: unknown): Record<string, string> {
  if (error instanceof ApiError && error.code === 'PERIOD_LOCKED') {
    const through = [error.details.locked_through, error.details.lock_date, error.details.date].find((v) => typeof v === 'string')
    return { form: through ? translate('accounting.error.lockedThrough', { date: through }) : translate('accounting.error.locked') }
  }
  // ACCOUNT_INACTIVE is also the code of a deactivated user: here it is a ledger account.
  if (error instanceof ApiError && error.code === 'ACCOUNT_INACTIVE' && currentI18n().locale !== 'en') return { form: translate('accounting.error.accountInactive') }
  return fieldErrorMap(error)
}

export type TransferInput = {
  date: string
  from_account_id: string
  to_account_id: string
  amount: string
  branch_id?: string | null
  memo: string
  fee_amount?: string
  fee_account_id?: string
}

export type TransferDraft = { date: string; fromId: string; toId: string; amount: string; branchId: string | null; memo: string; feeAmount: string; feeAccountId: string }

/** Client checks of a transfer before sending (the server checks again): keys are the request fields. */
export function transferErrors(d: TransferDraft): Record<string, string> {
  const errors: Record<string, string> = {}
  if (!d.date) errors.date = translate('accounting.transfer.error.date')
  if (!d.fromId) errors.from_account_id = translate('accounting.transfer.error.from')
  if (!d.toId) errors.to_account_id = translate('accounting.transfer.error.to')
  else if (d.toId === d.fromId) errors.to_account_id = translate('accounting.transfer.error.same')
  if (!positive(d.amount)) errors.amount = translate('accounting.transfer.error.amount')
  if (!d.memo.trim()) errors.memo = translate('accounting.transfer.error.memo')
  if (d.feeAmount.trim()) {
    if (!positive(d.feeAmount)) errors.fee_amount = translate('accounting.transfer.error.fee')
    else if (!d.feeAccountId) errors.fee_account_id = translate('accounting.transfer.error.feeAccount')
  }
  return errors
}

export const transferInput = (d: TransferDraft): TransferInput => ({
  date: d.date,
  from_account_id: d.fromId,
  to_account_id: d.toId,
  amount: d.amount.trim(),
  branch_id: d.branchId,
  memo: d.memo.trim(),
  ...(d.feeAmount.trim() ? { fee_amount: d.feeAmount.trim(), fee_account_id: d.feeAccountId } : {}),
})

/** Idempotent: pass the same key when retrying the same transfer. */
export function useTransferMutation() {
  const invalidate = useInvalidateBooks()
  return useMutation({
    mutationFn: ({ input, idempotencyKey }: { input: TransferInput; idempotencyKey: string }) => api.post<JournalDetail>('/accounting/transfers', input, { idempotencyKey }).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export type Reconciliation = {
  id: string
  account: { id: string; code: string; name: string }
  statement_date: string
  statement_balance: string
  status: 'draft' | 'finished'
  /** The finisher's name. */
  finished_by: string | null
  finished_at: string | null
  created_at?: string
}

/** An unreconciled journal line of the account (or, once finished, a line it reconciled). */
export type ReconciliationCandidate = {
  id: string
  date: string
  journal_id: string
  journal_number: string
  memo: string | null
  source: JournalSource
  debit: string
  credit: string
  ticked: boolean
}

export type ReconciliationDetail = Reconciliation & {
  opening_balance: string
  candidates: ReconciliationCandidate[]
  cleared_balance: string
  difference: string
  /** Finished and the account's latest finished one. */
  can_undo: boolean
}

/** The ACC2 reconciliation refusals as sentences (else the server's message). */
export function reconcileErrorText(error: unknown): string {
  if (!(error instanceof ApiError)) return translate('common.error.generic')
  switch (error.code) {
    case 'RECONCILIATION_FINISHED':
    case 'RECONCILIATION_NOT_LATEST':
    case 'RECONCILIATION_NOT_FINISHED':
    case 'RECONCILIATION_OPEN':
    case 'RECONCILIATION_NOT_BALANCED':
      return translate(`accounting.reconcile.error.${error.code as 'RECONCILIATION_FINISHED' | 'RECONCILIATION_NOT_LATEST' | 'RECONCILIATION_NOT_FINISHED' | 'RECONCILIATION_OPEN' | 'RECONCILIATION_NOT_BALANCED'}`)
  }
  if (error.status === 403) return translate('accounting.reconcile.error.allBranches')
  return errorMessage(error)
}

/**
 * Cleared balance (opening + ticked lines, debit − credit: money accounts are assets) and the
 * difference to the statement, exactly — the live figures while ticking. The server recomputes
 * them on save and refuses Finish unless the difference is zero.
 */
export function reconcileFigures(opening: string, statement: string, lines: Pick<ReconciliationCandidate, 'id' | 'debit' | 'credit'>[], ticked: ReadonlySet<string>) {
  const net = lines.filter((l) => ticked.has(l.id)).map((l) => subtractDecimal(l.debit, l.credit, 2))
  const cleared = addDecimal(opening, sumDecimals(net), 2)
  const difference = subtractDecimal(statement, cleared, 2)
  return { cleared, difference, balanced: isZeroDecimal(difference) }
}

/** The latest finished reconciliation of an account in a list. */
export function latestFinished(list: Reconciliation[], accountId: string): Reconciliation | null {
  const finished = list.filter((r) => r.account.id === accountId && r.status === 'finished')
  finished.sort((a, b) => b.statement_date.localeCompare(a.statement_date) || (b.finished_at ?? '').localeCompare(a.finished_at ?? ''))
  return finished[0] ?? null
}

export function useReconciliationsQuery(accountId?: string) {
  return useQuery({
    queryKey: accountingKeys.reconciliations(accountId),
    // Paginated, latest statement first: the first (largest) page holds each account's latest ones.
    queryFn: ({ signal }) => api.get<Reconciliation[]>('/accounting/reconciliations', { signal, query: { account_id: accountId, per_page: 100 } }).then((r) => r.data),
  })
}

export function useReconciliationQuery(id: string) {
  return useQuery({
    queryKey: accountingKeys.reconciliation(id),
    queryFn: ({ signal }) => api.get<ReconciliationDetail>(`/accounting/reconciliations/${encodeURIComponent(id)}`, { signal }).then((r) => r.data),
  })
}

export function useStartReconciliationMutation() {
  const invalidate = useInvalidateBooks()
  return useMutation({
    mutationFn: (input: { account_id: string; statement_date: string; statement_balance: string }) => api.post<Reconciliation>('/accounting/reconciliations', input).then((r) => r.data),
    onSuccess: invalidate,
  })
}

const reconciliationPath = (id: string, action = '') => `/accounting/reconciliations/${encodeURIComponent(id)}${action}`

export function useSaveReconciliationLinesMutation() {
  const invalidate = useInvalidateBooks()
  return useMutation({
    mutationFn: ({ id, journalLineIds }: { id: string; journalLineIds: string[] }) => api.put<ReconciliationDetail>(reconciliationPath(id, '/lines'), { journal_line_ids: journalLineIds }).then((r) => r.data),
    onSuccess: invalidate,
  })
}

export function useUpdateReconciliationMutation() {
  const invalidate = useInvalidateBooks()
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: { statement_date?: string; statement_balance?: string } }) => api.patch<ReconciliationDetail>(reconciliationPath(id), input).then((r) => r.data),
    onSuccess: invalidate,
  })
}

/** finish | undo (the latest finished one only) | delete (a draft only). */
export function useReconciliationActionMutation() {
  const invalidate = useInvalidateBooks()
  return useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'finish' | 'undo' | 'delete' }) =>
      (action === 'delete' ? api.delete(reconciliationPath(id)) : api.post<unknown>(reconciliationPath(id, `/${action}`), {})).then(() => undefined),
    onSuccess: invalidate,
  })
}

export type BookExportFormat = 'tally' | 'quickbooks' | 'csv'

export const BOOK_EXPORTS: { format: BookExportFormat; label: string; ext: string }[] = [
  { format: 'tally', label: 'Tally XML', ext: 'xml' },
  { format: 'quickbooks', label: 'QuickBooks CSV', ext: 'csv' },
  { format: 'csv', label: 'CSV', ext: 'csv' },
]

/** GET /accounting/export — the journals of the range as a file, saved by the browser. */
export function exportBooks(format: BookExportFormat, query: { date_from: string; date_to: string; branch_id?: string }, signal?: AbortSignal) {
  const ext = BOOK_EXPORTS.find((f) => f.format === format)?.ext ?? 'csv'
  return downloadFile('/accounting/export', { query: { format, ...query }, signal, fallbackFilename: `books-${format}-${query.date_from}-${query.date_to}.${ext}` })
}

/** ACC3b/c: Financial reports (`GET /accounting/statements/{statement}`). */
export type StatementKind = 'financial_position' | 'profit_and_loss' | 'cash_flow' | 'trial_balance' | 'general_ledger' | 'day_book'

/** The statements laid out as amount rows with a comparison column. */
export type AmountStatementKind = 'financial_position' | 'profit_and_loss' | 'cash_flow'

/** Which comparisons each statement offers (none: no comparison column). */
export const STATEMENT_COMPARES: Record<StatementKind, readonly StatementCompare[]> = {
  financial_position: ['none', 'previous_year', 'custom'],
  profit_and_loss: ['none', 'previous_year', 'previous_period', 'custom'],
  cash_flow: ['none', 'previous_year', 'previous_period', 'custom'],
  trial_balance: [],
  general_ledger: [],
  day_book: [],
}

export type StatementCompare = 'none' | 'previous_year' | 'previous_period' | 'custom'

export type StatementParams = {
  as_of?: string
  date_from?: string
  date_to?: string
  compare?: StatementCompare
  compare_as_of?: string
  compare_from?: string
  compare_to?: string
  branch_id?: string
  /** General ledger: one account with its sub-accounts. */
  account_id?: string
}

export type StatementLevel = 'summary' | 'standard' | 'detailed'

export type StatementRowKind = 'section' | 'head' | 'account' | 'line' | 'head_total' | 'total' | 'result' | 'grand_total'

export type StatementRow = {
  key: string
  kind: StatementRowKind
  /** A head / total key (`current_assets`, `net_profit`…) to translate; null on account rows. */
  label_key: string | null
  /** English label from the server (accounts: their name). */
  label: string
  depth: number
  account: { id: string; code: string; name: string; system_key: string | null } | null
  amount: string | null
  compare_amount: string | null
  change: string | null
  /** One decimal; null without a comparison or when the comparison is zero. */
  change_percent: string | null
}

export type StatementCheck =
  | { key: 'balanced'; ok: boolean; difference: string }
  | { key: 'wrong_side'; ok: boolean; count: number; accounts: { id: string; code: string; name: string; system_key: string | null; amount: string }[] }
  | { key: 'suspense'; ok: boolean; amount: string; account_id: string | null }
  | { key: 'unposted'; ok: boolean; count: number }
  | { key: 'posting_enabled'; ok: boolean }

export type StatementPeriod = { as_of?: string; date_from?: string; date_to?: string }

export type StatementLetterhead = {
  name: string
  legal_name: string | null
  address: string | null
  phone: string | null
  email: string | null
  tax_number: string | null
  logo_url: string | null
}

type StatementBase = {
  period: StatementPeriod
  compare: StatementPeriod | null
  branch_id: string | null
  fiscal_year_start: string
  checks: StatementCheck[]
  organization: StatementLetterhead
}

export type StatementAccountRef = { id: string; code: string; name: string; system_key: string | null }

/** ACC3c: a trial balance row — balances in the debit or the credit column. */
export type TrialBalanceRow = {
  key: string
  kind: 'head' | 'account' | 'head_total' | 'grand_total'
  label_key: string | null
  label: string
  depth: number
  account: StatementAccountRef | null
  opening_debit: string
  opening_credit: string
  debit: string
  credit: string
  closing_debit: string
  closing_credit: string
}

export const TRIAL_COLUMNS = ['opening_debit', 'opening_credit', 'debit', 'credit', 'closing_debit', 'closing_credit'] as const

export type GeneralLedgerAccount = {
  account: StatementAccountRef & { type: AccountType }
  opening_balance: string
  lines: { id: string; date: string; journal: { id: string; number: string }; memo: string | null; description: string | null; source: JournalSource; debit: string; credit: string; balance: string }[]
  total_debit: string
  total_credit: string
  closing_balance: string
}

export type DayBookJournal = {
  id: string
  number: string
  date: string
  memo: string | null
  kind: JournalKind
  branch_id: string | null
  source: JournalSource
  lines: { id: string; account: StatementAccountRef; description: string | null; debit: string; credit: string }[]
  total: string
}

export type Statement =
  | (StatementBase & { statement: AmountStatementKind; rows: StatementRow[] })
  | (StatementBase & { statement: 'trial_balance'; rows: TrialBalanceRow[] })
  | (StatementBase & { statement: 'general_ledger'; accounts: GeneralLedgerAccount[]; total_debit: string; total_credit: string })
  | (StatementBase & { statement: 'day_book'; journals: DayBookJournal[]; total_debit: string; total_credit: string })

/** Only the parameters this statement takes, so the cache key stays stable. */
export function statementQuery(statement: StatementKind, params: StatementParams): StatementParams {
  const position = statement === 'financial_position'
  const offered = STATEMENT_COMPARES[statement]
  const compare = params.compare && offered.includes(params.compare) ? params.compare : 'none'
  return {
    ...(position ? { as_of: params.as_of } : { date_from: params.date_from, date_to: params.date_to }),
    ...(offered.length > 0 ? { compare } : {}),
    ...(compare === 'custom' ? (position ? { compare_as_of: params.compare_as_of } : { compare_from: params.compare_from, compare_to: params.compare_to }) : {}),
    ...(params.branch_id ? { branch_id: params.branch_id } : {}),
    ...(statement === 'general_ledger' && params.account_id ? { account_id: params.account_id } : {}),
  }
}

export function useStatementQuery(statement: StatementKind, params: StatementParams, enabled = true) {
  const query = statementQuery(statement, params)
  return useQuery({
    queryKey: accountingKeys.statement(statement, query),
    queryFn: ({ signal }) => api.get<Statement>(`/accounting/statements/${statement}`, { signal, query }).then((r) => r.data),
    enabled,
    placeholderData: (previous) => (previous?.statement === statement ? previous : undefined),
  })
}

