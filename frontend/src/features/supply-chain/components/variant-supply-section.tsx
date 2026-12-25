import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { Loader2Icon, PencilIcon, PlusIcon, StarIcon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { CardHead } from '@/components/common/card-head'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { PageItem, PageItems } from '@/components/common/page-part'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useCan } from '@/features/auth/use-auth'
import { useBranchesQuery } from '@/features/branches/api'
import type { Product, ProductVariant } from '@/features/products/api'
import {
  SUPPLY_PERMISSIONS,
  useDeleteReorderRuleMutation,
  useDeleteSupplierProductMutation,
  useSaveReorderRulesMutation,
  useSetPreferredSupplierMutation,
  useSupplierProductsQuery,
  useVariantReorderRules,
  type CatalogVariant,
  type ReorderRule,
  type SupplierProduct,
  variantDisplayName,
} from '@/features/supply-chain/api'
import { PriceChange, PriceHistoryButton } from '@/features/supply-chain/components/price-history-dialog'
import { SupplierProductDialog } from '@/features/supply-chain/components/supplier-product-dialog'
import { PRICE_HISTORY_PERMISSION } from '@/features/supply-chain/price-history'
import { isWholeQuantity, normalizeQuantity, QUANTITY_PATTERN } from '@/features/supply-chain/quantities'
import { ApiError } from '@/lib/api/client'
import { errorMessage } from '@/i18n/api-errors'
import type { AdminMessageKey } from '@/i18n/types'
import { useI18n, useT } from '@/i18n/use-i18n'
import { compareDecimal, trimDecimal } from '@/lib/money'

function variantName(v: ProductVariant): string | null {
  return v.name || (Object.keys(v.option_values).length ? Object.values(v.option_values).join(' / ') : null)
}

function toCatalogVariant(product: Product, v: ProductVariant): CatalogVariant {
  return { id: v.id, sku: v.sku, product_name: product.name, variant_name: variantName(v), unit: product.unit?.code ?? null, allow_decimal: product.unit?.allow_decimal ?? true }
}

// ---------------------------------------------------------------- suppliers panel

