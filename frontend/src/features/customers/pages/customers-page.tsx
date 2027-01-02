import { useRef, useState, type ComponentProps } from 'react'
import { Link } from 'react-router'
import { ArchiveIcon, ArchiveRestoreIcon, BanknoteIcon, FileTextIcon, MessageCircleIcon, MoreHorizontalIcon, PencilIcon, PhoneIcon, PlusIcon, SearchIcon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { ColumnTable, type TableColumn } from '@/components/common/column-table'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { ExportMenu } from '@/components/common/export-menu'
import { PageHeader } from '@/components/common/page-header'
import { InDesignOrder, PageItem, PageItems, PagePart } from '@/components/common/page-part'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { isOpenForDesign } from '@/components/common/page-window-designs'
import { CatalogRecordDialog } from '@/features/catalog/components/catalog-record-dialog'
import { ImportButton } from '@/features/imports/components/import-button'
import {
  CUSTOMER_SORTS,
  DEFAULT_CREDIT_DAYS,
  INACTIVE_DAYS,
  JOINED,
  MONEY_SORTS,
  customerListQuery,
  joinedRange,
  useArchiveCustomerMutation,
  useCustomerGroupsQuery,
  useCustomersQuery,
  useDeleteCustomerGroupMutation,
  useSaveCustomerGroupMutation,
  type Customer,
  type CustomerGroup,
  type CustomerSort,
} from '@/features/customers/api'
import { CustomerAccountSheet } from '@/features/customers/components/customer-account-sheet'
import { CustomerBulkActions } from '@/features/customers/components/customer-bulk-actions'
import { CustomerDialog } from '@/features/customers/components/customer-dialog'
import { DuplicatesTab } from '@/features/customers/components/duplicates-tab'
import { ReceivePaymentDialog } from '@/features/customers/components/receive-payment-dialog'
import { useLoyaltyBalancesQuery, useLoyaltySettingsQuery } from '@/features/loyalty/api'
import { useCustomerBalancesQuery } from '@/features/sales/api'
import { usePageShortcuts, whatsappNumber } from '@/features/web-orders/order-shortcuts'
import { PAGE_SIZES } from '@/features/web-orders/orders'
import { errorMessage } from '@/i18n/api-errors'
import type { AdminMessageKey } from '@/i18n/types'
import { useI18n } from '@/i18n/use-i18n'
import { decimalPattern, isZeroDecimal, MONEY_PATTERN } from '@/lib/money'
import { useDebouncedValue } from '@/lib/use-debounced-value'
import { pageFrom, useListState, useUrlFilters } from '@/lib/use-url-filters'
import { cn } from '@/lib/utils'

const ALL = 'all'
/** price_level: null = Retail (the dialog's "none" choice). */
type GroupValues = { name: string; description: string | null; discount_percent: string; price_level: 'wholesale' | null; credit_limit: string | null; credit_days: string | null }
const NEW_GROUP: GroupValues = { name: '', description: null, discount_percent: '0', price_level: null, credit_limit: null, credit_days: null }

function GroupsTab({ canManage, currency }: { canManage: boolean; currency?: string }) {
  const { t, money } = useI18n()
  const groups = useCustomerGroupsQuery()
  const save = useSaveCustomerGroupMutation()
  const remove = useDeleteCustomerGroupMutation()
  const [editing, setEditing] = useState<CustomerGroup | null | undefined>(undefined)
  const [defaults, setDefaults] = useState<GroupValues>(NEW_GROUP)
  const [deleting, setDeleting] = useState<CustomerGroup | null>(null)

  const open = (g: CustomerGroup | null) => {
    setDefaults(g ? { name: g.name, description: g.description, discount_percent: g.discount_percent, price_level: g.price_level === 'wholesale' ? 'wholesale' : null, credit_limit: g.credit_limit ?? null, credit_days: g.credit_days ? String(g.credit_days) : null } : NEW_GROUP)
    setEditing(g)
  }

  const columns: TableColumn<CustomerGroup>[] = [
    { id: 'name', head: t('customers.groups.col.name'), cellProps: { className: 'font-medium' }, cell: (g) => <>{g.name}<div className="text-xs text-muted-foreground">{g.description}</div></> },
    { id: 'discount', head: t('customers.groups.col.discount'), cell: (g) => <>{money(g.discount_percent)} %</> },
    { id: 'price_level', head: t('customers.groups.col.priceLevel'), cell: (g) => (g.price_level === 'wholesale' ? <Badge variant="info">{t('customers.groups.wholesale')}</Badge> : t('customers.groups.retail')) },
    { id: 'credit', head: t('customers.col.creditLimit'), cell: (g) => (g.credit_limit && !isZeroDecimal(g.credit_limit) ? <>{money(g.credit_limit, currency)}<div className="text-xs text-muted-foreground">{t('customers.credit.days', { days: String(g.credit_days ?? DEFAULT_CREDIT_DAYS) })}</div></> : t('customers.noCredit')) },
    { id: 'customers', head: t('customers.groups.col.customers'), cell: (g) => g.customers_count ?? 0 },
  ]
  if (canManage) {
    columns.push({
      id: 'actions',
      head: <span className="sr-only">{t('customers.col.actions')}</span>,
      headProps: { className: 'w-24' },
      cellProps: { className: 'text-right' },
      cell: (g) => (
        <>
          <Button variant="ghost" size="icon-sm" aria-label={t('customers.groups.edit', { name: g.name })} onClick={() => open(g)}><PencilIcon /></Button>
          <Button variant="ghost" size="icon-sm" aria-label={t('customers.groups.delete', { name: g.name })} onClick={() => setDeleting(g)}><Trash2Icon /></Button>
        </>
      ),
    })
  }

  return (
    <div className="flex flex-col gap-4">
      {canManage && <Button variant="outline" className="self-start" onClick={() => open(null)}><PlusIcon data-icon="inline-start" /> {t('customers.groups.new')}</Button>}
      {groups.isPending ? (
        <LoadingState rows={3} label={t('customers.groups.loading')} />
      ) : groups.error ? (
        <ErrorState error={groups.error} onRetry={() => groups.refetch()} />
      ) : groups.data.length === 0 ? (
        <EmptyState title={t('customers.groups.empty')} description={t('customers.groups.emptyHint')} />
      ) : (
        <ColumnTable columns={columns} rows={groups.data} />
      )}

      <CatalogRecordDialog<GroupValues>
        window="window.customers.group"
        open={editing !== undefined}
        onOpenChange={(o) => !o && setEditing(undefined)}
        title={editing ? t('customers.groups.edit', { name: editing.name }) : t('customers.groups.newTitle')}
        fields={[
          { name: 'name', label: t('customers.groups.name'), type: 'text', rules: { required: 'customers.validation.required' } },
          { name: 'description', label: t('customers.groups.description'), type: 'text' },
          { name: 'discount_percent', label: t('customers.groups.discount'), type: 'text', inputMode: 'decimal', rules: { pattern: { value: decimalPattern(2), message: 'customers.validation.percent' } } },
          { name: 'price_level', label: t('customers.groups.priceLevel'), type: 'select', noneLabel: t('customers.groups.retail'), options: [{ value: 'wholesale', label: t('customers.groups.wholesale') }], hint: t('customers.groups.wholesaleHint') },
          { name: 'credit_limit', label: currency ? t('customers.form.creditLimitIn', { currency }) : t('customers.form.creditLimit'), type: 'text', inputMode: 'decimal', rules: { pattern: { value: MONEY_PATTERN, message: 'customers.validation.amount' } }, hint: t('customers.groups.creditLimitHint') },
          { name: 'credit_days', label: t('customers.groups.creditDays'), type: 'text', inputMode: 'numeric', rules: { pattern: { value: /^([1-9]\d?|[12]\d\d|3[0-5]\d|36[0-5])$/, message: 'customers.validation.days365' } }, hint: t('customers.groups.creditDaysHint', { days: String(DEFAULT_CREDIT_DAYS) }) },
        ]}
        defaultValues={defaults}
        submitLabel={editing ? t('customers.groups.saveChanges') : t('customers.groups.create')}
        isPending={save.isPending}
        onSubmit={(values) => save.mutateAsync({ id: editing?.id, input: { ...values, discount_percent: values.discount_percent || '0', price_level: values.price_level ?? 'retail', credit_days: values.credit_days ? Number(values.credit_days) : null } }).then((g) => toast.success(t('customers.groups.saved', { name: g.name })))}
      />
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={t('customers.groups.deleteTitle', { name: deleting?.name ?? '' })}
        description={t('customers.groups.deleteDescription')}
        confirmLabel={t('customers.groups.deleteConfirm')}
        pending={remove.isPending}
        onConfirm={() => deleting && remove.mutate(deleting.id, { onSuccess: () => toast.success(t('customers.groups.deleted', { name: deleting.name })), onError: (e) => toast.error(errorMessage(e)), onSettled: () => setDeleting(null) })}
      />
    </div>
  )
}

const ONLINE = ['yes', 'no'] as const
/** Words of each sort; the money sorts need sales.view. */
const SORT_LABELS: Record<CustomerSort, AdminMessageKey> = {
  name: 'customers.sort.name',
  '-created_at': 'customers.sort.newest',
  created_at: 'customers.sort.oldest',
  '-due': 'customers.sort.due',
  '-overdue': 'customers.sort.overdue',
  '-total_spent': 'customers.sort.spent',
  '-orders_count': 'customers.sort.orders',
  '-last_purchase_at': 'customers.sort.recent',
  last_purchase_at: 'customers.sort.longest',
}

export function CustomersPage() {
  const me = useAuth()
  const { t, money, date } = useI18n()
  const can = useCan()
  const canCreate = can('customers.create')
  const canManage = can('customers.manage')
  const canSeeBalances = can('sales.view')
  const canCollect = can('payments.collect')
  const currency = me.organization?.base_currency
  // CL-04 / CU1: filters, sort, page size and page live in the URL, so a reload or a shared link keeps them.
  const [params, setFilters] = useUrlFilters({ search: '', group: ALL, archived: '', page: '1', sort: 'name', due: '', overdue: '', inactive: '', online: '', tier: '', joined: '', per_page: String(PAGE_SIZES[0]) })
  const { search } = params
  const groupId = params.group
  const archived = params.archived === '1'
  const page = pageFrom(params.page)
  const perPage = (PAGE_SIZES as readonly number[]).includes(Number(params.per_page)) ? Number(params.per_page) : PAGE_SIZES[0]
  const setPage = (next: number) => setFilters({ page: String(next) })
  // U5b: the page builder shows the window of a group on the tab it is opened from.
  const [tab, setTab] = useState(() => (isOpenForDesign('window.customers.group') ? 'groups' : 'customers'))
  const [editing, setEditing] = useState<Customer | null | undefined>(undefined)
  const [archiving, setArchiving] = useState<Customer | null>(null)
  const [account, setAccount] = useState<Customer | null>(null)
  const [receiving, setReceiving] = useState<Customer | null>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  // CU1b: the customer's own page, with the way back to this list.
  const listState = useListState()
  const debouncedSearch = useDebouncedValue(search)
  const groups = useCustomerGroupsQuery()
  const archive = useArchiveCustomerMutation()
  const loyalty = useLoyaltySettingsQuery().data
  const loyaltyOn = loyalty?.is_enabled === true
  const tiers = loyaltyOn ? (loyalty?.tiers ?? []) : []

  // A money sort or filter in a shared link is left out for someone without sales.view.
  const sort: CustomerSort = (CUSTOMER_SORTS as readonly string[]).includes(params.sort) && (canSeeBalances || !MONEY_SORTS.includes(params.sort as CustomerSort)) ? (params.sort as CustomerSort) : 'name'
  const inactive = canSeeBalances ? INACTIVE_DAYS.find((d) => d === params.inactive) : undefined
  const due = canSeeBalances && params.due === '1'
  const overdue = canSeeBalances && params.overdue === '1'
  const online = ONLINE.find((o) => o === params.online)
  const tier = tiers.some((tr) => String(tr.min_points) === params.tier) ? Number(params.tier) : undefined
  const joined = joinedRange(params.joined, me.organization?.timezone)
  const filters = {
    search: debouncedSearch || undefined,
    customer_group_id: groupId === ALL ? undefined : groupId,
    archived,
    sort: sort === 'name' ? undefined : sort,
    due: due || undefined,
    overdue: overdue || undefined,
    inactive_days: inactive,
    online_account: online === undefined ? undefined : online === 'yes',
    tier,
    joined_from: joined?.from,
    joined_to: joined?.to,
  }
  // UX-CL-04: an empty list because of the filters offers a way back.
  const filtered = search.trim() !== '' || groupId !== ALL || archived || due || overdue || !!inactive || !!online || tier !== undefined || !!joined
  const clearFilters = () => setFilters({ search: '', group: ALL, archived: '', due: '', overdue: '', inactive: '', online: '', tier: '', joined: '', page: '1' })
  const { data, error, isPending, refetch } = useCustomersQuery({ page, per_page: perPage === PAGE_SIZES[0] ? undefined : perPage, ...filters })
  const rows = data?.items ?? []
  // CU1: list rows carry their figures; an older server without them falls back to the balances call.
  const hasFigures = rows.some((c) => c.figures !== undefined)
  const balances = useCustomerBalancesQuery(hasFigures ? [] : rows.map((c) => c.id), canSeeBalances && !hasFigures)
  const dueOf = (c: Customer): string | undefined => c.figures?.due ?? balances.data?.[c.id]
  const archivingDue = archiving ? dueOf(archiving) : undefined
  const points = useLoyaltyBalancesQuery(rows.map((c) => c.id), loyaltyOn)
  // POS1b: list rows carry store_credit_balance; the column shows only when someone on the page has credit.
  const showStoreCredit = can('store_credit.view') && rows.some((c) => c.store_credit_balance !== undefined && !isZeroDecimal(c.store_credit_balance))

  // CU1: the selection and the row J / K moved to belong to one page of one list.
  const listKey = JSON.stringify({ page, perPage, filters })
  const [selection, setSelection] = useState<{ key: string; ids: string[] }>({ key: listKey, ids: [] })
  const selected = selection.key === listKey ? selection.ids : []
  const setSelected = (ids: string[]) => setSelection({ key: listKey, ids })
  const [focus, setFocus] = useState<{ key: string; index: number }>({ key: listKey, index: -1 })
  const focused = focus.key === listKey ? focus.index : -1
  const allSelected = rows.length > 0 && rows.every((r) => selected.includes(r.id))
  const toggle = (c: Customer, on: boolean) => setSelected(on ? [...selected, c.id] : selected.filter((id) => id !== c.id))

  const restore = (c: Customer) => archive.mutate({ id: c.id, restore: true }, { onSuccess: () => toast.success(t('customers.restored', { name: c.name })), onError: (e) => toast.error(errorMessage(e)) })
  const moveTo = (index: number) => {
    if (rows.length === 0) return
    const next = Math.min(rows.length - 1, Math.max(0, index))
    setFocus({ key: listKey, index: next })
    document.querySelector<HTMLElement>(`[data-row-id="${rows[next]!.id}"]`)?.scrollIntoView?.({ block: 'nearest' })
  }
  // CU1: / search, J / K move through the rows, X selects, Enter opens the account, E edits, N adds a customer.
  usePageShortcuts((key, e) => {
    if (tab !== 'customers') return
    const row = focused >= 0 ? rows[focused] : undefined
    if (key === '/') {
      e.preventDefault()
      searchRef.current?.focus()
    } else if (key === 'j') moveTo(focused + 1)
    else if (key === 'k') moveTo(focused < 0 ? 0 : focused - 1)
    else if (key === 'x' && row) toggle(row, !selected.includes(row.id))
    else if (key === 'Enter' && row) {
      // Enter on a link or button does that link or button.
      if (e.target instanceof Element && e.target.closest('a, button, [role="checkbox"]')) return
      setAccount(row)
    } else if (key === 'e' && row && canManage && !row.archived_at) setEditing(row)
    else if (key === 'n' && canCreate) setEditing(null)
  })

  const columns: TableColumn<Customer>[] = [
    {
      id: 'select',
      head: <Checkbox aria-label={t('customers.selectAll')} checked={allSelected ? true : selected.length > 0 ? 'indeterminate' : false} onCheckedChange={(v) => setSelected(v === true ? rows.map((r) => r.id) : [])} />,
      headProps: { className: 'w-8' },
      cell: (c) => <Checkbox aria-label={t('customers.selectOne', { name: c.name })} checked={selected.includes(c.id)} onCheckedChange={(v) => toggle(c, v === true)} />,
    },
    { id: 'customer', head: t('customers.col.customer'), cell: (c) => <><Link to={`/customers/${c.id}`} state={listState} className="font-medium underline-offset-4 hover:underline">{c.name}</Link><div className="font-mono text-xs text-muted-foreground">{c.code}</div></> },
    { id: 'phone', head: t('customers.col.phone'), cellProps: { className: 'font-mono text-sm' }, cell: (c) => c.phone ?? '—' },
    { id: 'group', head: t('customers.col.group'), headProps: { className: 'hidden md:table-cell' }, cellProps: { className: 'hidden md:table-cell' }, cell: (c) => (c.group ? `${c.group.name} (${money(c.group.discount_percent)} %)` : '—') },
    { id: 'credit_limit', head: t('customers.col.creditLimit'), headProps: { className: 'hidden lg:table-cell text-right' }, cellProps: { className: 'hidden text-right font-mono text-sm lg:table-cell' }, cell: (c) => (c.credit_limit === '0.00' ? t('customers.noCredit') : money(c.credit_limit, currency)) },
  ]
  if (canSeeBalances) {
    columns.push({ id: 'balance', head: t('customers.col.balance'), headProps: { className: 'text-right' }, cellProps: { className: 'text-right font-mono text-sm' }, cell: (c) => <>{dueOf(c) !== undefined ? money(dueOf(c)!, currency) : '…'}{c.figures?.overdue && !isZeroDecimal(c.figures.overdue) && <div className="text-xs font-medium text-destructive">{t('customers.overdueAmount', { amount: money(c.figures.overdue) })}</div>}</> })
  }
  if (canSeeBalances && hasFigures) {
    columns.push(
      { id: 'total_spent', head: t('customers.col.totalSpent'), headProps: { className: 'hidden text-right lg:table-cell' }, cellProps: { className: 'hidden text-right font-mono text-sm lg:table-cell' }, cell: (c) => (c.figures ? money(c.figures.total_spent, currency) : '—') },
      { id: 'orders', head: t('customers.col.orders'), headProps: { className: 'hidden text-right xl:table-cell' }, cellProps: { className: 'hidden text-right font-mono text-sm xl:table-cell' }, cell: (c) => c.figures?.orders_count ?? '—' },
      { id: 'last_purchase', head: t('customers.col.lastPurchase'), headProps: { className: 'hidden md:table-cell' }, cellProps: { className: 'hidden text-sm whitespace-nowrap md:table-cell' }, cell: (c) => (c.figures?.last_purchase_at ? date(c.figures.last_purchase_at, { day: 'numeric', month: 'short', year: 'numeric' }) : <span className="text-muted-foreground">{t('customers.never')}</span>) },
    )
  }
  if (loyaltyOn) {
    columns.push({ id: 'points', head: t('customers.col.points'), headProps: { className: 'hidden text-right sm:table-cell' }, cellProps: { className: 'hidden text-right font-mono text-sm sm:table-cell' }, cell: (c) => points.data?.[c.id] ?? '…' })
  }
  if (showStoreCredit) {
    columns.push({ id: 'store_credit', head: t('customers.col.storeCredit'), headProps: { className: 'text-right' }, cellProps: { className: 'text-right font-mono text-sm' }, cell: (c) => (c.store_credit_balance && !isZeroDecimal(c.store_credit_balance) ? money(c.store_credit_balance, currency) : '—') })
  }
  columns.push(
    { id: 'status', head: t('customers.col.status'), cell: (c) => (c.archived_at ? <Badge variant="outline">{t('customers.archived')}</Badge> : <Badge variant={c.is_active ? 'success' : 'outline'}>{c.is_active ? t('customers.active') : t('customers.inactive')}</Badge>) },
    {
      id: 'actions',
      head: <span className="sr-only">{t('customers.col.actions')}</span>,
      headProps: { className: 'w-28' },
      cellProps: { className: 'text-right whitespace-nowrap' },
      cell: (c) => {
        const chat = whatsappNumber(c.phone)

        return (
          <>
            <Button variant="ghost" size="icon-sm" aria-label={t('customers.accountOf', { name: c.name })} onClick={() => setAccount(c)}><FileTextIcon /></Button>
            {canManage && !c.archived_at && <Button variant="ghost" size="icon-sm" aria-label={t('customers.edit', { name: c.name })} onClick={() => setEditing(c)}><PencilIcon /></Button>}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" aria-label={t('customers.more', { name: c.name })}><MoreHorizontalIcon /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-max">
                {c.phone && <DropdownMenuItem asChild><a href={`tel:${c.phone.replace(/[^\d+]/g, '')}`}><PhoneIcon /> {t('customers.call')}</a></DropdownMenuItem>}
                {chat && <DropdownMenuItem asChild><a href={`https://wa.me/${chat}`} target="_blank" rel="noopener noreferrer"><MessageCircleIcon /> WhatsApp</a></DropdownMenuItem>}
                {canCollect && !c.archived_at && <DropdownMenuItem onSelect={() => setReceiving(c)}><BanknoteIcon /> {t('customers.statement.receive')}</DropdownMenuItem>}
                <DropdownMenuItem onSelect={() => setAccount(c)}><FileTextIcon /> {t('customers.openAccount')}</DropdownMenuItem>
                {canManage && (
                  <>
                    <DropdownMenuSeparator />
                    {c.archived_at
                      ? <DropdownMenuItem onSelect={() => restore(c)}><ArchiveRestoreIcon /> {t('customers.restoreItem')}</DropdownMenuItem>
                      : <DropdownMenuItem onSelect={() => setArchiving(c)}><ArchiveIcon /> {t('customers.archiveItem')}</DropdownMenuItem>}
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        )
      },
    },
  )

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('customers.title')}
        description={t('customers.description')}
        actions={
          <>
            <PageItem id="export"><ExportMenu list="customers" title={t('customers.export')} query={customerListQuery(filters)} disabled={!data?.items.length} /></PageItem>
            <PageItem id="import">{(words) => <ImportButton type="customers" label={words(t('customers.import'))} />}</PageItem>
            {canCreate && <PageItem id="create">{(words) => <Button onClick={() => setEditing(null)}><PlusIcon data-icon="inline-start" /> {words(t('customers.new'))}</Button>}</PageItem>}
          </>
        }
      />
      <Tabs value={tab} onValueChange={setTab}>
        <PagePart id="tabs">
          <TabsList>
            <InDesignOrder>
              <PageItem id="customers">{(words) => <TabsTrigger value="customers">{words(t('customers.tab.customers'))}</TabsTrigger>}</PageItem>
              <PageItem id="groups">{(words) => <TabsTrigger value="groups">{words(t('customers.tab.groups'))}</TabsTrigger>}</PageItem>
              {canManage && <PageItem id="duplicates">{(words) => <TabsTrigger value="duplicates">{words(t('customers.tab.duplicates'))}</TabsTrigger>}</PageItem>}
            </InDesignOrder>
          </TabsList>
        </PagePart>
        <TabsContent value="customers" className="flex flex-col gap-4 pt-4">
          <PagePart id="filters">
            <PageItems className="flex flex-wrap items-center gap-3">
              <PageItem id="search">
                {(words) => (
                  <div className="relative w-full max-w-sm">
                    <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                    <Input ref={searchRef} aria-label={words(t('customers.search'))} placeholder={words(t('customers.searchPlaceholder'))} className="pl-8" value={search} onChange={(e) => setFilters({ search: e.target.value, page: '1' })} />
                  </div>
                )}
              </PageItem>
              <PageItem id="group">
                <Select value={groupId} onValueChange={(v) => setFilters({ group: v, page: '1' })}>
                  <SelectTrigger aria-label={t('customers.filterGroup')} className="w-44"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL}>{t('customers.allGroups')}</SelectItem>
                    {(groups.data ?? []).map((g) => <SelectItem key={g.id} value={g.id}>{g.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </PageItem>
              {canSeeBalances && (
                <PageItem id="inactive">
                  <Select value={inactive ?? ALL} onValueChange={(v) => setFilters({ inactive: v === ALL ? '' : v, page: '1' })}>
                    <SelectTrigger aria-label={t('customers.filter.inactive')} className="w-52"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value={ALL}>{t('customers.filter.inactiveAny')}</SelectItem>
                      {INACTIVE_DAYS.map((d) => <SelectItem key={d} value={d}>{t('customers.filter.inactiveDays', { days: d })}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </PageItem>
              )}
              <PageItem id="online">
                <Select value={online ?? ALL} onValueChange={(v) => setFilters({ online: v === ALL ? '' : v, page: '1' })}>
                  <SelectTrigger aria-label={t('customers.filter.online')} className="w-48"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL}>{t('customers.filter.onlineAny')}</SelectItem>
                    <SelectItem value="yes">{t('customers.filter.onlineYes')}</SelectItem>
                    <SelectItem value="no">{t('customers.filter.onlineNo')}</SelectItem>
                  </SelectContent>
                </Select>
              </PageItem>
              {tiers.length > 0 && (
                <PageItem id="tier">
                  <Select value={tier === undefined ? ALL : String(tier)} onValueChange={(v) => setFilters({ tier: v === ALL ? '' : v, page: '1' })}>
                    <SelectTrigger aria-label={t('customers.filter.tier')} className="w-40"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value={ALL}>{t('customers.filter.tierAny')}</SelectItem>
                      {tiers.map((tr) => <SelectItem key={tr.min_points} value={String(tr.min_points)}>{tr.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </PageItem>
              )}
              <PageItem id="joined">
                <Select value={joined ? params.joined : ALL} onValueChange={(v) => setFilters({ joined: v === ALL ? '' : v, page: '1' })}>
                  <SelectTrigger aria-label={t('customers.filter.joined')} className="w-48"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL}>{t('customers.filter.joinedAny')}</SelectItem>
                    {JOINED.map((j) => <SelectItem key={j} value={j}>{t(`customers.filter.joined.${j}`)}</SelectItem>)}
                  </SelectContent>
                </Select>
              </PageItem>
              <PageItem id="sort">
                <Select value={sort} onValueChange={(v) => setFilters({ sort: v, page: '1' })}>
                  <SelectTrigger aria-label={t('customers.sort.label')} className="w-48"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {CUSTOMER_SORTS.filter((s) => canSeeBalances || !MONEY_SORTS.includes(s)).map((s) => <SelectItem key={s} value={s}>{t(SORT_LABELS[s])}</SelectItem>)}
                  </SelectContent>
                </Select>
              </PageItem>
              {canSeeBalances && (
                <PageItem id="due">
                  {(words) => (
                    <div className="flex items-center gap-2">
                      <Switch id="customers-due" checked={due} onCheckedChange={(v) => setFilters({ due: v ? '1' : '', page: '1' })} />
                      <Label htmlFor="customers-due" className="font-normal">{words(t('customers.filter.due'))}</Label>
                    </div>
                  )}
                </PageItem>
              )}
              {canSeeBalances && (
                <PageItem id="overdue">
                  {(words) => (
                    <div className="flex items-center gap-2">
                      <Switch id="customers-overdue" checked={overdue} onCheckedChange={(v) => setFilters({ overdue: v ? '1' : '', page: '1' })} />
                      <Label htmlFor="customers-overdue" className="font-normal">{words(t('customers.filter.overdue'))}</Label>
                    </div>
                  )}
                </PageItem>
              )}
              <PageItem id="archived">
                {(words) => (
                  <div className="flex items-center gap-2">
                    <Switch id="customers-archived" checked={archived} onCheckedChange={(v) => setFilters({ archived: v ? '1' : '', page: '1' })} />
                    <Label htmlFor="customers-archived" className="font-normal">{words(t('customers.archived'))}</Label>
                  </div>
                )}
              </PageItem>
            </PageItems>
          </PagePart>
          <PagePart id="table">
            <div className="flex flex-col gap-2">
              {selected.length > 0 && <CustomerBulkActions selected={selected} groups={groups.data ?? []} canManage={canManage} onClear={() => setSelected([])} />}
              {isPending ? (
                <LoadingState rows={5} label={t('customers.loading')} />
              ) : error ? (
                <ErrorState error={error} onRetry={() => refetch()} />
              ) : data.items.length === 0 ? (
                filtered
                  ? <EmptyState title={t('purchasing.filter.noMatch')} action={<Button variant="outline" onClick={clearFilters}>{t('purchasing.filter.clear')}</Button>} />
                  : <EmptyState title={t('customers.empty')} />
              ) : (
                <ColumnTable
                  columns={columns}
                  rows={data.items}
                  rowProps={(c) => {
                    const isFocused = rows[focused]?.id === c.id
                    return { 'data-row-id': c.id, 'data-state': selected.includes(c.id) ? 'selected' : undefined, 'aria-current': isFocused || undefined, className: cn(isFocused && 'outline-2 -outline-offset-2 outline-primary') } as ComponentProps<'tr'>
                  }}
                />
              )}
            </div>
          </PagePart>
          <PagePart id="pagination">
            {!error && !!data?.items.length && (
              <div className="flex flex-col gap-2">
                <PaginationBar pagination={data.pagination} onPageChange={setPage} />
                <Select value={String(perPage)} onValueChange={(v) => setFilters({ per_page: v, page: '1' })}>
                  <SelectTrigger size="sm" className="ms-auto w-36" aria-label={t('customers.perPage')}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {PAGE_SIZES.map((n) => <SelectItem key={n} value={String(n)}>{t('webOrders.list.perPageOption', { count: n })}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}
          </PagePart>
        </TabsContent>
        <TabsContent value="groups" className="pt-4">
          <PagePart id="groups">
            <GroupsTab canManage={canManage} currency={currency} />
          </PagePart>
        </TabsContent>
        {/* CU1c: in the place of the customers list, so a page design made before this tab still fits the page. */}
        {canManage && <TabsContent value="duplicates" className="pt-4"><PagePart id="table"><DuplicatesTab /></PagePart></TabsContent>}
      </Tabs>

      {canCreate && (
        <CustomerDialog
          open={editing !== undefined}
          onOpenChange={(o) => !o && setEditing(undefined)}
          customer={editing ?? null}
          groups={groups.data ?? []}
          canSetTerms={canManage}
          currency={currency}
        />
      )}
      <CustomerAccountSheet customer={account} onOpenChange={(o) => !o && setAccount(null)} />
      {canCollect && <ReceivePaymentDialog open={receiving !== null} onOpenChange={(o) => !o && setReceiving(null)} customer={receiving} />}
      <ConfirmDialog
        open={archiving !== null}
        onOpenChange={(o) => !o && setArchiving(null)}
        title={t('customers.archiveTitle', { name: archiving?.name ?? '' })}
        description={
          <>
            {t('customers.archiveDescription')}
            {/* CL-03: what the customer still owes or holds stays with them; say so before archiving. */}
            {archivingDue !== undefined && !isZeroDecimal(archivingDue) && (
              <span className="mt-2 block font-medium text-foreground">{t('customers.archiveDue', { amount: money(archivingDue, currency) })}</span>
            )}
            {archiving?.store_credit_balance && !isZeroDecimal(archiving.store_credit_balance) && (
              <span className="mt-2 block font-medium text-foreground">{t('customers.archiveStoreCredit', { amount: money(archiving.store_credit_balance, currency) })}</span>
            )}
          </>
        }
        confirmLabel={t('customers.archiveConfirm')}
        pending={archive.isPending}
        onConfirm={() => archiving && archive.mutate({ id: archiving.id }, { onSuccess: () => toast.success(t('customers.archivedDone', { name: archiving.name })), onError: (e) => toast.error(errorMessage(e)), onSettled: () => setArchiving(null) })}
      />
    </div>
  )
}
