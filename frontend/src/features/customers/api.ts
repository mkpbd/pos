import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useInvalidateMoney } from '@/features/payments/api'
import { shiftDate, todayIn } from '@/features/promotions/report'
import { salesKeys } from '@/features/sales/api'
import { api, toPaginated, type Paginated } from '@/lib/api/client'
import type { MobileWallet, MoneyMethod } from '@/lib/payment-methods'

export type CustomerGroup = {
  id: string
  name: string
  description: string | null
  discount_percent: string
  /** ST2c: wholesale members pay the variant's wholesale price at the till. */
  price_level?: PriceLevel
  /** CT1: what members without a limit of their own may owe; null = no credit from the group. */
  credit_limit?: string | null
  /** CT1: days to pay a sale on due; null = 30. */
  credit_days?: number | null
  customers_count?: number
}

export type PriceLevel = 'retail' | 'wholesale'

/** CT1: days to pay when the customer's group sets none (CustomerGroup::DEFAULT_CREDIT_DAYS on the server). */
export const DEFAULT_CREDIT_DAYS = 30

export type Customer = {
  id: string
  code: string
  name: string
  phone: string | null
  email: string | null
  address: string | null
  tax_number: string | null
  /** LOY2: YYYY-MM-DD, for birthday points (absent on older servers). */
  date_of_birth?: string | null
  group: { id: string; name: string; discount_percent: string; credit_limit?: string | null; credit_days?: number | null } | null
  /** CT1: the limit that applies: their own (`customer`) or their group's (`group`). */
  credit_limit: string
  credit_limit_from?: 'customer' | 'group'
  opening_balance: string
  notes: string | null
  is_active: boolean
  archived_at: string | null
  /** When they became a customer (ISO). */
  created_at?: string | null
  /** Online store sign-in (E7). Only on GET /customers/{id}; absent from list rows. */
  online_account?: OnlineAccount | null
  /** POS1b: store credit the customer can spend (NUMERIC string); on list rows and the detail. */
  store_credit_balance?: string
  /** R1: wa.me click-to-chat link with the due reminder text; detail only, null without a phone or a balance owed. */
  whatsapp_reminder_url?: string | null
  /** CU1: list rows and (CU1b) the detail — whether the customer signed up on the online store. */
  has_online_account?: boolean
  /** CU1: list rows and (CU1b) the detail, only for users with sales.view. Money as NUMERIC strings. */
  figures?: CustomerFigures
  /** CU1c: who this archived duplicate was merged into; detail only. */
  merged_into?: { id: string; code: string; name: string } | null
}

/** CU1: what the customer owes, spent and bought, shop and online together (server-computed). */
export type CustomerFigures = {
  due: string
  /** CT1: the part of the due whose pay-by date has passed, and the earliest open pay-by date (Y-m-d). */
  overdue?: string
  pay_by?: string | null
  total_spent: string
  orders_count: number
  last_purchase_at: string | null
}

export type OnlineAccountStatus = 'active' | 'disabled'

export type OnlineAccount = {
  email: string
  /** CU1c: absent on older servers. */
  phone?: string | null
  phone_verified_at?: string | null
  email_verified_at: string | null
  last_login_at: string | null
  status: OnlineAccountStatus
  created_at: string
}

export type CustomerInput = {
  code?: string | null
  name: string
  phone: string | null
  email: string | null
  address: string | null
  tax_number: string | null
  date_of_birth?: string | null
  notes: string | null
  // Commercial terms: only accepted for users with customers.manage.
  customer_group_id?: string | null
  /** CT1: null = the limit of their group. */
  credit_limit?: string | null
  opening_balance?: string
  is_active?: boolean
}

const customerKeys = {
  all: ['customers'] as const,
  groups: ['customer-groups'] as const,
  detail: (id: string | undefined) => ['customers', 'detail', id] as const,
}

/** CU1: sorts of GET /customers; due / total_spent / orders_count / last_purchase_at need sales.view. */
export const CUSTOMER_SORTS = ['name', '-created_at', 'created_at', '-due', '-overdue', '-total_spent', '-orders_count', '-last_purchase_at', 'last_purchase_at'] as const
export type CustomerSort = (typeof CUSTOMER_SORTS)[number]
export const MONEY_SORTS: readonly CustomerSort[] = ['-due', '-overdue', '-total_spent', '-orders_count', '-last_purchase_at', 'last_purchase_at']
export const INACTIVE_DAYS = ['30', '60', '90', '180'] as const
export const JOINED = ['last7', 'last30', 'thisMonth', 'thisYear'] as const
type Joined = (typeof JOINED)[number]