function SuppliersPanel({ variant }: { variant: CatalogVariant }) {
  const can = useCan()
  const { t, money } = useI18n()
  const canManage = can(SUPPLY_PERMISSIONS.managePurchasing)
  const canCost = can(PRICE_HISTORY_PERMISSION)
  const { data, error, isPending, refetch } = useSupplierProductsQuery({ variant_id: variant.id, per_page: 50 })
  const preferred = useSetPreferredSupplierMutation()
  const remove = useDeleteSupplierProductMutation()
  const [editing, setEditing] = useState<SupplierProduct | null | undefined>(undefined)
  const [removing, setRemoving] = useState<SupplierProduct | null>(null)

  return (
    <PageItem id="suppliers">
      {(words) => (
        <section aria-labelledby={`suppliers-${variant.id}`} className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 id={`suppliers-${variant.id}`} className="text-sm font-semibold">{words(t('supplyChain.variant.suppliers'))}</h3>
            <PageItems className="flex flex-wrap gap-2">
              <PageItem id="price_history"><PriceHistoryButton variantId={variant.id} name={variantDisplayName(variant)} /></PageItem>
              {canManage && <PageItem id="add_supplier">{(words) => <Button type="button" size="sm" variant="outline" onClick={() => setEditing(null)}><PlusIcon data-icon="inline-start" /> {words(t('supplyChain.variant.addSupplier'))}</Button>}</PageItem>}
            </PageItems>
          </div>
          {isPending ? (
            <LoadingState rows={2} label={t('supplyChain.variant.loadingSuppliers')} />
          ) : error ? (
            <ErrorState error={error} onRetry={() => refetch()} />
          ) : data.items.length === 0 ? (
            <p className="text-sm text-muted-foreground">{t('supplyChain.variant.noSuppliers')}</p>
          ) : (
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead column="supplier">{t('supplyChain.col.supplier')}</TableHead>
                    <TableHead column="unit_cost" className="text-right">{t('supplyChain.col.unitCost')}</TableHead>
                    <TableHead column="pack" className="hidden text-right sm:table-cell">{t('supplyChain.col.pack')}</TableHead>
                    <TableHead column="min_order" className="hidden text-right md:table-cell">{t('supplyChain.col.minOrder')}</TableHead>
                    <TableHead column="lead_time" className="hidden text-right sm:table-cell">{t('supplyChain.col.leadTime')}</TableHead>
                    <TableHead column="last_cost" className="hidden text-right md:table-cell">{t('supplyChain.col.lastCost')}</TableHead>
                    {canCost && <TableHead column="change_90" className="hidden text-right md:table-cell">{t('supplyChain.col.change90')}</TableHead>}
                    {canManage && <TableHead column="actions" className="w-28"><span className="sr-only">{t('supplyChain.col.actions')}</span></TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((row) => {
                    const supplierName = row.supplier?.name ?? t('supplyChain.unknownSupplier')
                    return (
                      <TableRow key={row.id}>
                        <TableCell column="supplier">
                          <div className="flex flex-wrap items-center gap-1">
                            {row.supplier ? <Link to={`/suppliers/${row.supplier.id}`} className="font-medium underline-offset-4 hover:underline">{supplierName}</Link> : supplierName}
                            {row.is_preferred && <Badge variant="soft"><StarIcon aria-hidden /> {t('supplyChain.preferred')}</Badge>}
                            {!row.is_active && <Badge variant="outline">{t('supplyChain.inactive')}</Badge>}
                          </div>
                          {row.supplier_sku && <div className="font-mono text-xs text-muted-foreground">{row.supplier_sku}</div>}
                        </TableCell>
                        <TableCell column="unit_cost" className="text-right font-mono">{money(row.unit_cost, undefined, 2)}</TableCell>
                        <TableCell column="pack" className="hidden text-right font-mono sm:table-cell">{normalizeQuantity(row.pack_size)}</TableCell>
                        <TableCell column="min_order" className="hidden text-right font-mono md:table-cell">{row.min_order_qty ? normalizeQuantity(row.min_order_qty) : '—'}</TableCell>
                        <TableCell column="lead_time" className="hidden text-right sm:table-cell">{t('supplyChain.days', { days: String(row.lead_time_days) })}</TableCell>
                        <TableCell column="last_cost" className="hidden text-right font-mono md:table-cell">{row.last_purchase_cost ? money(row.last_purchase_cost, undefined, 2) : '—'}</TableCell>
                        {canCost && <TableCell column="change_90" className="hidden text-right md:table-cell"><PriceChange percent={row.price_change_90d_percent} /></TableCell>}
                        {canManage && (
                          <TableCell column="actions" className="text-right whitespace-nowrap">
                            {!row.is_preferred && row.is_active && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon-sm"
                                aria-label={t('supplyChain.variant.makePreferredAria', { name: supplierName })}
                                disabled={preferred.isPending}
                                onClick={() => preferred.mutate(row.id, { onSuccess: () => toast.success(t('supplyChain.variant.nowPreferred', { name: supplierName })), onError: (e) => toast.error(errorMessage(e)) })}
                              >
                                <StarIcon />
                              </Button>
                            )}
                            <Button type="button" variant="ghost" size="icon-sm" aria-label={t('supplyChain.variant.editTermsAria', { name: supplierName })} onClick={() => setEditing(row)}><PencilIcon /></Button>
                            <Button type="button" variant="ghost" size="icon-sm" aria-label={t('supplyChain.variant.removeAria', { name: supplierName })} onClick={() => setRemoving(row)}><Trash2Icon /></Button>
                          </TableCell>
                        )}
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>
          )}
          {canManage && <SupplierProductDialog open={editing !== undefined} onOpenChange={(o) => !o && setEditing(undefined)} row={editing ?? null} variant={variant} />}
          <ConfirmDialog
            open={removing !== null}
            onOpenChange={(o) => !o && setRemoving(null)}
            title={t('supplyChain.variant.removeTitle', { name: removing?.supplier?.name ?? t('supplyChain.variant.thisSupplier') })}
            description={t('supplyChain.variant.removeDescription')}
            confirmLabel={t('common.remove')}
            pending={remove.isPending}
            onConfirm={() => removing && remove.mutate(removing.id, { onSuccess: () => toast.success(t('supplyChain.variant.removed')), onError: (e) => toast.error(errorMessage(e)), onSettled: () => setRemoving(null) })}
          />
        </section>
      )}
    </PageItem>
  )
}

// ---------------------------------------------------------------- reorder rules

type StoreInfo = { id: string; name: string; code: string; branchName: string }

/** Client-side checks; the messages are dictionary keys. */
function ruleError(min: string, max: string, allowDecimal: boolean): { min?: AdminMessageKey; max?: AdminMessageKey } {
  const errors: { min?: AdminMessageKey; max?: AdminMessageKey } = {}
  if (!QUANTITY_PATTERN.test(min.trim())) errors.min = 'supplyChain.rules.quantityInvalid'
  else if (!allowDecimal && !isWholeQuantity(min)) errors.min = 'supplyChain.quantity.wholeUnits'
  if (max.trim() !== '') {
    if (!QUANTITY_PATTERN.test(max.trim())) errors.max = 'supplyChain.rules.quantityInvalid'
    else if (!allowDecimal && !isWholeQuantity(max)) errors.max = 'supplyChain.quantity.wholeUnits'
    else if (!errors.min && compareDecimal(max.trim(), min.trim()) < 0) errors.max = 'supplyChain.rules.atLeastMin'
  }
  return errors
}

function RuleRow({ store, variant, rule, fallback, canManage }: { store: StoreInfo; variant: CatalogVariant; rule: ReorderRule | undefined; fallback: string; canManage: boolean }) {
  const initial = { min: rule ? normalizeQuantity(rule.min_qty) : '', max: rule?.max_qty ? normalizeQuantity(rule.max_qty) : '', active: rule?.is_active ?? true }
  const [values, setValues] = useState(initial)
  const [serverErrors, setServerErrors] = useState<{ min?: string; max?: string }>({})
  const [touched, setTouched] = useState(false)
  const { t, message } = useI18n()
  const save = useSaveReorderRulesMutation()
  const remove = useDeleteReorderRuleMutation()
  const dirty = values.min !== initial.min || values.max !== initial.max || values.active !== initial.active
  const errors = touched ? ruleError(values.min, values.max, variant.allow_decimal ?? true) : {}
  const shown = { min: errors.min ?? serverErrors.min, max: errors.max ?? serverErrors.max }
  const label = `${store.name} (${store.branchName})`

  const onSave = () => {
    setTouched(true)
    const local = ruleError(values.min, values.max, variant.allow_decimal ?? true)
    if (local.min || local.max) return
    setServerErrors({})
    save.mutate(
      { storeId: store.id, rules: [{ variant_id: variant.id, min_qty: values.min.trim(), max_qty: values.max.trim() || null, is_active: values.active }] },
      {
        onSuccess: () => toast.success(t('supplyChain.rules.saved', { store: store.name })),
        onError: (e) => {
          const details = e instanceof ApiError ? e.fieldErrors : {}
          const min = details['rules.0.min_qty']?.[0]
          const max = details['rules.0.max_qty']?.[0]
          if (min || max) setServerErrors({ min, max })
          else toast.error(details['rules.0.variant_id']?.[0] ?? errorMessage(e))
        },
      },
    )
  }

  return (
    <TableRow>
      <TableCell>
        <div className="font-medium">{store.name}</div>
        <div className="text-xs text-muted-foreground">{store.branchName}{!rule && t('supplyChain.rules.default', { qty: trimDecimal(fallback) || '0' })}</div>
      </TableCell>
      {canManage ? (
        <>
          <TableCell className="align-top">
            <Input aria-label={t('supplyChain.rules.minAria', { store: label })} inputMode="decimal" className="h-8 w-24 font-mono" placeholder={trimDecimal(fallback) || '0'} value={values.min} aria-invalid={!!shown.min || undefined} onChange={(e) => setValues({ ...values, min: e.target.value })} />
            {shown.min && <p className="mt-1 text-xs text-destructive">{message(shown.min)}</p>}
          </TableCell>
          <TableCell className="align-top">
            <Input aria-label={t('supplyChain.rules.maxAria', { store: label })} inputMode="decimal" className="h-8 w-24 font-mono" placeholder={t('supplyChain.auto')} value={values.max} aria-invalid={!!shown.max || undefined} onChange={(e) => setValues({ ...values, max: e.target.value })} />
            {shown.max && <p className="mt-1 text-xs text-destructive">{message(shown.max)}</p>}
          </TableCell>
          <TableCell className="align-top">
            <Switch aria-label={t('supplyChain.rules.activeAria', { store: label })} checked={values.active} onCheckedChange={(active) => setValues({ ...values, active })} className="mt-1.5" />
          </TableCell>
          <TableCell className="text-right align-top whitespace-nowrap">
            <Button type="button" size="sm" variant="outline" disabled={!dirty || save.isPending} onClick={onSave} aria-label={t('supplyChain.rules.saveAria', { store: label })}>
              {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
              {t('common.save')}
            </Button>
            {rule && (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={t('supplyChain.rules.removeAria', { store: label })}
                disabled={remove.isPending}
                onClick={() => remove.mutate(rule.id, { onSuccess: () => toast.success(t('supplyChain.rules.removed', { store: store.name })), onError: (e) => toast.error(errorMessage(e)) })}
              >
                <Trash2Icon />
              </Button>
            )}
          </TableCell>
        </>
      ) : (
        <>
          <TableCell className="font-mono">{rule ? trimDecimal(rule.min_qty) : <span className="text-muted-foreground">{trimDecimal(fallback) || '0'}</span>}</TableCell>
          <TableCell className="font-mono">{rule?.max_qty ? trimDecimal(rule.max_qty) : t('supplyChain.auto')}</TableCell>
          <TableCell>{rule ? (rule.is_active ? t('common.yes') : t('common.no')) : '—'}</TableCell>
        </>
      )}
    </TableRow>
  )
}

function ReorderRulesPanel({ variant, fallback }: { variant: CatalogVariant; fallback: string }) {
  const can = useCan()
  const t = useT()
  const canManage = can(SUPPLY_PERMISSIONS.manageInventory)
  const branches = useBranchesQuery({ page: 1, per_page: 100, is_active: true })
  const stores = useMemo<StoreInfo[]>(
    () => (branches.data?.items ?? []).flatMap((b) => b.stores.filter((s) => s.is_active).map((s) => ({ id: s.id, name: s.name, code: s.code, branchName: b.name }))),
    [branches.data],
  )
  const rules = useVariantReorderRules(variant.id, stores.map((s) => s.id), stores.length > 0)

  return (
    <PageItem id="rules">
      {(words, help) => (
        <section aria-labelledby={`rules-${variant.id}`} className="flex flex-col gap-3">
          <div>
            <h3 id={`rules-${variant.id}`} className="text-sm font-semibold">{words(t('supplyChain.rules.title'))}</h3>
            <p className="text-xs text-muted-foreground">{help(t('supplyChain.rules.hint'))}</p>
          </div>
          {branches.isPending || rules.isPending ? (
            <LoadingState rows={2} label={t('supplyChain.rules.loading')} />
          ) : branches.error || rules.error ? (
            <ErrorState error={branches.error ?? rules.error} onRetry={() => { void branches.refetch(); rules.refetch() }} />
          ) : stores.length === 0 ? (
            <EmptyState title={t('supplyChain.rules.noStores')} />
          ) : (
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('supplyChain.rules.col.store')}</TableHead>
                    <TableHead>{t('supplyChain.rules.col.min')}</TableHead>
                    <TableHead>{t('supplyChain.rules.col.max')}</TableHead>
                    <TableHead>{t('supplyChain.rules.col.active')}</TableHead>
                    {canManage && <TableHead className="w-32"><span className="sr-only">{t('supplyChain.col.actions')}</span></TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {stores.map((s) => {
                    const rule = rules.byStore.get(s.id)
                    // Remount when the saved rule changes so the inputs show the new baseline.
                    return <RuleRow key={`${s.id}:${rule?.id ?? 'none'}:${rule?.min_qty}:${rule?.max_qty}:${rule?.is_active}`} store={s} variant={variant} rule={rule} fallback={fallback} canManage={canManage} />
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </section>
      )}
    </PageItem>
  )
}

// ---------------------------------------------------------------- section

/** Product page: supplier catalog entries and per-store reorder rules of each variant. */
export function VariantSupplySection({ product }: { product: Product }) {
  const can = useCan()
  const t = useT()
  const showSuppliers = can(SUPPLY_PERMISSIONS.viewPurchasing)
  const showRules = can(SUPPLY_PERMISSIONS.viewInventory) && product.type === 'standard' && product.track_stock
  const variants = product.variants.filter((v) => v.is_active)
  const [variantId, setVariantId] = useState(variants[0]?.id ?? '')
  const current = variants.find((v) => v.id === variantId) ?? variants[0]

  if ((!showSuppliers && !showRules) || !current || product.type !== 'standard') return null
  const variant = toCatalogVariant(product, current)

  return (
    <Card className="mx-auto w-full max-w-5xl">
      <CardHead title={t('supplyChain.section.title')} description={t('supplyChain.section.description')} />
      <CardContent className="flex flex-col gap-6">
        {variants.length > 1 && (
          <PageItem id="variant">
            {(words) => (
              <div className="flex flex-col gap-1.5 sm:max-w-xs">
                <Label htmlFor="supply-variant">{words(t('supplyChain.section.variant'))}</Label>
                <Select value={current.id} onValueChange={setVariantId}>
                  <SelectTrigger id="supply-variant" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {variants.map((v) => <SelectItem key={v.id} value={v.id}>{variantName(v) ?? v.sku} <span className="font-mono text-muted-foreground">({v.sku})</span></SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}
          </PageItem>
        )}
        {showSuppliers && <SuppliersPanel key={`s-${variant.id}`} variant={variant} />}
        {showRules && <ReorderRulesPanel key={`r-${variant.id}`} variant={variant} fallback={current.reorder_level} />}
      </CardContent>
    </Card>
  )
}
