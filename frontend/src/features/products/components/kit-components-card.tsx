import { useState } from 'react'
import { Link } from 'react-router'
import { Loader2Icon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { PageItem } from '@/components/common/page-part'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { VariantPicker } from '@/components/common/variant-picker'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAuth, useCan } from '@/features/auth/use-auth'
import type { Product, ProductVariant } from '@/features/products/api'
import { useKitComponentsQuery, useSaveKitComponentsMutation, type KitComponent, type KitComponents } from '@/features/products/kit-api'
import { isPositiveQuantity, normalizeQuantity } from '@/features/supply-chain/quantities'
import { errorMessage } from '@/i18n/api-errors'
import { useI18n, useT } from '@/i18n/use-i18n'
import { ApiError } from '@/lib/api/client'
import { rich } from '@/lib/i18n/rich'
import { trimDecimal } from '@/lib/money'

const MAX_COMPONENTS = 50

const variantName = (v: ProductVariant) => v.name || (Object.keys(v.option_values).length ? Object.values(v.option_values).join(' / ') : null)
const componentLabel = (c: Pick<KitComponent, 'product_name' | 'variant_name'>) => (c.variant_name ? `${c.product_name} — ${c.variant_name}` : c.product_name)

type Row = { variant_id: string; label: string; sku: string; unit: string | null; quantity: string; average_cost: string | null }

const toRow = (c: KitComponent): Row => ({
  variant_id: c.component_variant_id, label: componentLabel(c), sku: c.sku, unit: c.unit, quantity: trimDecimal(c.quantity), average_cost: c.average_cost ?? null,
})
const signature = (rows: Row[]) => rows.map((r) => `${r.variant_id}:${normalizeQuantity(r.quantity)}`).join('|')

/**
 * SC9: product page — the bill of materials of a kit (gift pack, hamper, combo, break-bulk sack).
 * A kit is an ordinary stocked product; Inventory → Assemblies turns component stock into kit stock.
 */
