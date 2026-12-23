import { useState } from 'react'
import { Loader2Icon, PackageIcon, StoreIcon } from 'lucide-react'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useCatalogList } from '@/features/catalog/api'
import { itemLabel, useOtherStoresStockQuery, usePosCatalogQuery, type PosItem } from '@/features/pos/api'
import { isZeroDecimal, trimDecimal } from '@/lib/money'
import { useI18n } from '@/i18n/use-i18n'
import { cn } from '@/lib/utils'

/** Top-level categories as quick filters; a category includes its sub-categories. */
export function CategoryBar({ value, onChange }: { value: string | null; onChange: (id: string | null) => void }) {
  const { t } = useI18n()
  const categories = useCatalogList('categories')
  const top = (categories.data ?? []).filter((c) => c.parent_id === null && c.is_active)
  if (top.length === 0) return null

  return (
    <div className="flex gap-1 overflow-x-auto pb-1" role="toolbar" aria-label={t('pos.grid.categories')}>
      {[{ id: null, name: t('pos.grid.all') }, ...top].map((c) => (
        <Button key={c.id ?? 'all'} type="button" size="sm" variant={value === c.id ? 'default' : 'outline'} aria-pressed={value === c.id} onClick={() => onChange(c.id)}>
          {c.name}
        </Button>
      ))}
    </div>
  )
}

function stockLabel(item: PosItem): { text: string; low: boolean } | null {
  if (item.on_hand === null) return null
  const low = item.on_hand.startsWith('-') || isZeroDecimal(item.on_hand)
  return { text: `${trimDecimal(item.on_hand)} ${item.unit_code ?? ''}`.trim(), low }
}

/** BR1: a small store button on a tracked item; opens the other stores' stock (loaded when opened). */
function OtherStoresStock({ storeId, item }: { storeId: string; item: PosItem }) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const stock = useOtherStoresStockQuery(open ? storeId : null, open ? item.variant_id : null)

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={t('pos.grid.otherStores')}
          title={t('pos.grid.otherStores')}
          className="absolute top-1 right-1 rounded-md border bg-background/90 p-1 text-muted-foreground hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          <StoreIcon className="size-3.5" aria-hidden />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 p-3 text-sm" data-testid="other-stores-stock">
        <div className="mb-2 font-medium">{t('pos.grid.otherStores')}</div>
        {stock.isPending ? (
          <div className="flex items-center gap-2 text-muted-foreground"><Loader2Icon className="size-3.5 animate-spin" aria-hidden /> {t('pos.grid.otherStoresLoading')}</div>
        ) : stock.error ? (
          <ErrorState error={stock.error} onRetry={() => stock.refetch()} />
        ) : stock.data.length === 0 ? (
          <div className="text-muted-foreground">{t('pos.grid.otherStoresNone')}</div>
        ) : (
          <ul className="grid gap-1">
            {stock.data.map((s) => {
              const low = s.on_hand.startsWith('-') || isZeroDecimal(s.on_hand)
              return (
                <li key={s.store_id} className="flex items-baseline justify-between gap-2">
                  <span className="truncate">{s.branch_name} · {s.store_name}</span>
                  <span className={cn('shrink-0 font-mono', low ? 'text-destructive' : 'font-semibold')}>{trimDecimal(s.on_hand)} {item.unit_code ?? ''}</span>
                </li>
              )
            })}
          </ul>
        )}
      </PopoverContent>
    </Popover>
  )
}

export function ProductGrid({
  storeId,
  categoryId,
  search,
  page,
  compact = false,
  onPageChange,
  onPick,
}: {
  storeId: string | null
  categoryId: string | null
  search: string
  page: number
  /** PT1: no pictures, smaller tiles, more of them. */
  compact?: boolean
  onPageChange: (page: number) => void
  onPick: (item: PosItem) => void
}) {
  const { t, money } = useI18n()
  const { data, error, isPending, refetch } = usePosCatalogQuery({ store_id: storeId, category_id: categoryId ?? undefined, search: search || undefined, page })

  if (!storeId) return <EmptyState title={t('pos.grid.chooseStore')} description={t('pos.grid.chooseStoreHint')} />
  if (isPending) return <LoadingState rows={6} label={t('pos.grid.loading')} />
  if (error) return <ErrorState error={error} onRetry={() => refetch()} />
  if (data.items.length === 0) return <EmptyState title={t('pos.grid.none')} description={search ? t('pos.grid.noMatch', { search }) : undefined} />

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className={cn('grid min-h-0 grid-cols-2 content-start gap-2 overflow-y-auto', compact ? '@md/till:grid-cols-3 @2xl/till:grid-cols-4 @4xl/till:grid-cols-5 @6xl/till:grid-cols-6' : 'sm:grid-cols-3 xl:grid-cols-4')} aria-label={t('pos.products')} data-compact={compact || undefined}>
        {data.items.map((item) => {
          const stock = stockLabel(item)
          return (
            <div key={item.variant_id} className="relative">
            <button
              type="button"
              disabled={!item.sellable}
              onClick={() => onPick(item)}
              className="flex size-full flex-col gap-1 rounded-lg border bg-card p-2 text-left text-sm transition-colors hover:border-primary hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none disabled:opacity-50"
            >
              {!compact && (
                <div className="flex aspect-[4/3] items-center justify-center overflow-hidden rounded-md bg-muted">
                  {item.image_url ? <img src={item.image_url} alt="" className="size-full object-cover" loading="lazy" /> : <PackageIcon className="size-6 text-muted-foreground" aria-hidden />}
                </div>
              )}
              <span className={cn('line-clamp-2 font-medium leading-tight', compact && 'min-h-[2lh] pr-6')}>{itemLabel(item)}</span>
              <span className="flex items-center justify-between gap-1">
                <span className="font-mono font-semibold">{money(item.price)}</span>
                {stock && <span className={cn('text-xs', stock.low ? 'text-destructive' : 'text-muted-foreground')}>{stock.text}</span>}
              </span>
            </button>
            {item.track_stock && <OtherStoresStock storeId={storeId} item={item} />}
            </div>
          )
        })}
      </div>
      {data.pagination.last_page > 1 && <PaginationBar pagination={data.pagination} onPageChange={onPageChange} />}
    </div>
  )
}