/** CU1: the from / to dates (the organization's calendar) of a "joined" shortcut. */
export function joinedRange(preset: string, timeZone: string | undefined, now = new Date()): { from: string; to: string } | null {
  if (!(JOINED as readonly string[]).includes(preset)) return null
  const today = todayIn(timeZone, now)
  const from = { last7: shiftDate(today, -6), last30: shiftDate(today, -29), thisMonth: `${today.slice(0, 8)}01`, thisYear: `${today.slice(0, 5)}01-01` }[preset as Joined]
  return { from, to: today }
}

export type CustomerListParams = {
  page: number
  per_page?: number
  search?: string
  customer_group_id?: string
  archived?: boolean
  sort?: CustomerSort
  /** CU1: only customers who owe money (sales.view). */
  due?: boolean
  /** CT1: only customers with a due past its pay-by date (sales.view). */
  overdue?: boolean
  /** CU1: no purchase for this many days (sales.view). */
  inactive_days?: (typeof INACTIVE_DAYS)[number]
  /** CU1: true = has an online store account, false = has none. */
  online_account?: boolean
  /** CU1: a loyalty tier, by its min_points (tiers are saved whole, so they have no lasting id). */
  tier?: number
  joined_from?: string
  joined_to?: string
  /** CU1: only these customers (export of the selected rows). */
  ids?: string[]
}

/** Query string of GET /customers — shared by the list and its export. */
export function customerListQuery(params: Omit<CustomerListParams, 'page'> & { page?: number }) {
  const { archived, due, overdue, online_account, ids, ...rest } = params

  return {
    ...rest,
    archived: archived ? 1 : undefined,
    due: due ? 1 : undefined,
    overdue: overdue ? 1 : undefined,
    online_account: online_account === undefined ? undefined : online_account ? 1 : 0,
    // The API client sends flat values; Laravel reads ids[0]=…&ids[1]=… as a list.
    ...Object.fromEntries((ids ?? []).map((id, i) => [`ids[${i}]`, id])),
  }
}

export function useCustomersQuery(params: CustomerListParams, enabled = true) {
  return useQuery({
    enabled,
    queryKey: [...customerKeys.all, params],
    queryFn: ({ signal }) => api.get<Customer[]>('/customers', { signal, query: customerListQuery(params) }).then(toPaginated),
    placeholderData: (previous) => previous,
  })
}

export function useCustomerQuery(id: string | undefined) {
  return useQuery({
    queryKey: customerKeys.detail(id),
    queryFn: ({ signal }) => api.get<Customer>(`/customers/${id}`, { signal }).then((r) => r.data),
    enabled: !!id,
  })
}

/** Disable or re-enable the customer's online store sign-in (customers.manage). */
export function useSetOnlineAccountStatusMutation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ customerId, status }: { customerId: string; status: OnlineAccountStatus }) =>
      api.patch<OnlineAccount>(`/customer-accounts/${customerId}`, { status }).then((r) => r.data),
    onSuccess: (account, { customerId }) => {
      queryClient.setQueryData<Customer>(customerKeys.detail(customerId), (c) => (c ? { ...c, online_account: account } : c))
      void queryClient.invalidateQueries({ queryKey: customerKeys.all })
    },
  })
}

export function useCustomerGroupsQuery() {
  return useQuery({
    queryKey: customerKeys.groups,
    queryFn: ({ signal }) => api.get<CustomerGroup[]>('/customer-groups', { signal }).then((r) => r.data),
  })
}

export function useSaveCustomerMutation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: CustomerInput }) =>
      (id ? api.patch<Customer>(`/customers/${id}`, input) : api.post<Customer>('/customers', input)).then((r) => r.data),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: customerKeys.all })
      void queryClient.invalidateQueries({ queryKey: customerKeys.groups })
    },
  })
}

export function useArchiveCustomerMutation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ id, restore }: { id: string; restore?: boolean }) =>
      (restore ? api.post<Customer>(`/customers/${id}/restore`) : api.delete(`/customers/${id}`)).then(() => undefined),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: customerKeys.all }),
  })
}

// ── CU1c: duplicates ─────────────────────────────────────────────────────────

/** Customers who share a phone number or e-mail address, oldest first (at most 10 of `size`). */
export type DuplicateGroup = { matches: { type: 'phone' | 'email'; value: string }[]; size: number; customers: Customer[] }

