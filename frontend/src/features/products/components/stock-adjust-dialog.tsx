import { useId, useState } from 'react'
import { Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { SerialsDialog } from '@/components/common/serials-dialog'
import { StoreSelect } from '@/components/common/store-select'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useGridStockAdjustmentMutation, type VariantStock } from '@/features/products/api'
import { shareStock } from '@/features/products/variant-grid'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'
import { ApiError } from '@/lib/api/client'
import { isZeroDecimal, subtractDecimal, sumDecimals, trimDecimal } from '@/lib/money'
import { cn } from '@/lib/utils'

export type StockTarget = { variant_id: string; label: string; stock: VariantStock | null | undefined }

/** ST3: `count` = "Set to counted" (reason `count`, `counted_quantity`; the server posts counted − on hand). */
type Mode = 'add' | 'remove' | 'count'

type GridReason = 'correction' | 'count' | 'damage' | 'expiry' | 'theft' | 'other'

/** Names in `products.adjust.reason.<reason>`. */
const REASONS: Record<Exclude<Mode, 'count'>, GridReason[]> = {
  add: ['correction', 'count', 'other'],
  remove: ['correction', 'count', 'damage', 'expiry', 'theft', 'other'],
}

const MODE_LABEL = { add: 'products.adjust.add', remove: 'products.adjust.remove', count: 'products.adjust.count' } as const
const LINE_LABEL = { add: 'products.adjust.addTo', remove: 'products.adjust.removeFrom', count: 'products.adjust.countedOf' } as const

const QUANTITY = /^\d{1,15}(\.\d{1,3})?$/
const WHOLE = /^\d{1,15}(\.0{1,3})?$/

function storeQuantity(stock: VariantStock | null | undefined, storeId: string): string {
  const row = stock?.by_store.find((s) => s.store_id === storeId)
  return trimDecimal(row?.quantity ?? '0')
}

/** "+3" / "−2" / null (no change), exact decimals. */
function expectedChange(counted: string, now: string): string | null {
  const diff = trimDecimal(subtractDecimal(counted, now))
  if (isZeroDecimal(diff)) return null
  return diff.startsWith('-') ? `−${diff.slice(1)}` : `+${diff}`
}

type Props = {
  productId: string
  targets: StockTarget[]
  allowDecimal: boolean
  /** SC10b: the bulk action "Set stock (counted)" opens on "Set to counted". */
  initialMode?: Mode
  /** SC10c: a quantity from the grid's bulk bar, filled in on every line. */
  initialQuantity?: string
  /** SC10d: `initialQuantity` is a total to split equally over the lines. */
  initialSplit?: boolean
  /** SC10d: stock added needs a batch number (one for the whole adjustment) / one serial per unit. Only adding is offered then. */
  trackBatches?: boolean
  trackSerials?: boolean
  onClose: () => void
}

/**
 * "Adjust stock" from the variant grid (P1a §2): one Inventory adjustment for the chosen store,
 * with the note "Variant grid" (audited, in a transaction on the server). Not idempotent, so the
 * button is disabled while it posts and the product is fetched again afterwards.
 */