export function KitComponentsCard({ product }: { product: Product }) {
  const can = useCan()
  const t = useT()
  const variants = product.variants.filter((v) => v.is_active)
  const [variantId, setVariantId] = useState(variants[0]?.id ?? '')
  const current = variants.find((v) => v.id === variantId) ?? variants[0]

  // Kits and components are stock-tracked, non-serial standard products (server rule KIT_INVALID_PRODUCT).
  if (!can('products.view') || product.type !== 'standard' || !product.track_stock || product.track_serials || !current) return null
  const usedIn = current.used_in_kits_count ?? 0

  return (
    <Card className="mx-auto w-full max-w-5xl">
      <CardHeader>
        <PageItem id="heading">{(words) => <CardTitle>{words(t('products.kit.title'))}</CardTitle>}</PageItem>
        <PageItem id="intro">
          <CardDescription>
            {rich(t('products.kit.description'), { link: <Link to="/inventory/assemblies" className="underline underline-offset-4">{t('products.kit.assemblies')}</Link> })}
          </CardDescription>
        </PageItem>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {variants.length > 1 && (
          <PageItem id="variant">
            {(words) => (
              <div className="flex flex-col gap-1.5 sm:max-w-xs">
                <Label htmlFor="kit-variant">{words(t('products.kit.variant'))}</Label>
                <Select value={current.id} onValueChange={setVariantId}>
                  <SelectTrigger id="kit-variant" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {variants.map((v) => <SelectItem key={v.id} value={v.id}>{variantName(v) ?? v.sku} <span className="font-mono text-muted-foreground">({v.sku})</span></SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}
          </PageItem>
        )}
        {usedIn > 0 && <p className="text-sm" data-testid="used-in-kits">{t('products.kit.usedIn', { count: usedIn })}</p>}
        <Components key={current.id} variantId={current.id} productId={product.id} usedIn={usedIn} />
      </CardContent>
    </Card>
  )
}

function Components({ variantId, productId, usedIn }: { variantId: string; productId: string; usedIn: number }) {
  const can = useCan()
  const t = useT()
  const { data, error, isPending, refetch } = useKitComponentsQuery(variantId)

  if (isPending) return <LoadingState rows={2} label={t('products.kit.loading')} />
  if (error) return <ErrorState error={error} onRetry={() => refetch()} />
  // A component can't be a kit itself (no nesting).
  if (usedIn > 0 && data.components.length === 0) return <p className="text-sm text-muted-foreground">{t('products.kit.nested')}</p>
  if (!can('products.manage')) {
    return data.components.length === 0
      ? <p className="text-sm text-muted-foreground">{t('products.kit.notKit')}</p>
      : <ComponentsTable rows={data.components.map(toRow)} estimate={data.kit_cost_estimate} />
  }
  return <Editor key={signature(data.components.map(toRow))} variantId={variantId} productId={productId} saved={data} />
}

function CostEstimate({ estimate }: { estimate: string | null }) {
  const me = useAuth()
  const { t, money } = useI18n()
  if (estimate === null) return null
  return (
    <PageItem id="estimate">
      {(words) => <p className="text-sm">{words(t('products.kit.estimate'))} <span className="font-mono" data-testid="kit-cost-estimate">{money(estimate, me.organization?.base_currency)}</span> <span className="text-muted-foreground">{t('products.kit.estimateNote')}</span></p>}
    </PageItem>
  )
}

function ComponentsTable({ rows, estimate, edit }: {
  rows: Row[]
  estimate: string | null
  edit?: { setQuantity: (id: string, quantity: string) => void; remove: (id: string) => void }
}) {
  const me = useAuth()
  const { t, money } = useI18n()
  const showCost = rows.some((r) => r.average_cost !== null)
  return (
    <div className="flex flex-col gap-2">
      <div className="overflow-x-auto rounded-md border">
        <Table aria-label={t('products.kit.table')}>
          <TableHeader>
            <TableRow>
              <TableHead column="product">{t('products.kit.product')}</TableHead>
              <TableHead column="sku" className="hidden sm:table-cell">{t('products.kit.sku')}</TableHead>
              <TableHead column="quantity" className="text-right">{t('products.kit.quantity')}</TableHead>
              {showCost && <TableHead column="avg_cost" className="hidden text-right md:table-cell">{t('products.kit.avgCost')}</TableHead>}
              {edit && <TableHead column="remove" className="w-12"><span className="sr-only">{t('products.kit.remove')}</span></TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => {
              const invalid = !isPositiveQuantity(r.quantity)
              return (
                <TableRow key={r.variant_id}>
                  <TableCell column="product" className="font-medium">{r.label}</TableCell>
                  <TableCell column="sku" className="hidden font-mono text-xs sm:table-cell">{r.sku}</TableCell>
                  <TableCell column="quantity" className="text-right">
                    {edit ? (
                      <div className="flex items-center justify-end gap-1">
                        <Input
                          className="w-24 text-right"
                          inputMode="decimal"
                          aria-label={t('products.kit.quantityOf', { label: r.label })}
                          aria-invalid={invalid || undefined}
                          value={r.quantity}
                          onChange={(e) => edit.setQuantity(r.variant_id, e.target.value)}
                        />
                        <span className="w-10 text-left text-xs text-muted-foreground">{r.unit}</span>
                      </div>
                    ) : (
                      <span className="font-mono">{r.quantity} {r.unit}</span>
                    )}
                  </TableCell>
                  {showCost && <TableCell column="avg_cost" className="hidden text-right font-mono md:table-cell">{r.average_cost !== null ? money(r.average_cost, me.organization?.base_currency, 4) : '—'}</TableCell>}
                  {edit && (
                    <TableCell column="remove">
                      <Button type="button" variant="ghost" size="icon" aria-label={t('products.kit.removeOne', { label: r.label })} onClick={() => edit.remove(r.variant_id)}><Trash2Icon /></Button>
                    </TableCell>
                  )}
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </div>
      <CostEstimate estimate={estimate} />
    </div>
  )
}

function Editor({ variantId, productId, saved }: { variantId: string; productId: string; saved: KitComponents }) {
  const t = useT()
  const save = useSaveKitComponentsMutation(variantId, productId)
  const initial = saved.components.map(toRow)
  const [rows, setRows] = useState<Row[]>(initial)
  const [failure, setFailure] = useState<string | null>(null)
  const dirty = signature(rows) !== signature(initial)
  const valid = rows.every((r) => isPositiveQuantity(r.quantity))

  const submit = () => {
    setFailure(null)
    save.mutate({ components: rows.map((r) => ({ variant_id: r.variant_id, quantity: normalizeQuantity(r.quantity) })) }, {
      onSuccess: () => toast.success(rows.length ? t('products.kit.saved') : t('products.kit.removed')),
      onError: (e) => setFailure(e instanceof ApiError ? (Object.values(e.fieldErrors)[0]?.[0] ?? errorMessage(e)) : t('products.kit.tryAgain')),
    })
  }

  return (
    <div className="flex flex-col gap-4">
      {rows.length > 0
        ? (
          <ComponentsTable
            rows={rows}
            estimate={dirty ? null : saved.kit_cost_estimate}
            edit={{
              setQuantity: (id, quantity) => setRows(rows.map((r) => (r.variant_id === id ? { ...r, quantity } : r))),
              remove: (id) => setRows(rows.filter((r) => r.variant_id !== id)),
            }}
          />
        )
        : <p className="text-sm text-muted-foreground">{initial.length ? t('products.kit.allRemoved') : t('products.kit.empty')}</p>}
      {!valid && <p className="text-sm text-destructive">{t('products.kit.quantityInvalid')}</p>}
      {rows.length < MAX_COMPONENTS && (
        <div className="sm:max-w-md">
          <VariantPicker
            value={null}
            aria-label={t('products.kit.add')}
            stockedOnly
            filter={(o) => !o.track_serials && o.id !== variantId && !o.is_kit && !rows.some((r) => r.variant_id === o.id)}
            onChange={(o) => setRows([...rows, { variant_id: o.id, label: o.label, sku: o.sku, unit: o.unit_code, quantity: '1', average_cost: null }])}
          />
        </div>
      )}
      {failure && <p role="alert" className="text-sm text-destructive">{failure}</p>}
      <div>
        <PageItem id="save">
          {(words) => (
            <Button type="button" onClick={submit} disabled={!dirty || !valid || save.isPending}>
              {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />} {words(t('products.kit.save'))}
            </Button>
          )}
        </PageItem>
      </div>
    </div>
  )
}