export type MergePreview = { into: Customer; from: Customer; moves: { table: string; count: number }[] }

export function useCustomerDuplicatesQuery(params: { page: number; customer_id?: string }) {
  return useQuery({
    queryKey: [...customerKeys.all, 'duplicates', params] as const,
    queryFn: ({ signal }) => api.get<DuplicateGroup[]>('/customers/duplicates', { signal, query: params }).then(toPaginated),
    placeholderData: (previous) => previous,
  })
}

/** What merging `from` into `into` would move. */
export function useMergePreviewQuery(into: string, from: string | undefined) {
  return useQuery({
    queryKey: [...customerKeys.all, 'merge-preview', into, from] as const,
    queryFn: ({ signal }) => api.get<MergePreview>(`/customers/${into}/merge-preview`, { signal, query: { from } }).then((r) => r.data),
    enabled: !!from,
    placeholderData: (previous) => previous,
    staleTime: 0,
  })
}

/** Cannot be undone. Sales, points, credit, orders and chats change hands, so every list reloads. */
export function useMergeCustomersMutation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ into, from }: { into: string; from: string }) => api.post<Customer>(`/customers/${into}/merge`, { from }).then((r) => r.data),
    onSuccess: () => {
      queryClient.removeQueries({ queryKey: [...customerKeys.all, 'merge-preview'] })
      void queryClient.invalidateQueries()
    },
  })
}

/** CU1: put the selected customers in a group, or take them out of theirs (null). */
export function useAssignCustomerGroupMutation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (input: { customer_ids: string[]; customer_group_id: string | null }) =>
      api.post<{ changed: number }>('/customers/bulk/group', input).then((r) => r.data),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: customerKeys.all })
      void queryClient.invalidateQueries({ queryKey: customerKeys.groups })
    },
  })
}

/** CU1: text the selected customers ({name} becomes each one's name). */
export function useSendCustomerMessagesMutation() {
  return useMutation({
    mutationFn: ({ input, idempotencyKey }: { input: { customer_ids: string[]; message: string }; idempotencyKey: string }) =>
      api.post<{ queued: number; skipped: number }>('/customers/bulk/message', input, { idempotencyKey }).then((r) => r.data),
  })
}

export function useSaveCustomerGroupMutation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: { name: string; description: string | null; discount_percent: string; price_level: PriceLevel; credit_limit: string | null; credit_days: number | null } }) =>
      (id ? api.patch<CustomerGroup>(`/customer-groups/${id}`, input) : api.post<CustomerGroup>('/customer-groups', input)).then((r) => r.data),
    onSuccess: () => {
      // CT1: members show the limit of their group.
      void queryClient.invalidateQueries({ queryKey: customerKeys.all })
      return queryClient.invalidateQueries({ queryKey: customerKeys.groups })
    },
  })
}

export function useDeleteCustomerGroupMutation() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (id: string) => api.delete(`/customer-groups/${id}`),
    onSuccess: () => {
      // CT1: members show the limit of their group.
      void queryClient.invalidateQueries({ queryKey: customerKeys.all })
      return queryClient.invalidateQueries({ queryKey: customerKeys.groups })
    },
  })
}

// ── CU1b: the customer page — one timeline and staff notes ──────────────────

export type CustomerTimelineType = 'sale' | 'sale_return' | 'payment' | 'web_order' | 'web_return' | 'loyalty' | 'store_credit' | 'sms' | 'note' | 'joined' | 'merged'

/** One thing that happened with the customer; the fields that fit its type are there. */
export type CustomerTimelineEvent = {
  key: string
  type: CustomerTimelineType
  at: string
  id?: string
  number?: string | null
  /** NUMERIC string; store credit is signed (+ in, − out), the rest are what the document says. */
  amount?: string
  currency?: string
  /** Sales: what was left unpaid. */
  due?: string
  status?: string
  status_label?: string
  /** The entry's own type: payment method, points / store credit entry type, SMS purpose. */
  kind?: string
  points?: number
  text?: string | null
  pinned?: boolean
  actor: { id: string; name: string | null } | null
}

export type CustomerTimelinePage = { events: CustomerTimelineEvent[]; next_before: string | null }

export type CustomerNote = {
  id: string
  body: string
  is_pinned: boolean
  created_at: string
  updated_at: string
  author: { id: string; name: string | null } | null
  /** The author, or a user with customers.manage. */
  can_change: boolean
}

