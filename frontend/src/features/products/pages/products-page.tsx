import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { ArchiveIcon, ImageIcon, PackageXIcon, PencilIcon, PlusIcon, SearchIcon, SparklesIcon, TagIcon, Trash2Icon, TriangleAlertIcon, UploadIcon, XIcon } from 'lucide-react'
import { ExportMenu } from '@/components/common/export-menu'
import { PageHeader } from '@/components/common/page-header'
import { PaginationBar } from '@/components/common/pagination-bar'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { PageItem, PageItems, PagePart } from '@/components/common/page-part'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { flattenCategoryTree, useCatalogList } from '@/features/catalog/api'
import { IMPORT_TYPES } from '@/features/imports/api'
import type { LabelsLocationState } from '@/features/labels/pages/labels-page'
import { AI_HELP_PATH, aiSwitchedOn, MAX_BATCH_SUBJECTS } from '@/features/online-catalog/ai-help/model'
import { BULK_MAX_PRODUCTS, productListQuery, useBulkArchiveProductsMutation, useBulkUpdateProductsMutation, useProductsQuery, useRestoreProductMutation, useStockAlertCounts, type Product, type ProductListParams, type ProductSort } from '@/features/products/api'
import { priceRange, stockOf } from '@/features/products/product-stock'
import { PurgeProductDialog } from '@/features/products/components/purge-product-dialog'
import { BulkEditDialog } from '@/features/products/components/bulk-edit-dialog'
import { CategoryFilter } from '@/features/products/components/category-filter'
import { errorMessage } from '@/i18n/api-errors'
import { useI18n } from '@/i18n/use-i18n'
import { useDebouncedValue } from '@/lib/use-debounced-value'
import { cn } from '@/lib/utils'

const ALL = 'all'
const STATUSES = ['active', 'inactive', 'archived'] as const
const SORTS: ProductSort[] = ['-name', '-created_at', '-updated_at']

/** A choice from the address, or undefined when it is missing or not one of them. */
const oneOf = <T extends string>(value: string | null, choices: readonly T[]): T | undefined => choices.find((c) => c === value)

