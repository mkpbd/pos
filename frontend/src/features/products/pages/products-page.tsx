import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Link, useNavigate } from 'react-router'
import { ImageIcon, PencilIcon, PlusIcon, SearchIcon, SparklesIcon, TagIcon } from 'lucide-react'
import { ExportMenu } from '@/components/common/export-menu'
import { PageHeader } from '@/components/common/page-header'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { flattenCategoryTree, useCatalogList } from '@/features/catalog/api'
import { ImportButton } from '@/features/imports/components/import-button'
import { AI_HELP_PATH, aiSwitchedOn, MAX_BATCH_SUBJECTS } from '@/features/online-catalog/ai-help/model'
import { BULK_MAX_PRODUCTS, productListQuery, useProductsQuery, useRestoreProductMutation } from '@/features/products/api'
import { BulkEditDialog } from '@/features/products/components/bulk-edit-dialog'
import { errorMessage } from '@/i18n/api-errors'
import { useI18n, type I18n } from '@/i18n/use-i18n'
import { compareDecimal } from '@/lib/money'
import { useDebouncedValue } from '@/lib/use-debounced-value'

const ALL = 'all'

/** The lowest – highest selling price (one amount when they are equal), as `formatRange` printed it, in the current language. */
function priceRange(amounts: string[], money: I18n['money'], currency?: string): string {
  if (amounts.length === 0) return '—'
  const sorted = [...amounts].sort(compareDecimal)
  const min = sorted[0] as string
  const max = sorted[sorted.length - 1] as string
  return compareDecimal(min, max) === 0 ? money(min, currency) : `${money(min, currency)} – ${money(max)}`
}