export function StockAdjustDialog({ productId, targets, allowDecimal, initialMode = 'add', initialQuantity, initialSplit = false, trackBatches = false, trackSerials = false, onClose }: Props) {
  const ids = useId()
  const t = useT()
  const post = useGridStockAdjustmentMutation(productId)
  const [storeId, setStoreId] = useState<string | null>(null)
  const [mode, setMode] = useState<Mode>(initialMode)
  const [reason, setReason] = useState<GridReason>('correction')
  const [quantities, setQuantities] = useState<Record<string, string>>(() => {
    if (!initialQuantity) return {}
    const shares = initialSplit ? shareStock(initialQuantity, targets.length, allowDecimal) : null
    return Object.fromEntries(targets.map((x, i) => [x.variant_id, shares?.[i] ?? initialQuantity]))
  })
  const [sameForAll, setSameForAll] = useState(initialQuantity ?? '')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [batchNumber, setBatchNumber] = useState('')
  const [expiresOn, setExpiresOn] = useState('')
  const [serials, setSerials] = useState<Record<string, string[]>>({})
  const tracked = trackBatches || trackSerials
  const counting = mode === 'count'
  // A stock count moves quantities without serials, so it is no reason to add serial-numbered units.
  const reasons = mode === 'count' ? [] : REASONS[mode].filter((r) => !(trackSerials && r === 'count'))
  const typedLines = targets.map((x) => (quantities[x.variant_id] ?? '').trim()).filter((q) => q !== '')
  const lineTotal = typedLines.length > 0 && typedLines.every((q) => QUANTITY.test(q)) ? trimDecimal(sumDecimals(typedLines, 3)) : null

  const fillSame = () => {
    setErrors({})
    setQuantities(Object.fromEntries(targets.map((x) => [x.variant_id, sameForAll.trim()])))
  }
  const fillSplit = () => {
    const total = sameForAll.trim()
    const shares = QUANTITY.test(total) && (allowDecimal || WHOLE.test(total)) ? shareStock(total, targets.length, allowDecimal) : null
    setErrors(shares ? {} : { fill: !QUANTITY.test(total) ? t('products.adjust.quantityInvalid') : !allowDecimal && !WHOLE.test(total) ? t('products.adjust.wholeOnly') : t('products.adjust.splitTooSmall', { count: targets.length }) })
    if (shares) setQuantities(Object.fromEntries(targets.map((x, i) => [x.variant_id, shares[i]!])))
  }

  const submit = () => {
    const next: Record<string, string> = {}
    if (!storeId) next.store = t('products.adjust.chooseStore')
    if (trackBatches && !batchNumber.trim()) next.batch = t('products.adjust.batchRequired')
    const lines: { variant_id: string; quantity?: string; counted_quantity?: string; batch_number?: string; expires_on?: string; serials?: string[] }[] = []
    for (const target of targets) {
      const q = (quantities[target.variant_id] ?? '').trim()
      if (q === '') continue
      // A counted 0 is valid ("we have none"); a change must be above zero.
      if (!QUANTITY.test(q) || (!counting && /^0+(\.0+)?$/.test(q))) next[target.variant_id] = t(counting ? 'products.adjust.countedInvalid' : 'products.adjust.quantityInvalid')
      else if (!allowDecimal && !WHOLE.test(q)) next[target.variant_id] = t('products.adjust.wholeOnly')
      else if (trackSerials && (serials[target.variant_id] ?? []).length !== Number(trimDecimal(q))) next[target.variant_id] = t('products.adjust.serialsNeeded', { count: trimDecimal(q), entered: String((serials[target.variant_id] ?? []).length) })
      else if (tracked)
        lines.push({
          variant_id: target.variant_id,
          quantity: q,
          ...(trackBatches ? { batch_number: batchNumber.trim(), ...(expiresOn ? { expires_on: expiresOn } : {}) } : {}),
          ...(trackSerials ? { serials: serials[target.variant_id] } : {}),
        })
      else lines.push(counting ? { variant_id: target.variant_id, counted_quantity: q } : { variant_id: target.variant_id, quantity: mode === 'remove' ? `-${q}` : q })
    }
    if (lines.length === 0 && Object.keys(next).every((k) => k === 'store' || k === 'batch')) next.form = t('products.adjust.noLines')
    setErrors(next)
    if (Object.keys(next).length > 0 || !storeId) return

    post.mutate(
      { store_id: storeId, reason: counting ? 'count' : reason, lines },
      {
        onSuccess: (adjustment) => {
          toast.success(t('products.adjust.done', { number: adjustment.number }))
          onClose()
        },
        onError: (error) => {
          // Server errors go back to their line: `lines.{i}.*` paths, or the variant a stock error names.
          const found: Record<string, string> = {}
          const form: string[] = []
          if (error instanceof ApiError && error.code === 'VALIDATION_FAILED') {
            for (const [key, messages] of Object.entries(error.fieldErrors)) {
              const line = /^lines\.(\d+)\./.exec(key)
              const variantId = line ? lines[Number(line[1])]?.variant_id : undefined
              if (key === 'store_id') found.store = messages[0] ?? ''
              else if (variantId) found[variantId] ??= messages[0] ?? ''
              else form.push(messages[0] ?? '')
            }
          } else if (error instanceof ApiError && typeof error.details.variant_id === 'string' && targets.some((x) => x.variant_id === error.details.variant_id)) {
            found[error.details.variant_id] = errorMessage(error)
          } else {
            form.push(errorMessage(error))
          }
          setErrors({ ...found, form: form.join(' ') })
        },
      },
    )
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !post.isPending && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('products.adjust.title')}</DialogTitle>
          <DialogDescription>{t('products.adjust.description')}</DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            if (!post.isPending) submit()
          }}
        >
          <div className="flex flex-col gap-1.5">
            <Label>{t('products.adjust.store')}</Label>
            <StoreSelect value={storeId} onChange={setStoreId} aria-label={t('products.adjust.storeLabel')} invalid={!!errors.store} />
            {errors.store && <p className="text-sm text-destructive">{errors.store}</p>}
          </div>
          {tracked ? (
            <p className="text-xs text-muted-foreground">{t('products.grid.trackedStock')}</p>
          ) : (
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1.5 text-sm font-medium">{t('products.adjust.change')}</legend>
              <div className="flex flex-wrap gap-4">
                {(['add', 'remove', 'count'] as const).map((m) => (
                  <label key={m} className="flex items-center gap-2 text-sm">
                    <input
                      type="radio"
                      name={`${ids}-mode`}
                      value={m}
                      checked={mode === m}
                      onChange={() => {
                        setMode(m)
                        if (m !== 'count' && !REASONS[m].includes(reason)) setReason('correction')
                      }}
                      className="size-4 accent-primary"
                    />
                    {t(MODE_LABEL[m])}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          {trackBatches && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${ids}-batch`}>{t('products.adjust.batchNumber')}</Label>
                <Input id={`${ids}-batch`} maxLength={64} value={batchNumber} aria-invalid={errors.batch ? true : undefined} onChange={(e) => setBatchNumber(e.target.value)} />
                {errors.batch && <p className="text-sm text-destructive">{errors.batch}</p>}
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${ids}-expiry`}>{t('products.adjust.expiry')}</Label>
                <Input id={`${ids}-expiry`} type="date" value={expiresOn} onChange={(e) => setExpiresOn(e.target.value)} />
              </div>
            </div>
          )}
          {/* A counted quantity is only accepted with the reason "Stock count": no choice in that mode. */}
          {counting ? (
            <p className="text-xs text-muted-foreground">{t('products.adjust.countHint')}</p>
          ) : (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${ids}-reason`}>{t('products.adjust.reason')}</Label>
              <Select value={reason} onValueChange={(v) => setReason(v as GridReason)}>
                <SelectTrigger id={`${ids}-reason`} className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>{reasons.map((r) => <SelectItem key={r} value={r}>{t(`products.adjust.reason.${r}`)}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          )}
          {targets.length > 1 && (
            <div className="flex flex-wrap items-end gap-2">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${ids}-same`}>{t('products.adjust.sameForAll')}</Label>
                <Input
                  id={`${ids}-same`}
                  className="w-28"
                  inputMode={allowDecimal ? 'decimal' : 'numeric'}
                  value={sameForAll}
                  onChange={(e) => setSameForAll(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter') return
                    e.preventDefault()
                    fillSame()
                  }}
                />
              </div>
              <Button type="button" variant="outline" onClick={fillSame}>{t('products.adjust.applyToAll')}</Button>
              <Button type="button" variant="outline" onClick={fillSplit}>{t('products.adjust.split')}</Button>
              <p className={errors.fill ? 'w-full text-sm text-destructive' : 'w-full text-xs text-muted-foreground'}>{errors.fill ?? t('products.adjust.splitHint')}</p>
            </div>
          )}
          <div className="flex flex-col gap-2">
            {targets.map((target) => {
              const id = `${ids}-${target.variant_id}`
              const typed = (quantities[target.variant_id] ?? '').trim()
              const change = counting && storeId && target.stock && QUANTITY.test(typed) ? expectedChange(typed, storeQuantity(target.stock, storeId)) : undefined
              return (
                <div key={target.variant_id} className={cn('grid items-center gap-2', trackSerials ? 'grid-cols-[minmax(0,1fr)_7rem_auto]' : 'grid-cols-[minmax(0,1fr)_7rem]')}>
                  <Label htmlFor={id} className="flex flex-col items-start gap-0.5">
                    <span>{t(LINE_LABEL[mode], { label: target.label })}</span>
                    {storeId && <span className="text-xs font-normal text-muted-foreground">{t('products.adjust.nowInStore', { quantity: storeQuantity(target.stock, storeId) })}</span>}
                    {change !== undefined && <span className="text-xs font-normal">{change === null ? t('products.adjust.noChange') : t('products.adjust.willChange', { change })}</span>}
                  </Label>
                  <Input
                    id={id}
                    inputMode={allowDecimal ? 'decimal' : 'numeric'}
                    placeholder={counting ? undefined : '0'}
                    value={quantities[target.variant_id] ?? ''}
                    aria-invalid={errors[target.variant_id] ? true : undefined}
                    onChange={(e) => setQuantities((q) => ({ ...q, [target.variant_id]: e.target.value }))}
                  />
                  {trackSerials && (
                    <SerialsDialog label={target.label} quantity={WHOLE.test(typed) ? trimDecimal(typed) : typed} serials={serials[target.variant_id] ?? []} onChange={(list) => setSerials((s) => ({ ...s, [target.variant_id]: list }))} />
                  )}
                  {errors[target.variant_id] && <p className="col-span-full text-sm text-destructive">{errors[target.variant_id]}</p>}
                </div>
              )
            })}
          </div>
          {/* SC10c: what the adjustment adds or removes in all (exact decimals), next to the lines. */}
          {!counting && targets.length > 1 && lineTotal !== null && (
            <p className="text-sm font-medium" data-testid="adjust-total">{t('products.adjust.total', { quantity: lineTotal })}</p>
          )}
          {errors.form && <p role="alert" className="text-sm text-destructive">{errors.form}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={post.isPending}>{t('common.cancel')}</Button>
            <Button type="submit" disabled={post.isPending}>
              {post.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
              {t(MODE_LABEL[mode])}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
