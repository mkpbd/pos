import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { ArchiveIcon, ArchiveRestoreIcon, FileTextIcon, PencilIcon, PlusIcon, SearchIcon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { ExportMenu } from '@/components/common/export-menu'
import { PageHeader } from '@/components/common/page-header'
import { PageItem, PageItems, PagePart } from '@/components/common/page-part'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { ImportButton } from '@/features/imports/components/import-button'
import { useSupplierBalancesQuery } from '@/features/purchasing/api'
import { SupplierStatementSheet } from '@/features/purchasing/pages/payment-pages'
import { supplierListQuery, useArchiveSupplierMutation, useSuppliersQuery, type Supplier } from '@/features/suppliers/api'
import { SupplierDialog } from '@/features/suppliers/components/supplier-dialog'
import { errorMessage } from '@/i18n/api-errors'
import { useI18n } from '@/i18n/use-i18n'
import { useDebouncedValue } from '@/lib/use-debounced-value'

export function SuppliersPage() {
  const me = useAuth()
  const can = useCan()
  const { t, money } = useI18n()
  const canManage = can('suppliers.manage')
  const canViewAccounts = can('purchases.view')
  // SU-09: search, archived and page live in the URL, so coming back from a supplier keeps them.
  const [params, setParams] = useSearchParams()
  const search = params.get('q') ?? ''
  const archived = params.get('archived') === '1'
  const page = Math.max(1, Number(params.get('page')) || 1)
  const setFilters = (next: { q?: string; archived?: boolean; page?: number }) => {
    const merged = { q: search, archived, page, ...next }
    setParams(
      Object.fromEntries(
        Object.entries({ q: merged.q || undefined, archived: merged.archived ? '1' : undefined, page: merged.page > 1 ? String(merged.page) : undefined })
          .filter((entry): entry is [string, string] => entry[1] !== undefined),
      ),
      { replace: true },
    )
  }
  const setPage = (next: number) => setFilters({ page: next })
  const [editing, setEditing] = useState<Supplier | null | undefined>(undefined)
  const [archiving, setArchiving] = useState<Supplier | null>(null)
  const [statementFor, setStatementFor] = useState<string | null>(null)
  // SU-06: ids being restored; only their own Restore buttons wait.
  const [restoring, setRestoring] = useState<string[]>([])
  const debouncedSearch = useDebouncedValue(search)
  const archive = useArchiveSupplierMutation()
  const filters = { search: debouncedSearch || undefined, archived }
  const { data, error, isPending, refetch } = useSuppliersQuery({ page, ...filters })
  const balances = useSupplierBalancesQuery(data?.items.map((s) => s.id) ?? [], canViewAccounts)
  const currency = me.organization?.base_currency
  const showActions = canManage || canViewAccounts
  // SU-03: archiving blocks payments and receipts for the supplier, so show what is still open.
  const archivingBalance = archiving && canViewAccounts ? balances.data?.[archiving.id] : undefined

  const restore = (s: Supplier) => {
    setRestoring((ids) => [...ids, s.id])
    archive
      .mutateAsync({ id: s.id, restore: true })
      .then(() => toast.success(t('suppliers.restored', { name: s.name })))
      .catch((e: unknown) => toast.error(errorMessage(e)))
      .finally(() => setRestoring((ids) => ids.filter((id) => id !== s.id)))
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('suppliers.title')}
        description={t('suppliers.description')}
        actions={
          <>
            <PageItem id="export"><ExportMenu list="suppliers" title={t('suppliers.export')} query={supplierListQuery(filters)} disabled={!data?.items.length} /></PageItem>
            <PageItem id="import">{(words) => <ImportButton type="suppliers" label={words(t('suppliers.import'))} />}</PageItem>
            {canManage && <PageItem id="create">{(words) => <Button onClick={() => setEditing(null)}><PlusIcon data-icon="inline-start" /> {words(t('suppliers.new'))}</Button>}</PageItem>}
          </>
        }
      />
      <PagePart id="filters">
        <PageItems className="flex flex-wrap items-center gap-3">
          <PageItem id="search">
            {(words) => (
              <div className="relative w-full max-w-sm">
                <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <Input aria-label={words(t('suppliers.search'))} placeholder={words(t('suppliers.searchPlaceholder'))} className="pl-8" value={search} onChange={(e) => setFilters({ q: e.target.value, page: 1 })} />
              </div>
            )}
          </PageItem>
          <PageItem id="archived">
            {(words) => (
              <div className="flex items-center gap-2">
                <Switch id="suppliers-archived" checked={archived} onCheckedChange={(v) => setFilters({ archived: v, page: 1 })} />
                <Label htmlFor="suppliers-archived" className="font-normal">{words(t('suppliers.archived'))}</Label>
              </div>
            )}
          </PageItem>
        </PageItems>
      </PagePart>

      <PagePart id="table">
        {isPending ? (
          <LoadingState rows={5} label={t('suppliers.loading')} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : data.items.length === 0 ? (
          // UX-SU-05: say why the list is empty, and offer the next step.
          search.trim() ? (
            <EmptyState title={t('suppliers.noMatch', { search: search.trim() })} action={<Button variant="outline" onClick={() => setFilters({ q: '', page: 1 })}>{t('suppliers.clearSearch')}</Button>} />
          ) : archived ? (
            <EmptyState title={t('suppliers.emptyArchived')} />
          ) : (
            <EmptyState title={t('suppliers.emptyNone')} action={canManage ? <Button variant="outline" onClick={() => setEditing(null)}><PlusIcon data-icon="inline-start" /> {t('suppliers.new')}</Button> : undefined} />
          )
        ) : (
          <>
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead column="code">{t('suppliers.col.code')}</TableHead>
                    <TableHead column="name">{t('suppliers.col.name')}</TableHead>
                    <TableHead column="contact" className="hidden md:table-cell">{t('suppliers.col.contact')}</TableHead>
                    <TableHead column="terms" className="hidden sm:table-cell">{t('suppliers.col.terms')}</TableHead>
                    <TableHead column="balance" className="hidden text-right lg:table-cell">{canViewAccounts ? t('suppliers.col.balanceOwed') : t('suppliers.col.openingBalance')}</TableHead>
                    <TableHead column="status">{t('suppliers.col.status')}</TableHead>
                    {showActions && <TableHead column="actions" className="w-32"><span className="sr-only">{t('suppliers.col.actions')}</span></TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((s) => (
                    <TableRow key={s.id}>
                      <TableCell column="code" className="font-mono text-xs">{s.code}</TableCell>
                      <TableCell column="name" className="font-medium"><Link to={`/suppliers/${s.id}`} className="underline-offset-4 hover:underline">{s.name}</Link></TableCell>
                      <TableCell column="contact" className="hidden text-sm text-muted-foreground md:table-cell">{[s.contact_person, s.phone].filter(Boolean).join(' · ') || '—'}</TableCell>
                      <TableCell column="terms" className="hidden sm:table-cell">{s.payment_terms_days ? t('suppliers.terms.days', { days: String(s.payment_terms_days) }) : t('suppliers.terms.cash')}</TableCell>
                      <TableCell column="balance" className="hidden text-right font-mono text-sm lg:table-cell">
                        {canViewAccounts ? (balances.data?.[s.id] !== undefined ? money(balances.data[s.id], currency) : '…') : money(s.opening_balance, currency)}
                      </TableCell>
                      <TableCell column="status">{s.archived_at ? <Badge variant="outline">{t('suppliers.status.archived')}</Badge> : <Badge variant={s.is_active ? 'success' : 'outline'}>{s.is_active ? t('suppliers.status.active') : t('suppliers.status.inactive')}</Badge>}</TableCell>
                      {showActions && (
                        <TableCell column="actions" className="text-right">
                          {canViewAccounts && (
                            <Button variant="ghost" size="icon-sm" aria-label={t('suppliers.action.statement', { name: s.name })} title={t('suppliers.action.statement', { name: s.name })} onClick={() => setStatementFor(s.id)}><FileTextIcon /></Button>
                          )}
                          {!canManage ? null : s.archived_at ? (
                            <Button variant="ghost" size="icon-sm" aria-label={t('suppliers.action.restore', { name: s.name })} title={t('suppliers.action.restore', { name: s.name })} disabled={restoring.includes(s.id)} onClick={() => restore(s)}>
                              <ArchiveRestoreIcon />
                            </Button>
                          ) : (
                            <>
                              <Button variant="ghost" size="icon-sm" aria-label={t('suppliers.action.edit', { name: s.name })} title={t('suppliers.action.edit', { name: s.name })} onClick={() => setEditing(s)}><PencilIcon /></Button>
                              <Button variant="ghost" size="icon-sm" aria-label={t('suppliers.action.archive', { name: s.name })} title={t('suppliers.action.archive', { name: s.name })} onClick={() => setArchiving(s)}><ArchiveIcon /></Button>
                            </>
                          )}
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <PagePart id="pagination"><PaginationBar pagination={data.pagination} onPageChange={setPage} /></PagePart>
          </>
        )}
      </PagePart>

      {canManage && <SupplierDialog supplier={editing ?? null} open={editing !== undefined} onOpenChange={(o) => !o && setEditing(undefined)} />}
      <ConfirmDialog
        open={archiving !== null}
        onOpenChange={(o) => !o && setArchiving(null)}
        title={t('suppliers.archiveTitle', { name: archiving?.name ?? '' })}
        description={
          <>
            {t('suppliers.archiveDescription')}
            {archivingBalance !== undefined && Number(archivingBalance) !== 0 && (
              <span className="mt-2 block font-medium text-foreground">{t('suppliers.archiveBalance', { amount: money(archivingBalance, currency) })}</span>
            )}
          </>
        }
        confirmLabel={t('suppliers.archiveConfirm')}
        pending={archive.isPending}
        onConfirm={() => archiving && archive.mutate({ id: archiving.id }, { onSuccess: () => toast.success(t('suppliers.archivedToast', { name: archiving.name })), onError: (e) => toast.error(errorMessage(e)), onSettled: () => setArchiving(null) })}
      />
      {canViewAccounts && <SupplierStatementSheet supplierId={statementFor} onOpenChange={(o) => !o && setStatementFor(null)} />}
    </div>
  )
}
