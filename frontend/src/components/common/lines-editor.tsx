import { Fragment } from 'react'
import { Controller, useFieldArray, useWatch, type Control, type FieldErrors, type UseFormRegister, type UseFormSetValue } from 'react-hook-form'
import { PlusIcon, Trash2Icon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { acceptedQuantity, emptyLine, exactPackCount, inPack, linePacks, packPrice, packQuantity, packUnitCost, withAcceptedQuantity, type LinesForm } from '@/components/common/line-values'
import { SerialsDialog } from '@/components/common/serials-dialog'
import { VariantPicker } from '@/components/common/variant-picker'
import { useBatchesQuery, useStockOnHandQuery } from '@/features/inventory/api'
import { serialsMode, serialsNeeded } from '@/features/inventory/lines'
import { useI18n, useT } from '@/i18n/use-i18n'
import { isZeroDecimal, subtractDecimal, trimDecimal } from '@/lib/money'

/** The unit select's "pieces" (stock units) choice. */
const PIECES = '__pieces__'

type Config = {
  /** Show a unit cost column. */
  cost?: 'required' | 'optional'
  /** Show a tax % column. */
  tax?: boolean
  /** Batch handling for batch-tracked products: 'in' asks for number + expiry, 'out' picks an existing batch, 'signed' decides by the quantity's sign. */
  batch?: 'in' | 'out' | 'signed'
  /** Store whose batches can be picked for outgoing lines. */
  storeId?: string | null
  /** Allow negative quantities (adjustments). */
  signed?: boolean
  /** Products are fixed (lines copied from another document). */
  fixedProducts?: boolean
  stockedOnly?: boolean
  currency?: string
  /** Stock count: the quantity is what was counted; shows "In stock now" and the resulting difference per line. */
  count?: boolean
  /** ST2a purchase lines: "Free qty" and "Disc %" columns. */
  discount?: boolean
  /** Placeholder of an empty cost (what the server uses instead); turns off the last-purchase-cost pre-fill. */
  costPlaceholder?: string
  /** ST2d serial-tracked products: 'in' types / scans new serials, 'out' also offers the store's in-stock serials, 'signed' decides by the quantity's sign. */
  serials?: 'in' | 'out' | 'signed'
  /** SC5 receipts: a "Quality check" row per line — rejected quantity, reason and note; serials are for the accepted units. */
  quality?: boolean
  /** SC5: the rejection reasons offered (value → label). */
  rejectionReasons?: Record<string, string>
}

type Props<T extends LinesForm> = {
  control: Control<T>
  register: UseFormRegister<T>
  setValue: UseFormSetValue<T>
  errors: FieldErrors<T>
  config: Config
}

function lineError(errors: FieldErrors<LinesForm>, index: number, field: string): string | undefined {
  const row = (errors.lines as unknown as Record<string, Record<string, { message?: string }>> | undefined)?.[index]
  return row?.[field]?.message
}

function BatchPicker({ variantId, storeId, value, onChange, invalid }: { variantId: string; storeId: string | null | undefined; value: string | null; onChange: (id: string) => void; invalid?: boolean }) {
  const t = useT()
  const batches = useBatchesQuery({ variant_id: variantId, store_id: storeId ?? undefined }, !!storeId)

  return (
    <Select value={value ?? undefined} onValueChange={onChange} disabled={!storeId}>
      <SelectTrigger className="w-full" aria-label={t('inventory.col.batch')} aria-invalid={invalid || undefined}>
        <SelectValue placeholder={storeId ? t('inventory.lines.chooseBatch') : t('inventory.lines.chooseStoreFirst')} />
      </SelectTrigger>
      <SelectContent>
        {(batches.data ?? []).map((b) => (
          <SelectItem key={b.batch.id} value={b.batch.id}>
            {b.batch.batch_number} · {b.quantity}{b.batch.expires_on && ` · ${t('inventory.lines.exp', { date: b.batch.expires_on })}`}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

type CountLine = { variantId: string | undefined; storeId: string | null | undefined; batchId: string | null | undefined; trackBatches: boolean }

/** "In stock now" of a stock count line (read-only). */
function StockNowCell({ line }: { line: CountLine }) {
  const t = useT()
  const stock = useStockOnHandQuery(line.variantId, line.storeId, line.batchId, line.trackBatches)
  const hint = !line.storeId ? t('inventory.lines.chooseStore') : line.trackBatches && !line.batchId ? t('inventory.lines.chooseBatch') : null

  return (
    <td className="pr-2">
      <output className="block py-1.5 font-mono tabular-nums" aria-label={t('inventory.lines.inStockNow')}>
        {hint ? <span className="font-sans text-xs text-muted-foreground">{hint}</span> : stock.quantity === null ? (stock.isPending && line.variantId ? '…' : '—') : trimDecimal(stock.quantity)}
      </output>
    </td>
  )
}

/** Counted − in stock now: what the count will add (+) or remove (−). */
function DifferenceCell({ line, counted }: { line: CountLine; counted: string }) {
  const t = useT()
  const stock = useStockOnHandQuery(line.variantId, line.storeId, line.batchId, line.trackBatches)
  const valid = /^\d{1,15}(\.\d{1,3})?$/.test(counted)
  const diff = valid && stock.quantity !== null ? subtractDecimal(counted, stock.quantity) : null
  const sign = diff === null || isZeroDecimal(diff) ? 0 : diff.startsWith('-') ? -1 : 1

  return (
    <td className="pr-2">
      <output className="block py-1.5 font-mono tabular-nums" aria-label={t('inventory.lines.difference')} aria-live="polite">
        {diff === null ? '—' : sign === 0 ? <span className="font-sans text-xs text-muted-foreground">{t('inventory.lines.noChange')}</span> : (
          <span className={sign > 0 ? 'text-success-soft-foreground' : 'text-destructive-soft-foreground'}>{sign > 0 ? '+' : '−'}{trimDecimal(diff.replace('-', ''))}</span>
        )}
      </output>
    </td>
  )
}

/**
 * Editable product lines of a stock or purchase document. Shows only an estimate of line
 * amounts for orientation; the server computes the binding totals.
 */
export function LinesEditor<T extends LinesForm>({ control, register, setValue, errors, config }: Props<T>) {
  const { t, money } = useI18n()
  // The editor only touches the `lines` part of the parent form.
  const c = control as unknown as Control<LinesForm>
  const reg = register as unknown as UseFormRegister<LinesForm>
  const set = setValue as unknown as UseFormSetValue<LinesForm>
  const errs = errors as FieldErrors<LinesForm>
  const { fields, append, remove } = useFieldArray({ control: c, name: 'lines' })
  const lines = useWatch({ control: c, name: 'lines' })
  const columns = 3 + (config.count ? 2 : 0) + (config.discount ? 2 : 0) + (config.cost ? 1 : 0) + (config.tax ? 1 : 0) + (config.batch ? 1 : 0)

  return (
    <div className="flex flex-col gap-2">
      <div className="relative overflow-x-auto">
        <table className="w-full min-w-3xl border-separate border-spacing-y-1 text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr>
              <th className="w-[34%] font-medium">{t('inventory.col.product')}</th>
              {config.count && <th className="w-24 font-medium">{t('inventory.lines.inStockNow')}</th>}
              <th className="w-28 font-medium">{config.count ? t('inventory.lines.counted') : t('inventory.col.quantity')}</th>
              {config.count && <th className="w-24 font-medium">{t('inventory.lines.difference')}</th>}
              {config.discount && <th className="w-20 font-medium">{t('inventory.lines.freeQty')}</th>}
              {config.cost && <th className="w-32 font-medium">{t('inventory.lines.unitCost')}{config.cost === 'optional' && ` ${t('inventory.lines.opt')}`}</th>}
              {config.discount && <th className="w-20 font-medium">{t('inventory.lines.disc')}</th>}
              {config.tax && <th className="w-24 font-medium">{t('inventory.lines.tax')}</th>}
              {config.batch && <th className="font-medium">{t('inventory.col.batch')}</th>}
              <th className="w-10"><span className="sr-only">{t('inventory.lines.remove')}</span></th>
            </tr>
          </thead>
          <tbody>
            {fields.map((field, i) => {
              const line = lines?.[i]
              const variant = line?.variant
              const negative = (line?.quantity ?? '').trim().startsWith('-')
              // A count names the batch on the shelf; signed lines decide by the sign.
              const batchMode = config.count ? 'out' : config.batch === 'signed' ? (negative ? 'out' : 'in') : config.batch
              const countLine: CountLine = { variantId: variant?.id, storeId: config.storeId, batchId: line?.batch_id, trackBatches: !!variant?.track_batches }
              const err = (f: string) => lineError(errs, i, f)
              // SC8 (replaces the ST2c "Pack" helper): a line can be entered in one of the variant's packs
              // (carton of 24) — packs × units = quantity, price per pack ÷ units = unit cost (4 dp).
              const packs = config.cost && !config.count && !config.signed ? linePacks(line) : []
              const packed = packs.length > 0 && inPack(line)
              const packUnits = packed ? (line?.units_per_pack ?? '') : ''
              const pieceUnit = variant?.unit_code ?? 'pcs'
              const fillFromPack = (next: { units?: string; count?: string; cost?: string }) => {
                const units = next.units ?? packUnits
                if (!units) return
                set(`lines.${i}.quantity`, packQuantity(next.count ?? line?.pack_quantity ?? '', units) ?? '', { shouldValidate: !!err('quantity') })
                if (config.cost) set(`lines.${i}.unit_cost`, packUnitCost(next.cost ?? line?.pack_unit_cost ?? '', units) ?? '', { shouldValidate: !!err('unit_cost') })
              }
              const choosePack = (id: string) => {
                const pack = packs.find((p) => p.id === id)
                if (!pack) {
                  set(`lines.${i}.pack_barcode_id`, '')
                  set(`lines.${i}.pack_quantity`, '')
                  set(`lines.${i}.pack_unit_cost`, '')
                  return
                }
                // Keep what was typed in pieces when it converts exactly (48 pcs → 2 cartons of 24).
                const count = exactPackCount(line?.quantity ?? '', pack.units) ?? ''
                const price = line?.unit_cost?.trim() ? (packPrice(line.unit_cost, pack.units) ?? '') : ''
                set(`lines.${i}.pack_barcode_id`, pack.id)
                set(`lines.${i}.units_per_pack`, pack.units)
                set(`lines.${i}.pack_name`, pack.pack_name)
                set(`lines.${i}.pack_quantity`, count)
                set(`lines.${i}.pack_unit_cost`, price)
                fillFromPack({ units: pack.units, count, cost: price })
              }

              const rejected = (line?.rejected_quantity ?? '').trim()
              const rejects = rejected !== '' && !/^0+(\.0+)?$/.test(rejected)
              const accepted = acceptedQuantity(line?.quantity ?? '', line?.rejected_quantity)

              return (
                <Fragment key={field.id}>
                <tr className="align-top">
                  <td className="pr-2">
                    {config.fixedProducts ? (
                      <div className="py-1.5">
                        <div className="font-medium">{variant?.label}</div>
                        <div className="font-mono text-xs text-muted-foreground">{variant?.sku}</div>
                      </div>
                    ) : (
                      <Controller
                        control={c}
                        name={`lines.${i}.variant`}
                        render={({ field: f }) => (
                          <VariantPicker
                            value={f.value}
                            stockedOnly={config.stockedOnly}
                            invalid={!!err('variant') || !!err('variant_id')}
                            aria-label={t('inventory.lines.productOf', { n: i + 1 })}
                            onChange={(option) => {
                              f.onChange(option)
                              set(`lines.${i}.pack_barcode_id`, undefined)
                              set(`lines.${i}.pack_quantity`, '')
                              set(`lines.${i}.pack_unit_cost`, '')
                              set(`lines.${i}.serials`, [])
                              // Pre-fill the last known cost; the user can overwrite it.
                              if (config.cost && !config.costPlaceholder && !line?.unit_cost && option.purchase_price) set(`lines.${i}.unit_cost`, option.purchase_price)
                            }}
                          />
                        )}
                      />
                    )}
                    {(err('variant') || err('variant_id')) && <p className="mt-1 text-xs text-destructive">{err('variant') ?? err('variant_id')}</p>}
                  </td>
                  {config.count && <StockNowCell line={countLine} />}
                  <td className="pr-2">
                    {packed ? (
                      <>
                        <Input
                          key="packs"
                          aria-label={t('inventory.lines.packsOf', { n: i + 1 })}
                          inputMode="decimal"
                          placeholder={line?.pack_name || t('inventory.lines.packs')}
                          aria-invalid={!!(err('pack_quantity') || err('quantity')) || undefined}
                          {...reg(`lines.${i}.pack_quantity`, { onChange: (e: { target: { value: string } }) => fillFromPack({ count: e.target.value }) })}
                        />
                        <output className="mt-1 block text-xs text-muted-foreground" aria-label={t('inventory.lines.inPieces', { n: i + 1 })}>
                          = {trimDecimal(line?.quantity) || '—'} {pieceUnit}
                          {config.cost && line?.unit_cost ? ` @ ${money(line.unit_cost, undefined, 4)} / ${pieceUnit}` : ''}
                          {line?.max_quantity ? ` · ${t('inventory.lines.max', { max: line.max_quantity })}` : ''}
                        </output>
                        {(err('pack_quantity') || err('quantity')) && <p className="text-xs text-destructive">{err('pack_quantity') ?? err('quantity')}</p>}
                      </>
                    ) : (
                      <>
                        <Input
                          key="pieces"
                          aria-label={config.count ? t('inventory.lines.countedOf', { n: i + 1 }) : t('inventory.lines.quantityOf', { n: i + 1 })}
                          inputMode="decimal"
                          placeholder={config.signed && !config.count ? '+/−' : '0'}
                          aria-invalid={!!err('quantity') || undefined}
                          {...reg(`lines.${i}.quantity`)}
                        />
                        <p className="mt-1 text-xs text-muted-foreground">
                          {variant?.unit_code}{line?.max_quantity && ` · ${t('inventory.lines.max', { max: line.max_quantity })}`}
                        </p>
                        {err('quantity') && <p className="text-xs text-destructive">{err('quantity')}</p>}
                      </>
                    )}
                    {config.serials && line && variant?.track_serials && (
                      <div className="mt-1">
                        <Controller
                          control={c}
                          name={`lines.${i}.serials`}
                          render={({ field: f }) => (
                            <SerialsDialog
                              label={variant.label}
                              buttonLabel={t('inventory.lines.serialsOf', { n: i + 1 })}
                              quantity={String(serialsNeeded(config.quality ? withAcceptedQuantity(line) : line, config) ?? '')}
                              serials={f.value ?? []}
                              onChange={f.onChange}
                              pickFrom={serialsMode(config, line.quantity) === 'out' ? { storeId: config.storeId, variantId: variant.id } : undefined}
                            />
                          )}
                        />
                        {err('serials') && <p className="text-xs text-destructive">{err('serials')}</p>}
                      </div>
                    )}
                    {packs.length > 0 && (
                      <Select value={packed ? line?.pack_barcode_id : PIECES} onValueChange={choosePack}>
                        <SelectTrigger size="sm" className="mt-1 w-full" aria-label={t('inventory.lines.unitOf', { n: i + 1 })}><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value={PIECES}>{t('inventory.lines.pieces')}{variant?.unit_code ? ` (${variant.unit_code})` : ''}</SelectItem>
                          {packs.map((p) => <SelectItem key={p.id} value={p.id}>{p.pack_name ?? t('inventory.lines.pack')} ({trimDecimal(p.units)})</SelectItem>)}
                        </SelectContent>
                      </Select>
                    )}
                  </td>
                  {config.count && <DifferenceCell line={countLine} counted={(line?.quantity ?? '').trim()} />}
                  {config.discount && (
                    <td className="pr-2">
                      <Input aria-label={t('inventory.lines.freeQtyOf', { n: i + 1 })} inputMode="decimal" placeholder="0" aria-invalid={!!err('bonus_quantity') || undefined} {...reg(`lines.${i}.bonus_quantity`)} />
                      {err('bonus_quantity') && <p className="mt-1 text-xs text-destructive">{err('bonus_quantity')}</p>}
                    </td>
                  )}
                  {config.cost && (
                    <td className="pr-2">
                      {packed ? (
                        <>
                          <Input
                            key="pack-price"
                            aria-label={t('inventory.lines.packPriceOf', { n: i + 1 })}
                            inputMode="decimal"
                            placeholder={line?.pack_name ? t('inventory.lines.per', { pack: line.pack_name.toLowerCase() }) : t('inventory.lines.perPack')}
                            aria-invalid={!!(err('pack_unit_cost') || err('unit_cost')) || undefined}
                            {...reg(`lines.${i}.pack_unit_cost`, { onChange: (e: { target: { value: string } }) => fillFromPack({ cost: e.target.value }) })}
                          />
                          {(err('pack_unit_cost') || err('unit_cost')) && <p className="mt-1 text-xs text-destructive">{err('pack_unit_cost') ?? err('unit_cost')}</p>}
                        </>
                      ) : (
                        <>
                          <Input key="unit-cost" aria-label={t('inventory.lines.unitCostOf', { n: i + 1 })} inputMode="decimal" placeholder={config.costPlaceholder ?? '0.00'} aria-invalid={!!err('unit_cost') || undefined} disabled={config.signed && !config.count && negative} {...reg(`lines.${i}.unit_cost`)} />
                          {err('unit_cost') && <p className="mt-1 text-xs text-destructive">{err('unit_cost')}</p>}
                        </>
                      )}
                    </td>
                  )}
                  {config.discount && (
                    <td className="pr-2">
                      <Input aria-label={t('inventory.lines.discountOf', { n: i + 1 })} inputMode="decimal" placeholder="0" aria-invalid={!!err('discount_percent') || undefined} {...reg(`lines.${i}.discount_percent`)} />
                      {err('discount_percent') && <p className="mt-1 text-xs text-destructive">{err('discount_percent')}</p>}
                    </td>
                  )}
                  {config.tax && (
                    <td className="pr-2">
                      <Input aria-label={t('inventory.lines.taxOf', { n: i + 1 })} inputMode="decimal" placeholder={variant?.tax_rate ?? '0'} {...reg(`lines.${i}.tax_rate`)} />
                      {err('tax_rate') && <p className="mt-1 text-xs text-destructive">{err('tax_rate')}</p>}
                    </td>
                  )}
                  {config.batch && (
                    <td className="pr-2">
                      {!variant?.track_batches ? (
                        <span className="block py-1.5 text-xs text-muted-foreground">—</span>
                      ) : batchMode === 'out' ? (
                        <Controller
                          control={c}
                          name={`lines.${i}.batch_id`}
                          render={({ field: f }) => <BatchPicker variantId={variant.id} storeId={config.storeId} value={f.value} onChange={f.onChange} invalid={!!err('batch_id')} />}
                        />
                      ) : (
                        <div className="grid grid-cols-2 gap-1">
                          <Input aria-label={t('inventory.lines.batchNumberOf', { n: i + 1 })} placeholder={t('inventory.lines.batchNo')} aria-invalid={!!err('batch_number') || undefined} {...reg(`lines.${i}.batch_number`)} />
                          <Input aria-label={t('inventory.lines.expiryOf', { n: i + 1 })} type="date" {...reg(`lines.${i}.expires_on`)} />
                        </div>
                      )}
                      {(err('batch_number') || err('batch_id')) && <p className="mt-1 text-xs text-destructive">{err('batch_number') ?? err('batch_id')}</p>}
                    </td>
                  )}
                  <td>
                    {!config.fixedProducts || fields.length > 1 ? (
                      <Button type="button" variant="ghost" size="icon-sm" aria-label={t('inventory.lines.removeLine', { n: i + 1 })} disabled={fields.length === 1} onClick={() => remove(i)}>
                        <Trash2Icon />
                      </Button>
                    ) : null}
                  </td>
                </tr>
                {config.quality && (
                  <tr aria-label={t('inventory.lines.qualityOf', { n: i + 1 })}>
                    <td colSpan={columns} className="pb-2">
                      <div className="flex flex-wrap items-start gap-2 rounded-md bg-muted/50 px-2 py-1.5">
                        <span className="py-1.5 text-xs font-medium text-muted-foreground">{t('inventory.lines.quality')}</span>
                        <div className="w-24">
                          <Input aria-label={t('inventory.lines.rejectedOf', { n: i + 1 })} className="h-8" inputMode="decimal" placeholder={t('inventory.lines.rejected')} aria-invalid={!!err('rejected_quantity') || undefined} {...reg(`lines.${i}.rejected_quantity`)} />
                          {err('rejected_quantity') && <p className="mt-1 text-xs text-destructive">{err('rejected_quantity')}</p>}
                        </div>
                        {rejects && (
                          <>
                            <div className="w-40">
                              <Controller
                                control={c}
                                name={`lines.${i}.rejection_reason`}
                                render={({ field: f }) => (
                                  <Select value={f.value || undefined} onValueChange={f.onChange}>
                                    <SelectTrigger size="sm" className="w-full" aria-label={t('inventory.lines.rejectionReasonOf', { n: i + 1 })} aria-invalid={!!err('rejection_reason') || undefined}><SelectValue placeholder={t('inventory.col.reason')} /></SelectTrigger>
                                    <SelectContent>
                                      {Object.entries(config.rejectionReasons ?? {}).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
                                    </SelectContent>
                                  </Select>
                                )}
                              />
                              {err('rejection_reason') && <p className="mt-1 text-xs text-destructive">{err('rejection_reason')}</p>}
                            </div>
                            <div className="min-w-40 flex-1">
                              <Input aria-label={t('inventory.lines.rejectionNoteOf', { n: i + 1 })} className="h-8" placeholder={t('inventory.lines.noteOptional')} {...reg(`lines.${i}.rejection_note`)} />
                              {err('rejection_note') && <p className="mt-1 text-xs text-destructive">{err('rejection_note')}</p>}
                            </div>
                          </>
                        )}
                        <output className="py-1.5 text-xs" aria-label={t('inventory.lines.acceptedOf', { n: i + 1 })}>
                          {t('inventory.lines.accepted')} <span className="font-mono">{accepted ?? '—'}</span> {variant?.unit_code}
                        </output>
                      </div>
                    </td>
                  </tr>
                )}
                </Fragment>
              )
            })}
          </tbody>
        </table>
      </div>
      {typeof (errs.lines as { message?: string } | undefined)?.message === 'string' && (
        <p className="text-sm text-destructive">{(errs.lines as { message?: string }).message}</p>
      )}
      {!config.fixedProducts && (
        <Button type="button" variant="outline" size="sm" className="self-start" onClick={() => append(emptyLine())}>
          <PlusIcon data-icon="inline-start" /> {t('inventory.lines.add')}
        </Button>
      )}
      {config.cost && config.currency && <p className="text-xs text-muted-foreground">{t('inventory.lines.serverTotals', { currency: config.currency })}</p>}
    </div>
  )
}

