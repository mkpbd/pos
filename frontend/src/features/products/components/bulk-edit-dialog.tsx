import { useMemo, useState } from 'react'
import { Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { flattenCategoryTree, useCatalogList } from '@/features/catalog/api'
import { CategoryField } from '@/features/products/components/category-field'
import { BULK_PRICE_ROUNDINGS, useBulkUpdateProductsMutation, type BulkProductChanges } from '@/features/products/api'
import { useT } from '@/i18n/use-i18n'
import { ApiError } from '@/lib/api/client'

const NONE = '__none__'
const MONEY = /^-?\d{1,16}(\.\d{1,2})?$/
const PERCENT = /^-?\d{1,3}(\.\d{1,2})?$/
const LEVEL = /^\d{1,15}(\.\d{1,3})?$/

type PriceField = NonNullable<BulkProductChanges['price']>['field']
type PriceMode = NonNullable<BulkProductChanges['price']>['mode']

/**
 * SC10: one change for many products. Each field has a switch; only switched-on fields are sent,
 * so an untouched field never overwrites what a product has.
 */
export function BulkEditDialog({ open, onOpenChange, products, onDone }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  products: { id: string; name: string }[]
  onDone: () => void
}) {
  const t = useT()
  const save = useBulkUpdateProductsMutation()
  const categories = useCatalogList('categories', open)
  const brands = useCatalogList('brands', open)
  const taxRates = useCatalogList('taxRates', open)
  const tree = useMemo(() => flattenCategoryTree(categories.data ?? []), [categories.data])

  const [on, setOn] = useState<Record<string, boolean>>({})
  const [category, setCategory] = useState(NONE)
  const [addCategories, setAddCategories] = useState<string[]>([])
  const [brand, setBrand] = useState(NONE)
  const [taxRate, setTaxRate] = useState(NONE)
  const [active, setActive] = useState('true')
  const [maxDiscount, setMaxDiscount] = useState('')
  const [reorderLevel, setReorderLevel] = useState('')
  const [priceField, setPriceField] = useState<PriceField>('selling_price')
  const [priceMode, setPriceMode] = useState<PriceMode>('percent')
  const [priceValue, setPriceValue] = useState('')
  const [round, setRound] = useState<string>('0.01')
  const [error, setError] = useState<string | null>(null)

  const toggle = (key: string, value: boolean) => setOn((o) => ({ ...o, [key]: value }))

  const submit = () => {
    const changes: BulkProductChanges = {}
    if (on.category) changes.category_id = category === NONE ? null : category
    if (on.addCategories) {
      if (addCategories.length === 0) return setError(t('products.bulk.addCategoriesEmpty'))
      changes.add_category_ids = addCategories
    }
    if (on.brand) changes.brand_id = brand === NONE ? null : brand
    if (on.taxRate) changes.tax_rate_id = taxRate === NONE ? null : taxRate
    if (on.status) changes.is_active = active === 'true'
    if (on.maxDiscount) {
      const v = maxDiscount.trim()
      if (v !== '' && !(PERCENT.test(v) && Number(v) >= 0 && Number(v) <= 100)) return setError(t('products.validation.percent'))
      changes.max_discount_percent = v === '' ? null : v
    }
    if (on.reorderLevel) {
      if (!LEVEL.test(reorderLevel.trim())) return setError(t('products.validation.decimals3'))
      changes.reorder_level = reorderLevel.trim()
    }
    if (on.price) {
      const v = priceValue.trim()
      if (!(priceMode === 'percent' ? PERCENT : MONEY).test(v) || (priceMode === 'set' && Number(v) < 0)) return setError(t('products.validation.amount'))
      changes.price = { field: priceField, mode: priceMode, value: v, round: round === '0.01' ? null : round }
    }
    if (Object.keys(changes).length === 0) return setError(t('products.bulk.nothing'))
    setError(null)
    save.mutate(
      { product_ids: products.map((p) => p.id), changes },
      {
        onSuccess: (result) => {
          toast.success(t('products.bulk.updated', { products: result.products, variants: result.variants }))
          onOpenChange(false)
          onDone()
        },
        onError: (e) => setError(e instanceof ApiError ? Object.values(e.fieldErrors)[0]?.[0] ?? e.message : String(e)),
      },
    )
  }

  const row = (key: string, label: string, control: React.ReactNode) => (
    <div className="grid grid-cols-[auto_8rem_minmax(0,1fr)] items-center gap-3">
      <Checkbox id={`bulk-${key}`} checked={!!on[key]} onCheckedChange={(v) => toggle(key, v === true)} aria-label={label} />
      <Label htmlFor={`bulk-${key}`} className="font-normal">{label}</Label>
      <div className={on[key] ? undefined : 'opacity-50'}>{control}</div>
    </div>
  )

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t('products.bulk.title', { count: products.length })}</DialogTitle>
          <DialogDescription>{t('products.bulk.description')}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          {row('category', t('products.bulk.category'), (
            <Select value={category} onValueChange={setCategory} disabled={!on.category}>
              <SelectTrigger aria-label={t('products.bulk.category')} className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>{t('products.bulk.none')}</SelectItem>
                {tree.map((c) => <SelectItem key={c.id} value={c.id}>{c.path}</SelectItem>)}
              </SelectContent>
            </Select>
          ))}
          {row('addCategories', t('products.bulk.addCategories'), (
            <div className="grid grid-cols-1 gap-1">
              <CategoryField noMain value={addCategories} onChange={setAddCategories} disabled={!on.addCategories} aria-label={t('products.bulk.addCategories')} options={tree.filter((c) => c.is_active)} />
              <p className="text-xs text-muted-foreground">{t('products.bulk.addCategoriesHint')}</p>
            </div>
          ))}
          {row('brand', t('products.bulk.brand'), (
            <Select value={brand} onValueChange={setBrand} disabled={!on.brand}>
              <SelectTrigger aria-label={t('products.bulk.brand')} className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>{t('products.bulk.none')}</SelectItem>
                {(brands.data ?? []).filter((b) => b.is_active).map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}
              </SelectContent>
            </Select>
          ))}
          {row('taxRate', t('products.bulk.taxRate'), (
            <Select value={taxRate} onValueChange={setTaxRate} disabled={!on.taxRate}>
              <SelectTrigger aria-label={t('products.bulk.taxRate')} className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>{t('products.bulk.none')}</SelectItem>
                {(taxRates.data ?? []).filter((r) => r.is_active).map((r) => <SelectItem key={r.id} value={r.id}>{r.name} ({r.rate}%)</SelectItem>)}
              </SelectContent>
            </Select>
          ))}
          {row('status', t('products.bulk.status'), (
            <Select value={active} onValueChange={setActive} disabled={!on.status}>
              <SelectTrigger aria-label={t('products.bulk.status')} className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="true">{t('products.bulk.active')}</SelectItem>
                <SelectItem value="false">{t('products.bulk.inactive')}</SelectItem>
              </SelectContent>
            </Select>
          ))}
          {row('maxDiscount', t('products.bulk.maxDiscount'), (
            <Input aria-label={t('products.bulk.maxDiscount')} inputMode="decimal" placeholder={t('products.bulk.noLimit')} value={maxDiscount} onChange={(e) => setMaxDiscount(e.target.value)} disabled={!on.maxDiscount} />
          ))}
          {row('reorderLevel', t('products.bulk.reorderLevel'), (
            <Input aria-label={t('products.bulk.reorderLevel')} inputMode="decimal" value={reorderLevel} onChange={(e) => setReorderLevel(e.target.value)} disabled={!on.reorderLevel} />
          ))}
          {row('price', t('products.bulk.price'), (
            <div className="grid gap-2 sm:grid-cols-2">
              <Select value={priceField} onValueChange={(v) => setPriceField(v as PriceField)} disabled={!on.price}>
                <SelectTrigger aria-label={t('products.bulk.priceField')} className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {(['selling_price', 'purchase_price', 'wholesale_price'] as const).map((f) => <SelectItem key={f} value={f}>{t(`products.bulk.price.${f}`)}</SelectItem>)}
                </SelectContent>
              </Select>
              <Select value={priceMode} onValueChange={(v) => setPriceMode(v as PriceMode)} disabled={!on.price}>
                <SelectTrigger aria-label={t('products.bulk.priceMode')} className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {(['set', 'percent', 'amount'] as const).map((m) => <SelectItem key={m} value={m}>{t(`products.bulk.mode.${m}`)}</SelectItem>)}
                </SelectContent>
              </Select>
              <Input aria-label={t('products.bulk.priceValue')} inputMode="decimal" placeholder={priceMode === 'percent' ? '-10' : '0.00'} value={priceValue} onChange={(e) => setPriceValue(e.target.value)} disabled={!on.price} />
              <Select value={round} onValueChange={setRound} disabled={!on.price}>
                <SelectTrigger aria-label={t('products.bulk.round')} className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {BULK_PRICE_ROUNDINGS.map((r) => <SelectItem key={r} value={r}>{t(`products.bulk.round.${r}`)}</SelectItem>)}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground sm:col-span-2">{t('products.bulk.priceHint')}</p>
            </div>
          ))}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
          <Button onClick={submit} disabled={save.isPending}>
            {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            {t('products.bulk.apply', { count: products.length })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