/** "Import" with the two product imports; only for users who may run them. */
function ImportMenu({ label }: { label: string }) {
  const can = useCan()
  const { t } = useI18n()
  const items = ([['products', t('products.importProducts')], ['price_update', t('products.updatePrices')]] as const).filter(([type]) => can(IMPORT_TYPES[type].permission))
  if (!items.length) return null
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline"><UploadIcon data-icon="inline-start" /> {label}</Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {items.map(([type, label]) => (
          <DropdownMenuItem key={type} asChild><Link to={`/imports/new?type=${type}`}>{label}</Link></DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** A phone row: the first line, a full-width break, then the second line (`max-md:order-2`). */
const ROW = "max-md:flex max-md:flex-wrap max-md:items-center max-md:gap-x-3 max-md:gap-y-2 max-md:p-3 max-md:before:order-1 max-md:before:w-full max-md:before:content-['']"

export function ProductsPage() {
  const me = useAuth()
  const can = useCan()
  const { t, money } = useI18n()
  const canEdit = can('products.manage') && can('products.view_cost')
  // Online store staff without product editing still reach the web listing.
  const canListOnline = can('online_catalog.view')
  // AI2a: "Write AI drafts" for the chosen products (AI on, online_catalog.manage).
  const canWriteDrafts = aiSwitchedOn(me) && can('online_catalog.manage')
  // UX-PC-04: anyone who sees products can print labels for the ticked ones.
  const canPrint = can('products.view')
  const navigate = useNavigate()
  const [chosen, setChosen] = useState<{ id: string; name: string; variantIds: string[] }[]>([])
  // SC10: "Edit selected" for product editors; the AI draft cap still applies to that button.
  const [bulkEditing, setBulkEditing] = useState(false)
  const selectionCap = canEdit ? BULK_MAX_PRODUCTS : MAX_BATCH_SUBJECTS
  const canSeeStock = can('inventory.view')
  // UX2: the filters and the page live in the address, so Back from a product returns to the same list.
  const [params, setParams] = useSearchParams()
  const urlSearch = params.get('search') ?? ''
  const categoryId = params.get('category') ?? ALL
  const brandId = params.get('brand') ?? ALL
  const status = oneOf(params.get('status'), STATUSES) ?? ALL
  const stock = canSeeStock ? oneOf(params.get('stock'), ['low', 'out'] as const) : undefined
  const sort = oneOf(params.get('sort'), SORTS)
  const page = Math.max(1, Math.trunc(Number(params.get('page'))) || 1)
  const archived = status === 'archived'
  /** Changes the address; another filter starts at the first page again. */
  const change = (next: Record<string, string | undefined>) =>
    setParams((current) => {
      const copy = new URLSearchParams(current)
      for (const [key, value] of Object.entries({ page: undefined, ...next })) {
        if (value && value !== ALL) copy.set(key, value)
        else copy.delete(key)
      }
      return copy
    }, { replace: true })
  const [search, setSearch] = useState(urlSearch)
  const debouncedSearch = useDebouncedValue(search).trim()
  // The address changed by itself (menu link, Clear filters): the box follows it.
  const [seenSearch, setSeenSearch] = useState(urlSearch)
  if (seenSearch !== urlSearch) {
    setSeenSearch(urlSearch)
    if (urlSearch !== debouncedSearch) setSearch(urlSearch)
  }
  useEffect(() => {
    // Only once typing has stopped, so a cleared box is not written back from the delayed value.
    if (debouncedSearch === search.trim() && debouncedSearch !== urlSearch) change({ search: debouncedSearch })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedSearch, search])
  const categories = useCatalogList('categories')
  const brands = useCatalogList('brands')
  const tree = useMemo(() => flattenCategoryTree(categories.data ?? []), [categories.data])
  const currency = me.organization?.base_currency
  const restore = useRestoreProductMutation()
  // PC-09: only the rows being restored wait (one shared mutation would disable every row).
  const [restoring, setRestoring] = useState<string[]>([])
  const restoreProduct = (id: string) => {
    setRestoring((ids) => [...ids, id])
    restore.mutateAsync(id)
      .then((p) => toast.success(t('products.restored', { name: p.name })), (e: unknown) => toast.error(errorMessage(e)))
      .finally(() => setRestoring((ids) => ids.filter((other) => other !== id)))
  }
  // PD1: an archived product that was never used can be deleted for good (asks first).
  const [purging, setPurging] = useState<Product | null>(null)
  // Clicking a product's status asks first, then switches it between active and inactive.
  const [toggling, setToggling] = useState<Product | null>(null)
  const setActive = useBulkUpdateProductsMutation()
  const confirmToggle = () => {
    if (!toggling) return
    const product = toggling
    const active = !product.is_active
    setActive.mutate(
      { product_ids: [product.id], changes: { is_active: active } },
      {
        onSuccess: () => {
          toast.success(t(active ? 'products.toggle.activated' : 'products.toggle.deactivated', { name: product.name }))
          setToggling(null)
        },
        onError: (e) => toast.error(errorMessage(e)),
      },
    )
  }

  const filters: Omit<ProductListParams, 'page'> = {
    search: urlSearch || undefined,
    category_id: categoryId === ALL ? undefined : categoryId,
    brand_id: brandId === ALL ? undefined : brandId,
    is_active: status === 'active' ? true : status === 'inactive' ? false : undefined,
    archived,
    stock,
    sort,
  }
  const filtered = [categoryId, brandId, status].some((v) => v !== ALL) || !!stock || !!urlSearch
  const clearFilters = () => {
    setSearch('')
    change({ search: undefined, category: undefined, brand: undefined, status: undefined, stock: undefined })
  }
  const { data, error, isPending, refetch } = useProductsQuery({ page, ...filters, with_stock: canSeeStock || undefined })
  // How many of the products the other filters show are low or out of stock: one click filters them.
  const { stock: _stock, sort: _sort, ...countFilters } = filters
  const alerts = useStockAlertCounts(countFilters, canSeeStock && !archived)
  const [archivingChosen, setArchivingChosen] = useState(false)
  const archiveChosen = useBulkArchiveProductsMutation()
  /** What the product page needs to come back to this list. */
  const listState = { productList: params.size ? `?${params.toString()}` : '' }
  const selectable = (canWriteDrafts || canEdit || canPrint) && !archived ? (data?.items ?? []) : []
  const showSelect = selectable.length > 0
  const pageAllChosen = showSelect && selectable.every((p) => chosen.some((c) => c.id === p.id))
  const pageSomeChosen = selectable.some((p) => chosen.some((c) => c.id === p.id))
  const pick = (p: Product) => ({ id: p.id, name: p.name, variantIds: p.variants.map((v) => v.id) })
  const toggle = (product: Product, on: boolean) =>
    setChosen((list) => (on ? (list.length >= selectionCap || list.some((c) => c.id === product.id) ? list : [...list, pick(product)]) : list.filter((c) => c.id !== product.id)))
  const togglePage = (on: boolean) =>
    setChosen((list) =>
      on
        ? [...list, ...selectable.filter((p) => !list.some((c) => c.id === p.id)).map(pick)].slice(0, selectionCap)
        : list.filter((c) => !selectable.some((p) => p.id === c.id)),
    )

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('products.title')}
        description={t('products.description')}
        actions={
          <>
            <PageItem id="export"><ExportMenu list="products" title={t('products.export')} query={productListQuery(filters)} disabled={!data?.items.length} /></PageItem>
            <PageItem id="print_labels">
              {(words) => <Button asChild variant="outline"><Link to="/products/labels"><TagIcon data-icon="inline-start" /> {words(t('products.printLabels'))}</Link></Button>}
            </PageItem>
            <PageItem id="import">{(words) => <ImportMenu label={words(t('products.import'))} />}</PageItem>
            {canEdit && (
              <PageItem id="create">
                {(words) => (
                  <Button asChild className="order-first w-full sm:order-none sm:w-auto">
                    <Link to="/products/new" state={listState}><PlusIcon data-icon="inline-start" /> {words(t('products.new'))}</Link>
                  </Button>
                )}
              </PageItem>
            )}
          </>
        }
      />

      <PagePart id="filters">
        <PageItems className="grid grid-cols-2 items-center gap-2 sm:flex sm:flex-wrap sm:gap-3">
          <PageItem id="search">
            {(words) => (
              <div className="relative col-span-2 sm:max-w-sm sm:min-w-56 sm:flex-1">
                <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <Input aria-label={words(t('products.search'))} placeholder={words(t('products.searchPlaceholder'))} className="pl-8" value={search} onChange={(e) => setSearch(e.target.value)} />
              </div>
            )}
          </PageItem>
          <PageItem id="category"><CategoryFilter value={categoryId} all={ALL} options={tree} onChange={(v) => change({ category: v })} className="w-full sm:w-36" /></PageItem>
          {(!!brands.data?.length || brandId !== ALL) && (
            <PageItem id="brand">
              <Select value={brandId} onValueChange={(v) => change({ brand: v })}>
                <SelectTrigger aria-label={t('products.filter.brand')} className="w-full sm:w-32"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>{t('products.filter.allBrands')}</SelectItem>
                  {(brands.data ?? []).map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </PageItem>
          )}
          <PageItem id="status">
            <Select value={status} onValueChange={(v) => change({ status: v })}>
              <SelectTrigger aria-label={t('products.filter.status')} className="w-full sm:w-28"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>{t('products.filter.anyStatus')}</SelectItem>
                {STATUSES.map((s) => <SelectItem key={s} value={s}>{t(`products.status.${s}`)}</SelectItem>)}
              </SelectContent>
            </Select>
          </PageItem>
          {canSeeStock && (
            <PageItem id="stock">
              <Select value={stock ?? ALL} onValueChange={(v) => change({ stock: v })}>
                <SelectTrigger aria-label={t('products.filter.stock')} className="w-full sm:w-28"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>{t('products.filter.anyStock')}</SelectItem>
                  <SelectItem value="low">{t('products.stock.low')}</SelectItem>
                  <SelectItem value="out">{t('products.stock.out')}</SelectItem>
                </SelectContent>
              </Select>
            </PageItem>
          )}
          <PageItem id="sort">
            <Select value={sort ?? 'name'} onValueChange={(v) => change({ sort: v === 'name' ? undefined : v })}>
              <SelectTrigger aria-label={t('products.sort')} className="w-full sm:w-36"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="name">{t('products.sort.name')}</SelectItem>
                {SORTS.map((s) => <SelectItem key={s} value={s}>{t(`products.sort.${s}`)}</SelectItem>)}
              </SelectContent>
            </Select>
          </PageItem>
          {filtered && <PageItem id="clear">{(words) => <Button variant="ghost" onClick={clearFilters}><XIcon data-icon="inline-start" /> {words(t('products.filter.clear'))}</Button>}</PageItem>}
        </PageItems>
      </PagePart>

      <PagePart id="alerts">
        {canSeeStock && !archived && (!!alerts.low || !!alerts.out || !!stock) && (
          <PageItems className="flex flex-wrap items-center gap-2" role="group" aria-label={t('products.alerts.label')}>
            {(['low', 'out'] as const).map((kind) =>
              alerts[kind] || stock === kind ? (
                <PageItem key={kind} id={kind}>
                  <Button
                    size="sm"
                    variant={stock === kind ? 'default' : 'outline'}
                    aria-pressed={stock === kind}
                    className={cn(stock !== kind && (kind === 'out' ? 'text-destructive' : 'text-warning-soft-foreground'))}
                    onClick={() => change({ stock: stock === kind ? undefined : kind })}
                  >
                    {kind === 'low' ? <TriangleAlertIcon data-icon="inline-start" /> : <PackageXIcon data-icon="inline-start" />}
                    {t(`products.alerts.${kind}`, { count: alerts[kind] ?? 0 })}
                  </Button>
                </PageItem>
              ) : null,
            )}
          </PageItems>
        )}
      </PagePart>

      <PagePart id="table">
        {(canWriteDrafts || canEdit || canPrint) && chosen.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/40 p-2" role="region" aria-label={t('products.bulk.label')}>
            <span className="px-1 text-sm font-medium" aria-live="polite">{t(chosen.length >= selectionCap ? 'products.bulk.selectedMax' : 'products.bulk.selected', { count: chosen.length })}</span>
            {canEdit && (
              <Button size="sm" onClick={() => setBulkEditing(true)}>
                <PencilIcon data-icon="inline-start" /> {t('products.bulk.edit')}
              </Button>
            )}
            {canEdit && (
              <Button size="sm" variant="outline" onClick={() => setArchivingChosen(true)}>
                <ArchiveIcon data-icon="inline-start" /> {t('products.bulk.archive')}
              </Button>
            )}
            {canWriteDrafts && (
              <Button size="sm" variant={canEdit ? 'outline' : 'default'} disabled={chosen.length > MAX_BATCH_SUBJECTS} onClick={() => navigate(`${AI_HELP_PATH}?tab=drafts`, { state: { aiDraftProducts: chosen.map(({ id, name }) => ({ id, name })) } })}>
                <SparklesIcon data-icon="inline-start" /> {t('products.bulk.aiDrafts')}
              </Button>
            )}
            {canPrint && (
              // The ids travel in the page state, not the address: hundreds of them would not fit.
              <Button size="sm" variant={canEdit || canWriteDrafts ? 'outline' : 'default'} onClick={() => navigate('/products/labels', { state: { labelVariantIds: chosen.flatMap((c) => c.variantIds) } satisfies LabelsLocationState })}>
                <TagIcon data-icon="inline-start" /> {t('products.bulk.printLabels')}
              </Button>
            )}
            <Button size="sm" variant="ghost" onClick={() => setChosen([])}>{t('products.bulk.clear')}</Button>
            {canEdit && <BulkEditDialog open={bulkEditing} onOpenChange={setBulkEditing} products={chosen} onDone={() => setChosen([])} />}
            {canEdit && (
              <ConfirmDialog
                open={archivingChosen}
                onOpenChange={(open) => !open && !archiveChosen.isPending && setArchivingChosen(false)}
                title={t('products.bulk.archiveTitle', { count: chosen.length })}
                description={t('products.bulk.archiveDescription')}
                confirmLabel={t('products.bulk.archiveConfirm')}
                pending={archiveChosen.isPending}
                onConfirm={() =>
                  archiveChosen.mutate(chosen.map((c) => c.id), {
                    onSuccess: ({ archived: count }) => {
                      toast.success(t('products.bulk.archived', { count }))
                      setChosen([])
                    },
                    onError: (e) => toast.error(errorMessage(e)),
                    onSettled: () => setArchivingChosen(false),
                  })
                }
              />
            )}
          </div>
        )}

        {isPending ? (
          <LoadingState rows={6} label={t('products.loading')} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : data.items.length === 0 ? (
          <EmptyState
            title={archived ? t('products.empty.archived') : t('products.empty.none')}
            description={urlSearch ? t('products.empty.search') : filtered ? t('products.empty.filtered') : undefined}
            action={filtered ? <Button variant="outline" onClick={clearFilters}>{t('products.filter.clear')}</Button> : canEdit ? <Button asChild variant="outline"><Link to="/products/new">{t('products.empty.first')}</Link></Button> : undefined}
          />
        ) : (
          <>
            <div className="overflow-x-auto rounded-md border bg-card">
              {/* Below md a row is two lines: picture, name and Edit, then price, stock and status. */}
              <Table className="max-md:block">
                <TableHeader className="max-md:block">
                  <TableRow className="max-md:flex max-md:items-center">
                    {showSelect && (
                      <TableHead column="select" className="w-10 max-md:flex max-md:items-center">
                        <Checkbox aria-label={t('products.selectPage')} checked={pageAllChosen ? true : pageSomeChosen ? 'indeterminate' : false} onCheckedChange={(v) => togglePage(v === true)} />
                      </TableHead>
                    )}
                    <TableHead column="image" className="w-14 max-md:hidden"><span className="sr-only">{t('products.col.image')}</span></TableHead>
                    <TableHead column="product" className="max-md:flex max-md:items-center">{t('products.col.product')}</TableHead>
                    <TableHead column="category" className="hidden lg:table-cell">{t('products.col.category')}</TableHead>
                    <TableHead column="price" className="text-right max-md:hidden">{t('products.col.price')}</TableHead>
                    {canSeeStock && <TableHead column="stock" className="text-right max-md:hidden">{t('products.col.stock')}</TableHead>}
                    <TableHead column="variants" className="hidden text-right xl:table-cell">{t('products.col.variants')}</TableHead>
                    <TableHead column="status" className="max-md:hidden">{t('products.col.status')}</TableHead>
                    {canEdit && !archived && <TableHead column="actions" className="text-right max-md:hidden"><span className="sr-only">{t('products.col.actions')}</span></TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody className="max-md:block">
                  {data.items.map((product) => {
                    const inStock = stockOf(product.variants)
                    const first = product.variants[0]
                    const thumb = product.images[0]?.url
                    return (
                      <TableRow key={product.id} className={ROW} data-state={chosen.some((c) => c.id === product.id) ? 'selected' : undefined}>
                        {showSelect && (
                          <TableCell column="select" className="max-md:p-0">
                            <Checkbox
                              aria-label={t('products.select', { name: product.name })}
                              checked={chosen.some((c) => c.id === product.id)}
                              disabled={chosen.length >= selectionCap && !chosen.some((c) => c.id === product.id)}
                              onCheckedChange={(v) => toggle(product, v === true)}
                            />
                          </TableCell>
                        )}
                        <TableCell column="image" className="max-md:p-0">
                          {thumb ? (
                            <img src={thumb} alt="" className="size-10 rounded object-cover" loading="lazy" />
                          ) : (
                            <div className="flex size-10 items-center justify-center rounded bg-muted"><ImageIcon className="size-4 text-muted-foreground" aria-hidden /></div>
                          )}
                        </TableCell>
                        <TableCell column="product" className="min-w-48 whitespace-normal max-md:min-w-0 max-md:flex-1 max-md:p-0">
                          {canEdit && !product.archived_at ? (
                            <Link to={`/products/${product.id}`} state={listState} className="font-medium underline-offset-4 hover:underline">{product.name}</Link>
                          ) : canListOnline && !product.archived_at ? (
                            <Link to={`/products/${product.id}/online-store`} className="font-medium underline-offset-4 hover:underline">{product.name}</Link>
                          ) : (
                            <span className="font-medium">{product.name}</span>
                          )}
                          <div className="font-mono text-xs break-all text-muted-foreground">
                            {first?.sku}{product.variants.length > 1 && ` +${product.variants.length - 1}`}
                            {product.type === 'service' && <Badge variant="outline" className="ml-2">{t('products.service')}</Badge>}
                          </div>
                        </TableCell>
                        <TableCell column="category" className="hidden text-sm whitespace-normal text-muted-foreground lg:table-cell">
                          {product.category?.name ?? '—'}
                          {!!product.extra_categories?.length && <span title={product.extra_categories.map((c) => c.name).join(', ')}> +{product.extra_categories.length}</span>}
                        </TableCell>
                        <TableCell column="price" className="text-right font-mono text-sm whitespace-nowrap max-md:order-2 max-md:p-0">{priceRange(product.variants.map((v) => v.selling_price), money, currency)}</TableCell>
                        {canSeeStock && (
                          <TableCell column="stock" className={cn('text-right max-md:order-2 max-md:p-0', !inStock && 'max-md:hidden')}>
                            {inStock ? (
                              <span className="inline-flex items-center justify-end gap-2">
                                {inStock.state && <Badge variant={inStock.state === 'out' ? 'destructive' : 'warning'}>{t(`products.stock.${inStock.state}`)}</Badge>}
                                {inStock.state !== 'out' && (
                                  <span className="font-mono text-sm">
                                    {inStock.total} <span className="font-sans text-xs text-muted-foreground">{product.unit?.code}</span>
                                  </span>
                                )}
                              </span>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </TableCell>
                        )}
                        <TableCell column="variants" className="hidden text-right xl:table-cell">{product.variants.length}</TableCell>
                        <TableCell column="status" className="max-md:order-2 max-md:ml-auto max-md:p-0">
                          {product.archived_at ? (
                            canEdit ? (
                              <span className="inline-flex flex-wrap gap-2">
                                <Button
                                  variant="outline"
                                  size="sm"
                                  disabled={restoring.includes(product.id)}
                                  onClick={() => restoreProduct(product.id)}
                                >
                                  {t('products.restore')}
                                </Button>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className="text-destructive hover:text-destructive"
                                  aria-label={`${t('products.purge.button')}: ${product.name}`}
                                  onClick={() => setPurging(product)}
                                >
                                  <Trash2Icon data-icon="inline-start" /> {t('products.purge.button')}
                                </Button>
                              </span>
                            ) : (
                              <Badge variant="outline">{t('products.status.archived')}</Badge>
                            )
                          ) : (
                            canEdit ? (
                              <button
                                type="button"
                                className="rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                                aria-label={t('products.toggle.change', { name: product.name, status: product.is_active ? t('products.status.active') : t('products.status.inactive') })}
                                onClick={() => setToggling(product)}
                              >
                                <Badge variant={product.is_active ? 'success' : 'outline'} className="cursor-pointer hover:opacity-80">{product.is_active ? t('products.status.active') : t('products.status.inactive')}</Badge>
                              </button>
                            ) : (
                              <Badge variant={product.is_active ? 'success' : 'outline'}>{product.is_active ? t('products.status.active') : t('products.status.inactive')}</Badge>
                            )
                          )}
                        </TableCell>
                        {canEdit && !archived && (
                          <TableCell column="actions" className="text-right max-md:p-0">
                            {!product.archived_at && (
                              <Button asChild variant="outline" size="sm">
                                <Link to={`/products/${product.id}`} state={listState} aria-label={t('products.editNamed', { name: product.name })}>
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
            <PagePart id="pagination"><PaginationBar pagination={data.pagination} onPageChange={(next) => change({ page: next > 1 ? String(next) : undefined })} /></PagePart>
          </>
        )}
      </PagePart>
      {canEdit && (
        <ConfirmDialog
          open={toggling !== null}
          onOpenChange={(open) => !open && !setActive.isPending && setToggling(null)}
          title={toggling ? t(toggling.is_active ? 'products.toggle.deactivateTitle' : 'products.toggle.activateTitle', { name: toggling.name }) : ''}
          description={toggling ? t(toggling.is_active ? 'products.toggle.deactivateText' : 'products.toggle.activateText') : ''}
          confirmLabel={toggling?.is_active ? t('products.toggle.deactivate') : t('products.toggle.activate')}
          destructive={!!toggling?.is_active}
          pending={setActive.isPending}
          onConfirm={confirmToggle}
        />
      )}
      {canEdit && <PurgeProductDialog product={purging} onClose={() => setPurging(null)} onDeleted={() => setPurging(null)} />}
    </div>
  )
}