/** Newest first, a page at a time (only what the user may see). */
export function useCustomerTimelineQuery(customerId: string | undefined) {
  return useInfiniteQuery({
    queryKey: [...customerKeys.detail(customerId), 'timeline'] as const,
    queryFn: ({ pageParam, signal }) =>
      api.get<CustomerTimelinePage>(`/customers/${customerId}/timeline`, { signal, query: pageParam ? { before: pageParam } : undefined }).then((r) => r.data),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_before ?? undefined,
    enabled: !!customerId,
  })
}

/** Pinned first, then newest. */
export function useCustomerNotesQuery(customerId: string | undefined) {
  return useQuery({
    queryKey: [...customerKeys.detail(customerId), 'notes'] as const,
    queryFn: ({ signal }) => api.get<CustomerNote[]>(`/customers/${customerId}/notes`, { signal }).then((r) => r.data),
    enabled: !!customerId,
  })
}

export type CustomerNoteChange =
  | { add: { body: string; is_pinned?: boolean } }
  | { id: string; input: { body?: string; is_pinned?: boolean } }
  | { remove: string }

/** Add, change or remove a staff note; the notes and the timeline reload. */
export function useCustomerNoteMutation(customerId: string) {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (change: CustomerNoteChange) =>
      'add' in change
        ? api.post<CustomerNote>(`/customers/${customerId}/notes`, change.add).then((r) => r.data)
        : 'remove' in change
          ? api.delete(`/customer-notes/${change.remove}`).then(() => null)
          : api.patch<CustomerNote>(`/customer-notes/${change.id}`, change.input).then((r) => r.data),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: [...customerKeys.detail(customerId), 'notes'] })
      void queryClient.invalidateQueries({ queryKey: [...customerKeys.detail(customerId), 'timeline'] })
    },
  })
}

// ── Accounts receivable (Phase 6) ────────────────────────────────────────────

export type CustomerPayment = {
  id: string
  number: string
  customer: { id: string; code: string; name: string; phone?: string | null } | null
  branch_id: string
  currency: string
  amount: string
  method: MoneyMethod
  method_label: string
  /** WAL1: the mobile wallet of a mobile banking row (absent from older servers). */
  wallet?: MobileWallet | null
  wallet_label?: string | null
  reference: string | null
  notes: string | null
  created_by: { id: string; name: string | null } | null
  created_at: string
  /** CT2: what the customer owed just before and after it (null: recorded before CT2). */
  balance_before?: string | null
  balance_after?: string | null
  /** CT2: recorded by mistake and taken back; it stays listed. */
  voided_at?: string | null
  voided_by?: { id: string; name: string | null } | null
  void_reason?: string | null
  /** CT2: the head of its money receipt; only on a single payment, not in the list. */
  receipt?: {
    organization_name: string | null
    language?: 'en' | 'bn'
    timezone: string | null
    branch: { id: string; code: string; name: string; address: string | null; phone: string | null } | null
  }
}

export type CustomerPaymentInput = {
  customer_id: string
  branch_id: string
  amount: string
  method: MoneyMethod
  /** WAL1: the wallet of a mobile banking payment. */
  wallet?: MobileWallet | null
  reference: string | null
  notes: string | null
}

/** Signed amount: positive raises what the customer owes, negative lowers it. */
export type CustomerStatementEntryType = 'sale' | 'sale_payment' | 'sale_cancellation' | 'sale_return' | 'refund' | 'payment' | 'payment_void' | 'web_order' | 'web_order_return' | 'web_order_refund'

export type CustomerStatementEntry = {
  date: string
  type: CustomerStatementEntryType
  id: string
  number: string
  description: string
  amount: string
  balance: string
}

export type CustomerStatement = {
  customer: { id: string; code: string; name: string; phone: string | null; credit_limit: string }
  opening_balance: string
  entries: CustomerStatementEntry[]
  closing_balance: string
  /** AC0: only the viewer's branches' documents; the balances add up just those (no customer opening balance). Absent from older servers. */
  branch_limited?: boolean
}

export const accountKeys = {
  all: ['customer-accounts'] as const,
  payments: (params: Record<string, unknown>) => ['customer-accounts', 'payments', params] as const,
  statement: (customerId: string | undefined, params: Record<string, unknown>) => ['customer-accounts', 'statement', customerId, params] as const,
  payment: (id: string | null) => ['customer-accounts', 'payment', id] as const,
}

