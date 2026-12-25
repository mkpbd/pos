import { useState } from 'react'
import { PencilIcon, PlusIcon, SearchIcon, WarehouseIcon } from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { PageItem, PagePart } from '@/components/common/page-part'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useCan } from '@/features/auth/use-auth'
import { useBranchesQuery, type Branch } from '@/features/branches/api'
import { BranchFormDialog } from '@/features/branches/components/branch-form-dialog'
import { StoresSheet } from '@/features/branches/components/stores-sheet'
import { useT } from '@/i18n/use-i18n'
import { useDebouncedValue } from '@/lib/use-debounced-value'

export function BranchesPage() {
  const can = useCan()
  const t = useT()
  const canManage = can('branches.manage')
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const debouncedSearch = useDebouncedValue(search)
  const [formBranch, setFormBranch] = useState<Branch | null | undefined>(undefined)
  const [storesBranchId, setStoresBranchId] = useState<string | null>(null)

  const { data, error, isPending, refetch } = useBranchesQuery({ page, search: debouncedSearch || undefined })
  const storesBranch = data?.items.find((b) => b.id === storesBranchId) ?? null

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('branches.title')}
        description={t('branches.description')}
        actions={
          canManage && (
            <PageItem id="create">
              {(words) => (
                <Button onClick={() => setFormBranch(null)}>
                  <PlusIcon data-icon="inline-start" /> {words(t('branches.new'))}
                </Button>
              )}
            </PageItem>
          )
        }
      />

      <PagePart id="filters">
        <PageItem id="search">
          {(words) => (
            <div className="relative max-w-sm">
              <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input
                aria-label={words(t('branches.search'))}
                placeholder={words(t('branches.searchPlaceholder'))}
                className="pl-8"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value)
                  setPage(1)
                }}
              />
            </div>
          )}
        </PageItem>
      </PagePart>

      <PagePart id="table">
        {isPending ? (
          <LoadingState rows={4} label={t('branches.loading')} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : data.items.length === 0 ? (
          <EmptyState title={t('branches.empty')} description={search ? t('branches.emptySearch') : undefined} />
        ) : (
          <>
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead column="code">{t('branches.col.code')}</TableHead>
                    <TableHead column="name">{t('branches.col.name')}</TableHead>
                    <TableHead column="phone" className="hidden md:table-cell">{t('branches.col.phone')}</TableHead>
                    <TableHead column="stores">{t('branches.col.stores')}</TableHead>
                    <TableHead column="status">{t('branches.col.status')}</TableHead>
                    <TableHead column="actions" className="w-24 text-right">
                      <span className="sr-only">{t('branches.col.actions')}</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((branch) => (
                    <TableRow key={branch.id}>
                      <TableCell column="code" className="font-mono text-xs">{branch.code}</TableCell>
                      <TableCell column="name" className="font-medium">
                        {branch.name}
                        {branch.allow_negative_stock && <Badge variant="outline" className="ml-2">{t('branches.negativeStock')}</Badge>}
                      </TableCell>
                      <TableCell column="phone" className="hidden text-muted-foreground md:table-cell">{branch.phone ?? '—'}</TableCell>
                      <TableCell column="stores">{branch.stores.length}</TableCell>
                      <TableCell column="status">
                        <Badge variant={branch.is_active ? 'success' : 'outline'}>{branch.is_active ? t('branches.active') : t('branches.inactive')}</Badge>
                      </TableCell>
                      <TableCell column="actions" className="text-right">
                        <Button variant="ghost" size="icon-sm" aria-label={t('branches.storesOf', { name: branch.name })} onClick={() => setStoresBranchId(branch.id)}>
                          <WarehouseIcon />
                        </Button>
                        {canManage && (
                          <Button variant="ghost" size="icon-sm" aria-label={t('branches.edit', { name: branch.name })} onClick={() => setFormBranch(branch)}>
                            <PencilIcon />
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <PagePart id="pagination"><PaginationBar pagination={data.pagination} onPageChange={setPage} /></PagePart>
          </>
        )}
      </PagePart>

      {canManage && (
        <BranchFormDialog open={formBranch !== undefined} onOpenChange={(open) => !open && setFormBranch(undefined)} branch={formBranch ?? null} />
      )}
      <StoresSheet branch={storesBranch} canManage={canManage} onOpenChange={(open) => !open && setStoresBranchId(null)} />
    </div>
  )
}