export function ProductsPage() {
  const me = useAuth()
  const can = useCan()
  const { t, money } = useI18n()
  const canEdit = can('products.manage') && can('products.view_cost')
  // Online store staff without product editing still reach the web listing.
  const canListOnline = can('online_catalog.view')
  // AI2a: "Write AI drafts" for the chosen products (AI on, online_catalog.manage).
  const canWriteDrafts = aiSwitchedOn(me) && can('online_catalog.manage')
  const navigate = useNavigate()
  const [chosen, setChosen] = useState<{ id: string; name: string }[]>([])
  // SC10: "Edit selected" for product editors; the AI draft cap still applies to that button.
  const [bulkEditing, setBulkEditing] = useState(false)
  const selectionCap = canEdit ? BULK_MAX_PRODUCTS : MAX_BATCH_SUBJECTS
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [categoryId, setCategoryId] = useState(ALL)
  const [archived, setArchived] = useState(false)
  const debouncedSearch = useDebouncedValue(search)
  const categories = useCatalogList('categories')
  const tree = useMemo(() => flattenCategoryTree(categories.data ?? []), [categories.data])
  const currency = me.organization?.base_currency
  const restore = useRestoreProductMutation()

  const filters = { search: debouncedSearch || undefined, category_id: categoryId === ALL ? undefined : categoryId, archived }
  const { data, error, isPending, refetch } = useProductsQuery({ page, ...filters })
  const selectable = (canWriteDrafts || canEdit) && !archived ? (data?.items ?? []) : []
  const showSelect = selectable.length > 0
  const pageAllChosen = showSelect && selectable.every((p) => chosen.some((c) => c.id === p.id))
  const pageSomeChosen = selectable.some((p) => chosen.some((c) => c.id === p.id))
  const toggle = (product: { id: string; name: string }, on: boolean) =>
    setChosen((list) => (on ? (list.length >= selectionCap || list.some((c) => c.id === product.id) ? list : [...list, { id: product.id, name: product.name }]) : list.filter((c) => c.id !== product.id)))
  const togglePage = (on: boolean) =>
    setChosen((list) =>
      on
        ? [...list, ...selectable.filter((p) => !list.some((c) => c.id === p.id)).map((p) => ({ id: p.id, name: p.name }))].slice(0, selectionCap)
        : list.filter((c) => !selectable.some((p) => p.id === c.id)),
    )

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('products.title')}
        description={t('products.description')}
        actions={
          <>
            <ExportMenu list="products" title={t('products.export')} query={productListQuery(filters)} disabled={!data?.items.length} />
            <Button asChild variant="outline"><Link to="/products/labels"><TagIcon data-icon="inline-start" /> {t('products.printLabels')}</Link></Button>
            <ImportButton type="products" label={t('products.importProducts')} />
            <ImportButton type="price_update" label={t('products.updatePrices')} />
            {canEdit && (
              <Button asChild>
                <Link to="/products/new"><PlusIcon data-icon="inline-start" /> {t('products.new')}</Link>
              </Button>
            )}
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-full max-w-sm">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input aria-label={t('products.search')} placeholder={t('products.searchPlaceholder')} className="pl-8" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1) }} />
        </div>
        <Select value={categoryId} onValueChange={(v) => { setCategoryId(v); setPage(1) }}>
          <SelectTrigger aria-label={t('products.filter.category')} className="w-52"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{t('products.filter.allCategories')}</SelectItem>
            {tree.map((c) => <SelectItem key={c.id} value={c.id}>{c.path}</SelectItem>)}
          </SelectContent>
        </Select>
        <div className="flex items-center gap-2">
          <Switch id="show-archived" checked={archived} onCheckedChange={(v) => { setArchived(v); setPage(1) }} />
          <Label htmlFor="show-archived" className="font-normal">{t('products.filter.archived')}</Label>
        </div>
      </div>

      {(canWriteDrafts || canEdit) && chosen.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/40 p-2" role="region" aria-label={t('products.bulk.label')}>
          <span className="px-1 text-sm font-medium" aria-live="polite">{t(chosen.length >= selectionCap ? 'products.bulk.selectedMax' : 'products.bulk.selected', { count: chosen.length })}</span>
          {canEdit && (
            <Button size="sm" onClick={() => setBulkEditing(true)}>
              <PencilIcon data-icon="inline-start" /> {t('products.bulk.edit')}
            </Button>
          )}
          {canWriteDrafts && (
            <Button size="sm" variant={canEdit ? 'outline' : 'default'} disabled={chosen.length > MAX_BATCH_SUBJECTS} onClick={() => navigate(`${AI_HELP_PATH}?tab=drafts`, { state: { aiDraftProducts: chosen } })}>
              <SparklesIcon data-icon="inline-start" /> {t('products.bulk.aiDrafts')}
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => setChosen([])}>{t('products.bulk.clear')}</Button>
          {canEdit && <BulkEditDialog open={bulkEditing} onOpenChange={setBulkEditing} products={chosen} onDone={() => setChosen([])} />}
        </div>
      )}

      {isPending ? (
        <LoadingState rows={6} label={t('products.loading')} />
      ) : error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : data.items.length === 0 ? (
        <EmptyState
          title={archived ? t('products.empty.archived') : t('products.empty.none')}
          description={search ? t('products.empty.search') : undefined}
          action={canEdit && !archived && !search ? <Button asChild variant="outline"><Link to="/products/new">{t('products.empty.first')}</Link></Button> : undefined}
        />
      ) : (
        <>
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  {showSelect && (
                    <TableHead className="w-10">
                      <Checkbox aria-label={t('products.selectPage')} checked={pageAllChosen ? true : pageSomeChosen ? 'indeterminate' : false} onCheckedChange={(v) => togglePage(v === true)} />
                    </TableHead>
                  )}
                  <TableHead className="w-14"><span className="sr-only">{t('products.col.image')}</span></TableHead>
                  <TableHead>{t('products.col.product')}</TableHead>
                  <TableHead className="hidden md:table-cell">{t('products.col.category')}</TableHead>
                  <TableHead className="text-right">{t('products.col.price')}</TableHead>
                  <TableHead className="hidden sm:table-cell">{t('products.col.variants')}</TableHead>
                  <TableHead>{t('products.col.status')}</TableHead>
                  {canEdit && !archived && <TableHead className="text-right"><span className="sr-only">{t('products.col.actions')}</span></TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((product) => {
                  const first = product.variants[0]
                  const thumb = product.images[0]?.url
                  return (
                    <TableRow key={product.id} data-state={chosen.some((c) => c.id === product.id) ? 'selected' : undefined}>
                      {showSelect && (
                        <TableCell>
                          <Checkbox
                            aria-label={t('products.select', { name: product.name })}
                            checked={chosen.some((c) => c.id === product.id)}
                            disabled={chosen.length >= selectionCap && !chosen.some((c) => c.id === product.id)}
                            onCheckedChange={(v) => toggle(product, v === true)}
                          />
                        </TableCell>
                      )}
                      <TableCell>
                        {thumb ? (
                          <img src={thumb} alt="" className="size-10 rounded object-cover" loading="lazy" />
                        ) : (
                          <div className="flex size-10 items-center justify-center rounded bg-muted"><ImageIcon className="size-4 text-muted-foreground" aria-hidden /></div>
                        )}
                      </TableCell>
                      <TableCell>
                        {canEdit && !product.archived_at ? (
                          <Link to={`/products/${product.id}`} className="font-medium underline-offset-4 hover:underline">{product.name}</Link>
                        ) : canListOnline && !product.archived_at ? (
                          <Link to={`/products/${product.id}/online-store`} className="font-medium underline-offset-4 hover:underline">{product.name}</Link>
                        ) : (
                          <span className="font-medium">{product.name}</span>
                        )}
                        <div className="font-mono text-xs text-muted-foreground">
                          {first?.sku}{product.variants.length > 1 && ` +${product.variants.length - 1}`}
                          {product.type === 'service' && <Badge variant="outline" className="ml-2">{t('products.service')}</Badge>}
                        </div>
                      </TableCell>
                      <TableCell className="hidden text-sm text-muted-foreground md:table-cell">
                        {product.category?.name ?? '—'}
                        {!!product.extra_categories?.length && <span title={product.extra_categories.map((c) => c.name).join(', ')}> +{product.extra_categories.length}</span>}
                      </TableCell>
                      <TableCell className="text-right font-mono text-sm whitespace-nowrap">{priceRange(product.variants.map((v) => v.selling_price), money, currency)}</TableCell>
                      <TableCell className="hidden sm:table-cell">{product.variants.length}</TableCell>
                      <TableCell>
                        {product.archived_at ? (
                          canEdit ? (
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={restore.isPending}
                              onClick={() => restore.mutate(product.id, { onSuccess: (p) => toast.success(t('products.restored', { name: p.name })), onError: (e) => toast.error(errorMessage(e)) })}
                            >
                              {t('products.restore')}
                            </Button>
                          ) : (
                            <Badge variant="outline">{t('products.status.archived')}</Badge>
                          )
                        ) : (
                          <Badge variant={product.is_active ? 'success' : 'outline'}>{product.is_active ? t('products.status.active') : t('products.status.inactive')}</Badge>
                        )}
                      </TableCell>
                      {canEdit && !archived && (
                        <TableCell className="text-right">
                          {!product.archived_at && (
                            <Button asChild variant="outline" size="sm">
                              <Link to={`/products/${product.id}`} aria-label={t('products.editNamed', { name: product.name })}>
                                <PencilIcon data-icon="inline-start" /> {t('products.edit')}
                              </Link>
                            </Button>
                          )}
                        </TableCell>
                      )}
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>
          <PaginationBar pagination={data.pagination} onPageChange={setPage} />
        </>
      )}
    </div>
  )
}