export type CustomerPaymentsParams = { page: number; customer_id?: string; branch_id?: string; search?: string }

/** Query string of GET /customer-payments — shared by the list and its export. */
export function customerPaymentsListQuery(params: Omit<CustomerPaymentsParams, 'page'> & { page?: number }) {
  return { ...params, sort: '-created_at' }
}

export function useCustomerPaymentsQuery(params: CustomerPaymentsParams) {
  return useQuery<Paginated<CustomerPayment>>({
    queryKey: accountKeys.payments(params),
    queryFn: ({ signal }) => api.get<CustomerPayment[]>('/customer-payments', { signal, query: customerPaymentsListQuery(params) }).then(toPaginated),
    placeholderData: (previous) => previous,
  })
}

export function useCustomerStatementQuery(customerId: string | undefined, params: { from?: string; to?: string }) {
  return useQuery({
    queryKey: accountKeys.statement(customerId, params),
    queryFn: ({ signal }) => api.get<CustomerStatement>(`/customers/${customerId}/statement`, { signal, query: params }).then((r) => r.data),
    enabled: !!customerId,
  })
}

/** CT2: one payment with the head of its money receipt, for a reprint. */
export function useCustomerPaymentQuery(id: string | null) {
  return useQuery({
    queryKey: accountKeys.payment(id),
    queryFn: ({ signal }) => api.get<CustomerPayment>(`/customer-payments/${id}`, { signal }).then((r) => r.data),
    enabled: id !== null,
  })
}

/** What a customer owes changed: everything that shows it. */
function useInvalidateDues() {
  const queryClient = useQueryClient()
  const invalidateMoney = useInvalidateMoney()
  return () => {
    invalidateMoney()
    // Balances shown on the Customers page and at the till (GET /sales/customer-balances).
    void queryClient.invalidateQueries({ queryKey: [...salesKeys.all, 'customer-balances'] })
    // CU1: the list's due column.
    void queryClient.invalidateQueries({ queryKey: customerKeys.all })
    // CT2: the till's cart shows what the customer owes, overdue and available credit.
    void queryClient.invalidateQueries({ queryKey: ['pos', 'price'] })
  }
}

/** CT2: takes back a payment recorded by mistake (`payments.void`). */
export function useVoidCustomerPaymentMutation() {
  const invalidateDues = useInvalidateDues()
  return useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) => api.post<CustomerPayment>(`/customer-payments/${id}/void`, { reason }).then((r) => r.data),
    onSuccess: invalidateDues,
  })
}

/** Idempotent: pass the same key when retrying the same payment. */
export function useReceiveCustomerPaymentMutation() {
  const invalidateDues = useInvalidateDues()

  return useMutation({
    mutationFn: ({ input, idempotencyKey }: { input: CustomerPaymentInput; idempotencyKey: string }) =>
      api.post<CustomerPayment>('/customer-payments', input, { idempotencyKey }).then((r) => r.data),
    onSuccess: invalidateDues,
  })
}

/** R1: SMS the customer what they owe, now (customers.manage or payments.collect). */
export type DueReminderResult = { recipient_masked: string; status: 'queued' | 'sent' | 'failed' | 'skipped'; due: string }

export function useSendDueReminderMutation(customerId: string) {
  return useMutation({
    mutationFn: () => api.post<DueReminderResult>(`/customers/${customerId}/due-reminder`).then((r) => r.data),
  })
}

// ── Web activity (E10b) ──────────────────────────────────────────────────────

export type WebActivityOrder = {
  id: string
  number: string
  placed_at: string
  status: string
  status_label?: string
  payment_status?: string
  total: string
  currency?: string
}

/** The customer's online store activity: account, orders, returns, reviews, wishlist and cart. */
export type WebActivity = {
  account: { email: string; verified: boolean; created_at: string; last_login_at: string | null; status: OnlineAccountStatus } | null
  orders: { count: number; total_spent: string; last_order_at: string | null; average_order: string | null }
  returns_count: number
  reviews: { count: number; pending: number }
  wishlist_count: number
  cart: { item_count: number; updated_at: string | null } | null
  recent_orders: WebActivityOrder[]
}

export function useWebActivityQuery(customerId: string) {
  return useQuery({
    queryKey: ['customers', 'web-activity', customerId] as const,
    queryFn: ({ signal }) => api.get<WebActivity>(`/customers/${customerId}/web-activity`, { signal }).then((r) => r.data),
  })
}
