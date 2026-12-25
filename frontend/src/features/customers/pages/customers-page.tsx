import { useState, type ReactNode } from 'react'
import { ArchiveIcon, ArchiveRestoreIcon, FileTextIcon, PencilIcon, PlusIcon, SearchIcon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { ColumnTable, type TableColumn } from '@/components/common/column-table'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { ExportMenu } from '@/components/common/export-menu'
import { PageHeader } from '@/components/common/page-header'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { AppPage, type AppPageParts } from '@/features/app-designs/app-page'
import type { FieldId } from '@/features/app-designs/define-page'
import type { PartView } from '@/features/app-designs/part-view'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { CatalogRecordDialog } from '@/features/catalog/components/catalog-record-dialog'
import { ImportButton } from '@/features/imports/components/import-button'
import {
  customerListQuery,
  useArchiveCustomerMutation,
  useCustomerGroupsQuery,
  useCustomersQuery,
  useDeleteCustomerGroupMutation,
  useSaveCustomerGroupMutation,
  type Customer,
  type CustomerGroup,
} from '@/features/customers/api'
import { CustomerAccountSheet } from '@/features/customers/components/customer-account-sheet'
import { CustomerDialog } from '@/features/customers/components/customer-dialog'
import { customersListPage } from '@/features/customers/pages/customers-page.design'
import { useLoyaltyBalancesQuery, useLoyaltySettingsQuery } from '@/features/loyalty/api'
import { useCustomerBalancesQuery } from '@/features/sales/api'
import { errorMessage } from '@/i18n/api-errors'
import { useI18n } from '@/i18n/use-i18n'
import { decimalPattern, isZeroDecimal } from '@/lib/money'
import { useDebouncedValue } from '@/lib/use-debounced-value'
import { pageFrom, useUrlFilters } from '@/lib/use-url-filters'

const ALL = 'all'
/** price_level: null = Retail (the dialog's "none" choice). */
type GroupValues = { name: string; description: string | null; discount_percent: string; price_level: 'wholesale' | null }

function GroupsTab({ canManage, part }: { canManage: boolean; part: PartView<FieldId<typeof customersListPage, 'groups'>> }) {
  const { t, money } = useI18n()
  const groups = useCustomerGroupsQuery()
  const save = useSaveCustomerGroupMutation()
  const remove = useDeleteCustomerGroupMutation()
  const [editing, setEditing] = useState<CustomerGroup | null | undefined>(undefined)
  const [defaults, setDefaults] = useState<GroupValues>({ name: '', description: null, discount_percent: '0', price_level: null })
  const [deleting, setDeleting] = useState<CustomerGroup | null>(null)

  const open = (g: CustomerGroup | null) => {
    setDefaults({ name: g?.name ?? '', description: g?.description ?? null, discount_percent: g?.discount_percent ?? '0', price_level: g?.price_level === 'wholesale' ? 'wholesale' : null })
    setEditing(g)
  }

  const columns: TableColumn<CustomerGroup>[] = [
    { id: 'name', head: t('customers.groups.col.name'), cellProps: { className: 'font-medium' }, cell: (g) => <>{g.name}<div className="text-xs text-muted-foreground">{g.description}</div></> },
    { id: 'discount', head: t('customers.groups.col.discount'), cell: (g) => <>{money(g.discount_percent)} %</> },
    { id: 'price_level', head: t('customers.groups.col.priceLevel'), cell: (g) => (g.price_level === 'wholesale' ? <Badge variant="info">{t('customers.groups.wholesale')}</Badge> : t('customers.groups.retail')) },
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
        <ColumnTable columns={part.columns(columns)} rows={groups.data} />
      )}

      <CatalogRecordDialog<GroupValues>
        open={editing !== undefined}
        onOpenChange={(o) => !o && setEditing(undefined)}
        title={editing ? t('customers.groups.edit', { name: editing.name }) : t('customers.groups.newTitle')}
        fields={[
          { name: 'name', label: t('customers.groups.name'), type: 'text', rules: { required: 'customers.validation.required' } },
          { name: 'description', label: t('customers.groups.description'), type: 'text' },
          { name: 'discount_percent', label: t('customers.groups.discount'), type: 'text', inputMode: 'decimal', rules: { pattern: { value: decimalPattern(2), message: 'customers.validation.percent' } } },
          { name: 'price_level', label: t('customers.groups.priceLevel'), type: 'select', noneLabel: t('customers.groups.retail'), options: [{ value: 'wholesale', label: t('customers.groups.wholesale') }], hint: t('customers.groups.wholesaleHint') },
        ]}
        defaultValues={defaults}
        submitLabel={editing ? t('customers.groups.saveChanges') : t('customers.groups.create')}
        isPending={save.isPending}
        onSubmit={(values) => save.mutateAsync({ id: editing?.id, input: { ...values, discount_percent: values.discount_percent || '0', price_level: values.price_level ?? 'retail' } }).then((g) => toast.success(t('customers.groups.saved', { name: g.name })))}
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

export function CustomersPage() {
  const me = useAuth()
  const { t, money } = useI18n()
  const can = useCan()
  const canCreate = can('customers.create')
  const canManage = can('customers.manage')
  const currency = me.organization?.base_currency
  // CL-04: search, group, archived and page live in the URL, so a reload or a shared link keeps them.
  const [params, setFilters] = useUrlFilters({ search: '', group: ALL, archived: '', page: '1' })
  const { search } = params
  const groupId = params.group
  const archived = params.archived === '1'
  const page = pageFrom(params.page)
  const setPage = (next: number) => setFilters({ page: String(next) })
  const [tab, setTab] = useState('customers')
  const [editing, setEditing] = useState<Customer | null | undefined>(undefined)
  const [archiving, setArchiving] = useState<Customer | null>(null)
  const [account, setAccount] = useState<Customer | null>(null)
  const debouncedSearch = useDebouncedValue(search)
  const groups = useCustomerGroupsQuery()
  const archive = useArchiveCustomerMutation()
  const filters = { search: debouncedSearch || undefined, customer_group_id: groupId === ALL ? undefined : groupId, archived }
  // UX-CL-04: an empty list because of the filters offers a way back.
  const filtered = search.trim() !== '' || groupId !== ALL || archived
  const clearFilters = () => setFilters({ search: '', group: ALL, archived: '', page: '1' })
  const { data, error, isPending, refetch } = useCustomersQuery({ page, ...filters })
  const canSeeBalances = can('sales.view')
  const balances = useCustomerBalancesQuery(data?.items.map((c) => c.id) ?? [], canSeeBalances)
  const archivingDue = archiving ? balances.data?.[archiving.id] : undefined
  const loyaltyOn = useLoyaltySettingsQuery().data?.is_enabled === true
  const points = useLoyaltyBalancesQuery(data?.items.map((c) => c.id) ?? [], loyaltyOn)
  // POS1b: list rows carry store_credit_balance; the column shows only when someone on the page has credit.
  const showStoreCredit = can('store_credit.view') && (data?.items ?? []).some((c) => c.store_credit_balance !== undefined && !isZeroDecimal(c.store_credit_balance))

  const columns: TableColumn<Customer>[] = [
    { id: 'customer', head: t('customers.col.customer'), cell: (c) => <><div className="font-medium">{c.name}</div><div className="font-mono text-xs text-muted-foreground">{c.code}</div></> },
    { id: 'phone', head: t('customers.col.phone'), cellProps: { className: 'font-mono text-sm' }, cell: (c) => c.phone ?? '—' },
    { id: 'group', head: t('customers.col.group'), headProps: { className: 'hidden md:table-cell' }, cellProps: { className: 'hidden md:table-cell' }, cell: (c) => (c.group ? `${c.group.name} (${money(c.group.discount_percent)} %)` : '—') },
    { id: 'credit_limit', head: t('customers.col.creditLimit'), headProps: { className: 'hidden lg:table-cell text-right' }, cellProps: { className: 'hidden text-right font-mono text-sm lg:table-cell' }, cell: (c) => (c.credit_limit === '0.00' ? t('customers.noCredit') : money(c.credit_limit, currency)) },
  ]
  if (canSeeBalances) {
    columns.push({ id: 'balance', head: t('customers.col.balance'), headProps: { className: 'text-right' }, cellProps: { className: 'text-right font-mono text-sm' }, cell: (c) => (balances.data?.[c.id] !== undefined ? money(balances.data[c.id], currency) : '…') })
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
      cell: (c) => (
        <>
          <Button variant="ghost" size="icon-sm" aria-label={t('customers.accountOf', { name: c.name })} onClick={() => setAccount(c)}><FileTextIcon /></Button>
          {canManage && (c.archived_at ? (
              <Button variant="ghost" size="icon-sm" aria-label={t('customers.restore', { name: c.name })} onClick={() => archive.mutate({ id: c.id, restore: true }, { onSuccess: () => toast.success(t('customers.restored', { name: c.name })), onError: (e) => toast.error(errorMessage(e)) })}>
                <ArchiveRestoreIcon />
              </Button>
            ) : (
              <>
                <Button variant="ghost" size="icon-sm" aria-label={t('customers.edit', { name: c.name })} onClick={() => setEditing(c)}><PencilIcon /></Button>
                <Button variant="ghost" size="icon-sm" aria-label={t('customers.archive', { name: c.name })} onClick={() => setArchiving(c)}><ArchiveIcon /></Button>
              </>
            ))}
        </>
      ),
    },
  )

  /** A tab's part in a page design: with its tab only; on the canvas both tabs' parts show. */
  const inTab = (part: { designed: boolean; canvas: boolean }, value: string) => !part.designed || part.canvas || tab === value
  /** The part that is the tab's panel in a page design. */
  const panel = (part: { designed: boolean; canvas: boolean }, value: string, content: ReactNode) =>
    part.designed ? <TabsContent value={value} forceMount={part.canvas || undefined}>{content}</TabsContent> : content

  const parts: AppPageParts<typeof customersListPage> = {
    header: (part) => (
      <PageHeader
        title={part.mark('title', part.label('title', t('customers.title')))}
        description={part.shows('description') && part.mark('description', part.label('description', t('customers.description')))}
        actions={part.arrange({
          export: part.mark('export', <ExportMenu list="customers" title={t('customers.export')} query={customerListQuery(filters)} disabled={!data?.items.length} />),
          import: part.mark('import', <ImportButton type="customers" label={part.label('import', t('customers.import'))} />),
          create: canCreate && part.mark('create', <Button onClick={() => setEditing(null)}><PlusIcon data-icon="inline-start" /> {part.label('create', t('customers.new'))}</Button>),
        })}
      />
    ),
    tabs: (part) => (
      <TabsList>
        {part.arrange({
          customers: <TabsTrigger value="customers" {...part.item('customers')}>{part.label('customers', t('customers.tab.customers'))}</TabsTrigger>,
          groups: <TabsTrigger value="groups" {...part.item('groups')}>{part.label('groups', t('customers.tab.groups'))}</TabsTrigger>,
        })}
      </TabsList>
    ),
    filters: (part) =>
      inTab(part, 'customers') && (
        <div className="flex flex-wrap items-center gap-3">
          {part.arrange({
            search: (
              <div className="relative w-full max-w-sm" {...part.item('search')}>
                <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <Input aria-label={part.label('search', t('customers.search'))} placeholder={part.label('search', t('customers.searchPlaceholder'))} className="pl-8" value={search} onChange={(e) => setFilters({ search: e.target.value, page: '1' })} />
              </div>
            ),
            group: (
              <Select value={groupId} onValueChange={(v) => setFilters({ group: v, page: '1' })}>
                <SelectTrigger aria-label={t('customers.filterGroup')} className="w-44" {...part.item('group')}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>{t('customers.allGroups')}</SelectItem>
                  {(groups.data ?? []).map((g) => <SelectItem key={g.id} value={g.id}>{g.name}</SelectItem>)}
                </SelectContent>
              </Select>
            ),
            archived: (
              <div className="flex items-center gap-2" {...part.item('archived')}>
                <Switch id="customers-archived" checked={archived} onCheckedChange={(v) => setFilters({ archived: v ? '1' : '', page: '1' })} />
                <Label htmlFor="customers-archived" className="font-normal">{part.label('archived', t('customers.archived'))}</Label>
              </div>
            ),
          })}
        </div>
      ),
    table: (part) =>
      panel(
        part,
        'customers',
        isPending ? (
          <LoadingState rows={5} label={t('customers.loading')} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : data.items.length === 0 ? (
          filtered
            ? <EmptyState title={t('purchasing.filter.noMatch')} action={<Button variant="outline" onClick={clearFilters}>{t('purchasing.filter.clear')}</Button>} />
            : <EmptyState title={t('customers.empty')} />
        ) : (
          <ColumnTable columns={part.columns(columns)} rows={data.items} />
        ),
      ),
    pagination: (part) => inTab(part, 'customers') && !error && !!data?.items.length && <PaginationBar pagination={data.pagination} onPageChange={setPage} />,
    groups: (part) => panel(part, 'groups', <GroupsTab canManage={canManage} part={part} />),
  }

  return (
    <div className="flex flex-col gap-6">
      <AppPage page={customersListPage} parts={parts} frame={(content) => <Tabs value={tab} onValueChange={setTab}>{content}</Tabs>}>
        {(part) => (
          <>
            {part('header')}
            <Tabs value={tab} onValueChange={setTab}>
              {part('tabs')}
              <TabsContent value="customers" className="flex flex-col gap-4 pt-4">
                {part('filters')}
                {part('table')}
                {part('pagination')}
              </TabsContent>
              <TabsContent value="groups" className="pt-4">
                {part('groups')}
              </TabsContent>
            </Tabs>
          </>
        )}
      </AppPage>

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
