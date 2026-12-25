import { Fragment, useEffect, useId, useMemo, useRef, useState, type ClipboardEvent, type FormEvent, type KeyboardEvent } from 'react'
import { Controller, useFieldArray, useForm, useWatch, type Control, type Path } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { BellIcon, ChevronDownIcon, ChevronRightIcon, Loader2Icon, PackagePlusIcon, PlusIcon, Trash2Icon, Undo2Icon, WandSparklesIcon } from 'lucide-react'
import { toast } from 'sonner'
import { PageItem, PageItems } from '@/components/common/page-part'
import { usePartShows } from '@/components/common/page-part-context'
import { StoreSelect } from '@/components/common/store-select'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { useCan } from '@/features/auth/use-auth'
import { useBranchesQuery } from '@/features/branches/api'
import { useAttributesQuery } from '@/features/catalog/api'
import { useGridStockAdjustmentMutation, useSaveVariantGridMutation, type Product } from '@/features/products/api'
import { AttributeNameList, AttributeValuePicks } from '@/features/products/components/attribute-picks'
import { StockAdjustDialog, type StockTarget } from '@/features/products/components/stock-adjust-dialog'
import { VariantExtras } from '@/features/products/components/variant-extras'
import { QuantitySummary, TypedTotal, type QuantityValues } from '@/features/products/components/variant-quantity-total'
import {
  applyBulk,
  shareStock,
  barcodeErrorKey,
  bulkValueError,
  combinationCount,
  defaultSkuBase,
  generateRows,
  gridErrorKey,
  MAX_OPTIONS,
  MAX_VARIANTS,
  parseClipboard,
  rowLabel,
  rowsWithValue,
  skuFor,
  splitBarcodes,
  splitValues,
  STOCK_QUANTITY,
  STOCK_WHOLE,
  toGridInput,
  toGridValues,
  TooManyVariantsError,
  variantGridSchema,
  type BulkAction,
  type GridRow,
  type VariantGridValues,
} from '@/features/products/variant-grid'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'
import { ApiError } from '@/lib/api/client'
import { compareDecimal, sumDecimals, trimDecimal } from '@/lib/money'
import { cn } from '@/lib/utils'

/** Editable text columns in keyboard order; names in `products.grid.col.<key>` (full) and `products.grid.short.<key>` (header). */
const COLUMNS = [
  { key: 'sku', mono: true, width: 'w-52' },
  { key: 'barcodes', mono: true, width: 'w-40' },
  { key: 'purchase_price', decimal: true, width: 'w-24' },
  { key: 'selling_price', decimal: true, width: 'w-24' },
  { key: 'wholesale_price', decimal: true, width: 'w-24' },
  { key: 'compare_at_price', decimal: true, width: 'w-24' },
  { key: 'reorder_level', decimal: true, width: 'w-20' },
  { key: 'weight_grams', decimal: true, width: 'w-20' },
  { key: 'opening_stock', decimal: true, width: 'w-20' },
] as const
type ColumnKey = (typeof COLUMNS)[number]['key']

type BulkId =
  | 'selling_price:set' | 'selling_price:percent' | 'purchase_price:set' | 'purchase_price:percent' | 'wholesale_price:set'
  | 'compare_at_price:set' | 'reorder_level:set' | 'active:true' | 'active:false'
/**
 * SC10b: "Set stock (counted)" opens the Adjust-stock dialog on "Set to counted" (an Inventory adjustment, not a grid edit).
 * SC10c: "Add stock (each)" opens it on "Add stock"; a quantity typed in the bulk bar fills every selected line.
 * SC10d: "Add stock (split total)" shares one total equally over the selected variants. On new, unsaved rows both
 * "Add stock" choices fill the opening-stock cells instead.
 */
type StockChoice = 'stock:add' | 'stock:split' | 'stock:count'
type BulkChoice = BulkId | StockChoice

/** Names in `products.grid.bulk.<id>`; the toast names the field as `products.grid.bulkField.<id>`. */
const BULK_ACTIONS: { id: BulkId; action: Pick<BulkAction, 'kind'> & { field?: string; value?: boolean }; compare?: boolean }[] = [
  { id: 'selling_price:set', action: { kind: 'set', field: 'selling_price' } },
  { id: 'selling_price:percent', action: { kind: 'percent', field: 'selling_price' } },
  { id: 'purchase_price:set', action: { kind: 'set', field: 'purchase_price' } },
  { id: 'purchase_price:percent', action: { kind: 'percent', field: 'purchase_price' } },
  { id: 'wholesale_price:set', action: { kind: 'set', field: 'wholesale_price' } },
  { id: 'compare_at_price:set', action: { kind: 'set', field: 'compare_at_price' }, compare: true },
  { id: 'reorder_level:set', action: { kind: 'set', field: 'reorder_level' } },
  { id: 'active:true', action: { kind: 'active', value: true } },
  { id: 'active:false', action: { kind: 'active', value: false } },
]

function initialSkuBase(product: Product): string {
  const withOptions = product.variants.find((v) => Object.keys(v.option_values).length > 0 && v.sku.includes('-') && !/^SKU-\d+$/.test(v.sku))
  return withOptions ? (withOptions.sku.split('-')[0] ?? '') : defaultSkuBase(product.name)
}

function stockOf(product: Product, variantId: string | undefined, storeId: string): string | null {
  const stock = product.variants.find((v) => v.id === variantId)?.stock
  if (!stock) return null
  if (!storeId) return trimDecimal(stock.total)
  return trimDecimal(stock.by_store.find((s) => s.store_id === storeId)?.quantity ?? '0')
}

type Props = { product: Product; onDirtyChange?: (dirty: boolean) => void }

/** Tells the page about unsaved rows or typed quantities, without re-rendering the grid on every key. */
function ReportUnsaved({ dirty, quantities, onChange }: { dirty: boolean; quantities: Control<QuantityValues>; onChange: (dirty: boolean) => void }) {
  const add = useWatch({ control: quantities, name: 'add' })
  const unsaved = dirty || Object.values(add ?? {}).some((v) => v?.trim())
  useEffect(() => onChange(unsaved), [unsaved, onChange])
  return null
}

/** How many shoppers wait for a variant: leads to their list, unless a page design leaves that out. */
function Waiting({ count }: { count: number }) {
  const t = useT()
  const shows = usePartShows()
  const text = <><BellIcon className="size-3" aria-hidden /> {t('products.grid.waiting', { count })}</>
  return shows('back_in_stock') ? (
    <a href="#back-in-stock" className="mt-0.5 flex items-center gap-1 text-xs font-normal text-primary underline-offset-2 hover:underline">{text}</a>
  ) : (
    <span className="mt-0.5 flex items-center gap-1 text-xs font-normal">{text}</span>
  )
}

/**
 * The product's variants as a spreadsheet-like grid (P1a §2): options → Generate → one row per
 * combination with SKU, barcodes, prices, compare-at, reorder level, stock and active. Arrow
 * keys / Enter move between cells, a block copied from a spreadsheet pastes across cells, and
 * bulk edits apply to selected rows or every row of a value ("all Red"). Saved in one request
 * (PUT /products/{id}/variants); stock only changes through Inventory adjustments.
 * The quantity column saves on Enter: what is typed for saved rows becomes one Inventory adjustment,
 * what is typed for new rows is their opening stock and goes with the grid.
 */
export function VariantGrid({ product, onDirtyChange }: Props) {
  const can = useCan()
  const t = useT()
  const ids = useId()
  const save = useSaveVariantGridMutation(product.id)
  const attributes = useAttributesQuery()
  const canAdjust = can('inventory.adjust')
  const canCompare = can('online_catalog.manage')
  const stockable = product.type === 'standard' && product.track_stock
  const simpleStock = stockable && !product.track_batches && !product.track_serials
  const showStock = stockable && (product.variants.some((v) => v.stock) || canAdjust)

  const form = useForm<VariantGridValues>({ resolver: zodResolver(variantGridSchema), defaultValues: toGridValues(product) })
  const { errors, isDirty } = form.formState
  const options = useFieldArray({ control: form.control, name: 'options' })
  const variants = useFieldArray({ control: form.control, name: 'variants' })
  const watchedOptions = useWatch({ control: form.control, name: 'options' })
  const [skuBase, setSkuBase] = useState(() => initialSkuBase(product))
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [bulkChoice, setBulkId] = useState<BulkChoice>('selling_price:set')
  const [bulkValue, setBulkValue] = useState('')
  const [bulkError, setBulkError] = useState<string | null>(null)
  const [stockStore, setStockStore] = useState('')
  const [adjusting, setAdjusting] = useState<{ targets: StockTarget[]; mode?: 'add' | 'count'; quantity?: string; split?: boolean } | null>(null)
  const [generateError, setGenerateError] = useState<string | null>(null)
  /** ST2c: rows whose packs, quantity breaks and branch prices are open. */
  const [expanded, setExpanded] = useState<Set<number>>(new Set())
  /** What was typed in the "same quantity for all" cell above the quantity column. */
  const [sameQty, setSameQty] = useState('')
  /** Rows (field ids) whose quantity was typed by hand: the first row's quantity no longer flows into them. */
  const handTyped = useRef(new Set<string>())
  /** The click that focused an auto-filled quantity must not undo its selection on mouse-up. */
  const selectedOnFocus = useRef(false)
  const tableRef = useRef<HTMLDivElement>(null)

  // Structural values (ids, combinations) only change through generate/reset, which re-render via `variants.fields`.
  const rows: GridRow[] = form.getValues('variants') ?? []
  const liveRows = rows.flatMap((r, i) => (r.removed ? [] : [i]))
  const removedRows = rows.flatMap((r, i) => (r.removed ? [i] : []))
  const optionList = (watchedOptions ?? []).map((o) => ({ name: (o?.name ?? '').trim(), values: splitValues(o?.values ?? '') })).filter((o) => o.name && o.values.length)
  const count = combinationCount(watchedOptions ?? [])
  const hasNewRows = rows.some((r) => !r.id && !r.removed)
  const canTypeQuantity = simpleStock && canAdjust
  const columns = COLUMNS.filter((c) => (c.key === 'compare_at_price' ? canCompare || rows.some((r) => r.compare_at_price) : c.key === 'opening_stock' ? canTypeQuantity : true))
  const columnKeys = columns.map((c) => c.key)

  const branches = useBranchesQuery({ page: 1, per_page: 100, is_active: true })
  const branchList = useMemo(() => (branches.data?.items ?? []).map((b) => ({ id: b.id, name: b.name })), [branches.data])
  const stockStores = useMemo(() => {
    const present = new Set(product.variants.flatMap((v) => v.stock?.by_store.map((s) => s.store_id) ?? []))
    return (branches.data?.items ?? []).flatMap((b) => b.stores.filter((s) => present.has(s.id)).map((s) => ({ id: s.id, label: `${s.name} (${b.name})` })))
  }, [branches.data, product.variants])

  const addStock = useGridStockAdjustmentMutation(product.id)
  const quantities = useForm<QuantityValues>({ defaultValues: { add: {} } })
  const quantityErrors = quantities.formState.errors.add
  /** Set while the grid or the quantities are posted: a second Enter must not add the stock twice. */
  const posting = useRef(false)
  const stockTo = useWatch({ control: form.control, name: 'stock_store_id' })
  /** The store is a choice, not an edit: it becomes the form's default, so it never shows as "unsaved". */
  const setStockTo = (id: string) => form.resetField('stock_store_id', { defaultValue: id })
  const { resetField } = form
  const activeStores = (branches.data?.items ?? []).flatMap((b) => b.stores.filter((s) => s.is_active))
  const onlyStore = canTypeQuantity && activeStores.length === 1 ? activeStores[0]!.id : null
  useEffect(() => {
    if (onlyStore && !stockTo) resetField('stock_store_id', { defaultValue: onlyStore })
  }, [onlyStore, stockTo, resetField])
  const shownStock = liveRows.flatMap((i) => stockOf(product, rows[i]?.id, stockStore) ?? [])
  const totalStock = shownStock.length ? trimDecimal(sumDecimals(shownStock, 3)) : null

  const generate = () => {
    const current = form.getValues()
    try {
      const next = generateRows(current.options, current.variants, skuBase)
      variants.replace(next)
      setSelected(new Set())
      setGenerateError(null)
      const added = next.filter((r) => !r.id).length
      const live = String(next.filter((r) => !r.removed).length)
      toast.success(added ? t('products.grid.generatedNew', { count: live, added: String(added) }) : t('products.grid.generated', { count: live }))
    } catch (e) {
      if (e instanceof TooManyVariantsError) setGenerateError(e.message)
      else throw e
    }
  }

  const applySkuBase = () => {
    const current = form.getValues('variants')
    current.forEach((row, i) => {
      if (!row.id && !row.removed && optionList.length) form.setValue(`variants.${i}.sku`, skuFor(skuBase, row.option_values, optionList), { shouldDirty: true })
    })
  }

  /** Saved, live rows are selected and the user may adjust stock: the bulk bar offers stock buttons. */
  const selectedLive = [...selected].filter((i) => rows[i] && !rows[i].removed).sort((a, b) => a - b)
  const canAdjustSelected = stockable && canAdjust && selectedLive.some((i) => rows[i]?.id)
  /** Only new rows are selected: their stock is the opening stock, typed in the grid and saved with it. */
  const openingSelected = simpleStock && canAdjust && selectedLive.length > 0 && selectedLive.every((i) => !rows[i]?.id)
  const canAddSelected = canAdjustSelected || openingSelected
  const bulkId: BulkChoice = bulkChoice.startsWith('stock:') && !(bulkChoice === 'stock:count' ? canAdjustSelected : canAddSelected) ? 'selling_price:set' : bulkChoice
  const stockChoice = bulkId === 'stock:add' || bulkId === 'stock:split' || bulkId === 'stock:count' ? bulkId : null
  const splittingStock = stockChoice === 'stock:split'
  const countingStock = stockChoice === 'stock:count'
  const bulk = BULK_ACTIONS.find((b) => b.id === bulkId) ?? BULK_ACTIONS[0]!
  const allowDecimal = product.unit?.allow_decimal ?? false
  /** "Each variant gets 4", or who gets what when the total does not divide evenly. */
  const splitShares = splittingStock && STOCK_QUANTITY.test(bulkValue.trim()) && (allowDecimal || STOCK_WHOLE.test(bulkValue.trim())) ? shareStock(bulkValue.trim(), selectedLive.length, allowDecimal) : null
  const splitHigh = splitShares?.[0]
  const splitLow = splitShares?.at(-1)
  const splitPreview =
    !splitShares || !splitHigh || !splitLow
      ? null
      : splitHigh === splitLow
        ? t('products.grid.splitEven', { each: splitHigh })
        : t('products.grid.splitUneven', { more: String(splitShares.filter((s) => s === splitHigh).length), high: splitHigh, less: String(splitShares.filter((s) => s === splitLow).length), low: splitLow })
  const applyBulkEdit = () => {
    if (stockChoice) {
      // SC10c: the bar's quantity (optional) goes on every selected line; the dialog still asks for the store.
      const quantity = bulkValue.trim()
      const error =
        quantity === '' && !splittingStock && !openingSelected
          ? null
          : !STOCK_QUANTITY.test(quantity) || (!countingStock && /^0+(\.0+)?$/.test(quantity))
            ? t(countingStock ? 'products.adjust.countedInvalid' : 'products.adjust.quantityInvalid')
            : !allowDecimal && !STOCK_WHOLE.test(quantity)
              ? t('products.adjust.wholeOnly')
              : splittingStock && selectedLive.some((i) => !rows[i]?.id) && !openingSelected
                ? t('products.grid.splitMixed')
                : splittingStock && !shareStock(quantity, selectedLive.length, allowDecimal)
                  ? t('products.adjust.splitTooSmall', { count: selectedLive.length })
                  : null
      setBulkError(error)
      if (error) return
      if (openingSelected) {
        const shares = splittingStock ? shareStock(quantity, selectedLive.length, allowDecimal) : null
        selectedLive.forEach((i, n) => form.setValue(`variants.${i}.opening_stock`, shares?.[n] ?? quantity, { shouldDirty: true }))
        toast.success(t('products.grid.openingFilled', { count: selectedLive.length }))
        return
      }
      setAdjusting({ targets: stockTargets(selected), mode: countingStock ? 'count' : 'add', quantity: quantity || undefined, split: splittingStock })
      return
    }
    const targets = [...selected].filter((i) => !rows[i]?.removed)
    if (targets.length === 0) return
    const error = bulkValueError(bulk.action, bulkValue)
    setBulkError(error)
    if (error) return
    const action: BulkAction =
      bulk.action.kind === 'active'
        ? { kind: 'active', value: !!bulk.action.value }
        : bulk.action.kind === 'percent'
          ? { kind: 'percent', field: bulk.action.field as 'selling_price', percent: bulkValue }
          : { kind: 'set', field: bulk.action.field as 'selling_price', value: bulkValue }
    const current = form.getValues('variants')
    const next = applyBulk(current, targets, action)
    const field = action.kind === 'active' ? 'is_active' : action.field
    targets.forEach((i) => {
      const value = next[i]?.[field]
      if (value !== undefined && value !== current[i]?.[field]) form.setValue(`variants.${i}.${field}` as Path<VariantGridValues>, value, { shouldDirty: true })
    })
    toast.success(t('products.grid.bulkUpdated', { field: t(`products.grid.bulkField.${bulk.id}`), count: targets.length }))
  }

  const toggle = (i: number, on: boolean) => setSelected((s) => {
    const next = new Set(s)
    if (on) next.add(i)
    else next.delete(i)
    return next
  })
  const allSelected = liveRows.length > 0 && liveRows.every((i) => selected.has(i))
  /** Saved, non-removed rows of `indexes` as stock-dialog lines (table order). */
  const stockTargets = (indexes: Iterable<number>): StockTarget[] =>
    [...indexes]
      .filter((i) => rows[i]?.id && !rows[i]?.removed)
      .sort((a, b) => a - b)
      .map((i) => ({ variant_id: rows[i]!.id!, label: rowLabel(rows[i]!, optionList), stock: product.variants.find((v) => v.id === rows[i]!.id)?.stock }))
  const canAdjustStock = stockable && canAdjust && liveRows.some((i) => rows[i]?.id)

  // Spreadsheet keys: arrows and Enter move between cells of the same column / row.
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const target = e.target
    if (!(target instanceof HTMLInputElement) || !target.dataset.col) return
    const row = Number(target.dataset.row)
    const col = columnKeys.indexOf(target.dataset.col as ColumnKey)
    if (e.key === 'Enter' && !e.shiftKey && target.dataset.col === 'opening_stock' && hasQuantities()) {
      e.preventDefault()
      if (!e.repeat) saveTyped(target)
      return
    }
    let dr = 0
    let dc = 0
    if (e.key === 'ArrowDown' || (e.key === 'Enter' && !e.shiftKey)) dr = 1
    else if (e.key === 'ArrowUp' || (e.key === 'Enter' && e.shiftKey)) dr = -1
    else if (e.key === 'ArrowLeft' && target.selectionStart === 0 && target.selectionEnd === 0) dc = -1
    else if (e.key === 'ArrowRight' && target.selectionStart === target.value.length && target.selectionEnd === target.value.length) dc = 1
    else return
    if (e.key === 'Enter') e.preventDefault()
    const find = (r: number, c: number) => tableRef.current?.querySelector<HTMLInputElement>(`input[data-row="${r}"][data-col="${columnKeys[c]}"]`)
    let next: HTMLInputElement | null | undefined = null
    if (dr) for (let r = row + dr; r >= 0 && r < rows.length && !next; r += dr) next = find(r, col)
    if (dc) for (let c = col + dc; c >= 0 && c < columnKeys.length && !next; c += dc) next = find(row, c)
    if (next) {
      e.preventDefault()
      next.focus()
      next.select()
    }
  }

  // Pasting a block copied from a spreadsheet fills cells to the right and below.
  const onPaste = (e: ClipboardEvent<HTMLDivElement>) => {
    const target = e.target
    if (!(target instanceof HTMLInputElement) || !target.dataset.col) return
    const text = e.clipboardData.getData('text/plain')
    if (!/[\t\n]/.test(text.replace(/\r?\n$/, ''))) return
    e.preventDefault()
    const startRow = Number(target.dataset.row)
    const startCol = columnKeys.indexOf(target.dataset.col as ColumnKey)
    const order = rows.flatMap((r, i) => (r.removed || i < startRow ? [] : [i]))
    let filled = 0
    parseClipboard(text).forEach((cells, dr) => {
      const r = order[dr]
      if (r === undefined) return
      cells.forEach((value, dc) => {
        const key = columnKeys[startCol + dc]
        if (!key) return
        const id = rows[r]?.id
        if (key === 'opening_stock' && id) quantities.setValue(`add.${id}`, value)
        else form.setValue(`variants.${r}.${key}`, value, { shouldDirty: true })
        filled++
      })
    })
    toast.success(t('products.grid.pasted', { count: filled }))
  }

  /** Saved, live rows with something typed in the quantity column. */
  const quantityLines = () =>
    form.getValues('variants').flatMap((r) => {
      const quantity = r.id && !r.removed ? (quantities.getValues(`add.${r.id}`) ?? '').trim() : ''
      return r.id && quantity ? [{ variant_id: r.id, quantity }] : []
    })
  const hasOpening = () => form.getValues('variants').some((r) => !r.id && !r.removed && r.opening_stock.trim() !== '')
  const hasQuantities = () => quantityLines().length > 0 || hasOpening()
  const checkQuantity = (value: string | undefined) => {
    const q = (value ?? '').trim()
    if (q === '') return true
    if (!STOCK_QUANTITY.test(q) || /^0+(\.0+)?$/.test(q)) return t('products.adjust.quantityInvalid')
    return allowDecimal || STOCK_WHOLE.test(q) || t('products.adjust.wholeOnly')
  }

  /** One Inventory adjustment for the quantities typed on saved rows. `from` = the cell Enter was pressed in; the next one gets the focus. */
  const saveQuantities = (from?: HTMLInputElement) =>
    void quantities.handleSubmit(() => {
      const lines = quantityLines()
      if (posting.current || lines.length === 0) return
      const storeId = form.getValues('stock_store_id')
      if (!storeId) {
        form.setError('stock_store_id', { message: t('products.adjust.chooseStore') })
        return
      }
      posting.current = true
      addStock.mutate(
        { store_id: storeId, reason: 'correction', lines },
        {
          onSuccess: (adjustment) => {
            toast.success(t('products.adjust.done', { number: adjustment.number }))
            lines.forEach((l) => quantities.setValue(`add.${l.variant_id}`, ''))
            setSameQty('')
            handTyped.current.clear()
            if (from && document.activeElement === from) {
              const cells = [...(tableRef.current?.querySelectorAll<HTMLInputElement>('input[data-col="opening_stock"]') ?? [])]
              cells[cells.indexOf(from) + 1]?.focus()
            }
          },
          onError: (error) => {
            let shown = false
            const onLine = (id: string, message: string) => {
              quantities.setError(`add.${id}`, { type: 'server', message })
              shown = true
            }
            if (error instanceof ApiError && error.code === 'VALIDATION_FAILED') {
              for (const [key, messages] of Object.entries(error.fieldErrors)) {
                const line = lines[Number(/^lines\.(\d+)\./.exec(key)?.[1])]
                if (line) onLine(line.variant_id, messages[0] ?? '')
                else if (key === 'store_id') {
                  form.setError('stock_store_id', { type: 'server', message: messages[0] })
                  shown = true
                }
              }
            } else if (error instanceof ApiError && lines.some((l) => l.variant_id === error.details.variant_id)) {
              onLine(String(error.details.variant_id), errorMessage(error))
            }
            toast.error(shown ? t('products.grid.fixCells') : errorMessage(error))
          },
          onSettled: () => {
            posting.current = false
          },
        },
      )
    })()

  const onSubmit = (e?: FormEvent) =>
    void form.handleSubmit((values) => {
      if (posting.current) return
      posting.current = true
      const { input, rowOf: map } = toGridInput(values)
      save.mutate(input, {
        onSettled: (_saved, error) => {
          posting.current = false
          // Quantities typed on saved rows go with "Save variants" too.
          if (!error) saveQuantities()
        },
        onSuccess: (saved) => {
          toast.success(t('products.grid.saved'))
          setSelected(new Set())
          setSameQty('')
          form.reset({ ...toGridValues(saved), stock_store_id: values.stock_store_id })
        },
        onError: (error) => {
          if (error instanceof ApiError && error.code === 'VALIDATION_FAILED' && Object.keys(error.fieldErrors).length) {
            for (const [key, messages] of Object.entries(error.fieldErrors)) {
              const mapped = gridErrorKey(key, map)
              const row = values.variants[Number(/^variants\.(\d+)\./.exec(mapped)?.[1])]
              let path = barcodeErrorKey(mapped, row ? splitBarcodes(row.barcodes).length : 0)
              if (path === 'variants') path = 'variants.root'
              form.setError(path as Path<VariantGridValues>, { type: 'server', message: messages[0] })
            }
            toast.error(t('products.grid.fixCells'))
          } else {
            toast.error(errorMessage(error))
          }
        },
      })
    })(e)

  /** New rows exist only once the grid is saved, so their quantities save the grid (which then saves the rest). */
  const saveTyped = (from?: HTMLInputElement) => (hasOpening() ? onSubmit() : saveQuantities(from))
  /** Puts one quantity in the quantity cell of every live row: saved rows add it, new rows take it as opening stock. */
  const fillQuantity = (value: string) => {
    setSameQty(value)
    handTyped.current.clear()
    form.getValues('variants').forEach((r, i) => {
      if (r.removed) return
      if (r.id) quantities.setValue(`add.${r.id}`, value)
      else form.setValue(`variants.${i}.opening_stock`, value, { shouldDirty: true })
    })
  }

  /**
   * A quantity typed in the first row flows into every other row not typed by hand, so one entry
   * fills all variants; any row can still be changed on its own afterwards.
   */
  const typedQuantity = (i: number, value: string) => {
    const all = form.getValues('variants')
    const first = all.findIndex((r) => !r.removed)
    const key = variants.fields[i]?.id
    if (i !== first) {
      if (key) handTyped.current.add(key)
      return
    }
    all.forEach((r, j) => {
      const other = variants.fields[j]?.id
      if (r.removed || j === i || !other || handTyped.current.has(other)) return
      if (r.id) quantities.setValue(`add.${r.id}`, value)
      else form.setValue(`variants.${j}.opening_stock`, value, { shouldDirty: true })
    })
  }

  const rowError = (i: number, key: string): string | undefined => {
    const row = errors.variants?.[i] as Record<string, { message?: string } | undefined> | undefined
    return row?.[key]?.message
  }
  const rootError = errors.variants?.root?.message ?? errors.variants?.message

  return (
    <Card role="region" aria-labelledby={`${ids}-title`}>
      {onDirtyChange && <ReportUnsaved dirty={isDirty} quantities={quantities.control} onChange={onDirtyChange} />}
      <CardHeader>
        <PageItem id="heading">{(words) => <CardTitle id={`${ids}-title`}>{words(t('products.grid.title'))}</CardTitle>}</PageItem>
        <PageItem id="intro">{(words) => <CardDescription>{words(t('products.grid.description'))}</CardDescription>}</PageItem>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} noValidate aria-label={t('products.grid.form')} className="flex flex-col gap-5">
          <PageItem id="options">
            {(words) => (
              <section aria-labelledby={`${ids}-options`} className="flex flex-col gap-3 rounded-md border p-3">
                <h3 id={`${ids}-options`} className="text-sm font-semibold">{words(t('products.grid.options'))}</h3>
                {options.fields.length === 0 && <p className="text-sm text-muted-foreground">{t('products.grid.noOptions')}</p>}
                {options.fields.map((option, i) => {
                  const nameError = errors.options?.[i]?.name?.message
                  const valuesError = errors.options?.[i]?.values?.message
                  return (
                    <div key={option.id} className="grid gap-2 sm:grid-cols-[12rem_minmax(0,1fr)_auto] sm:items-start">
                      <div className="flex flex-col gap-1">
                        <Label htmlFor={`${ids}-o${i}-name`}>{t('products.grid.option', { n: i + 1 })}</Label>
                        <Input id={`${ids}-o${i}-name`} placeholder={t('products.grid.optionPlaceholder')} list={`${ids}-attributes`} aria-invalid={nameError ? true : undefined} {...form.register(`options.${i}.name`)} />
                        {nameError && <p className="text-sm text-destructive">{nameError}</p>}
                      </div>
                      <div className="flex flex-col gap-1">
                        <Label htmlFor={`${ids}-o${i}-values`}>{t('products.grid.optionValues', { n: i + 1 })}</Label>
                        <Input id={`${ids}-o${i}-values`} placeholder={t('products.grid.optionValuesPlaceholder')} aria-invalid={valuesError ? true : undefined} {...form.register(`options.${i}.values`)} />
                        {valuesError && <p className="text-sm text-destructive">{valuesError}</p>}
                        <AttributeValuePicks
                          attributes={attributes.data}
                          name={watchedOptions?.[i]?.name}
                          values={watchedOptions?.[i]?.values}
                          onPick={(values) => form.setValue(`options.${i}.values`, values, { shouldDirty: true })}
                        />
                      </div>
                      <Button type="button" variant="ghost" size="icon" className="sm:mt-6" aria-label={t('products.grid.removeOption', { n: i + 1 })} onClick={() => options.remove(i)}>
                        <Trash2Icon />
                      </Button>
                    </div>
                  )
                })}
                <AttributeNameList id={`${ids}-attributes`} attributes={attributes.data} />
                <div className="flex flex-wrap items-end gap-3">
                  <PageItem id="add_option">
                    {(words) => (
                      <Button type="button" variant="outline" size="sm" disabled={options.fields.length >= MAX_OPTIONS} onClick={() => options.append({ name: '', values: '' })}>
                        <PlusIcon data-icon="inline-start" /> {words(t('products.grid.addOption'))}
                      </Button>
                    )}
                  </PageItem>
                  <div className="flex items-end gap-2">
                    <div className="flex flex-col gap-1">
                      <Label htmlFor={`${ids}-sku-base`} className="text-xs">{t('products.grid.skuStart')}</Label>
                      <Input id={`${ids}-sku-base`} className="h-7 w-32 font-mono text-xs" value={skuBase} maxLength={20} onChange={(e) => setSkuBase(e.target.value.replace(/[^A-Za-z0-9\-_]/g, '').toUpperCase())} />
                    </div>
                    {hasNewRows && optionList.length > 0 && (
                      <Button type="button" variant="ghost" size="sm" onClick={applySkuBase}>{t('products.grid.useSkuStart')}</Button>
                    )}
                  </div>
                  <Button type="button" size="sm" onClick={generate} disabled={count > MAX_VARIANTS}>
                    <WandSparklesIcon data-icon="inline-start" /> {t('products.grid.generate', { count: String(count) })}
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  {t('products.grid.skuHint', { base: skuBase || 'SKU', max: MAX_VARIANTS })}
                </p>
                {(generateError || count > MAX_VARIANTS) && <p role="alert" className="text-sm text-destructive">{generateError ?? t('products.grid.overLimit', { count: String(count), max: MAX_VARIANTS })}</p>}
              </section>
            )}
          </PageItem>

          <div className="flex flex-wrap items-center gap-2" role="toolbar" aria-label={t('products.grid.selectToolbar')}>
            {optionList.length > 0 && (
              <Select
                value=""
                onValueChange={(v) => {
                  if (v === '__all') return setSelected(new Set(liveRows))
                  const [name, value] = JSON.parse(v) as [string, string]
                  setSelected(new Set(rowsWithValue(rows, name, value).filter((i) => !rows[i]?.removed)))
                }}
              >
                <SelectTrigger size="sm" aria-label={t('products.grid.selectByValue')} className="w-48"><SelectValue placeholder={t('products.grid.selectPlaceholder')} /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__all">{t('products.grid.allVariants')}</SelectItem>
                  {optionList.map((o) => (
                    <SelectGroup key={o.name}>
                      <SelectLabel>{o.name}</SelectLabel>
                      {o.values.map((v) => <SelectItem key={v} value={JSON.stringify([o.name, v])}>{t('products.grid.allValue', { value: v })}</SelectItem>)}
                    </SelectGroup>
                  ))}
                </SelectContent>
              </Select>
            )}
            {showStock && stockStores.length > 1 && (
              <Select value={stockStore || '__total'} onValueChange={(v) => setStockStore(v === '__total' ? '' : v)}>
                <SelectTrigger size="sm" aria-label={t('products.grid.stockShownFor')} className="w-56"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__total">{t('products.grid.stockAllStores')}</SelectItem>
                  {stockStores.map((s) => <SelectItem key={s.id} value={s.id}>{t('products.grid.stockStore', { store: s.label })}</SelectItem>)}
                </SelectContent>
              </Select>
            )}
            {/* ST3: stock for every saved variant at once; a selection uses the bulk bar's button. */}
            {selected.size === 0 && canAdjustStock && (
              <PageItem id="adjust_stock">
                {(words) => (
                  <Button type="button" size="sm" variant="outline" className="ml-auto" onClick={() => setAdjusting({ targets: stockTargets(liveRows) })}>
                    <PackagePlusIcon data-icon="inline-start" /> {words(t('products.grid.adjustStock'))}
                  </Button>
                )}
              </PageItem>
            )}
          </div>

          {selected.size > 0 && (
            <div role="region" aria-label={t('products.grid.bulkEdit')} className="flex flex-wrap items-start gap-2 rounded-md border border-primary/40 bg-primary/5 p-2">
              <span className="self-center text-sm font-medium">{t('products.grid.selected', { count: selected.size })}</span>
              <Select value={bulkId} onValueChange={(v) => { setBulkId(v as BulkChoice); setBulkError(null) }}>
                <SelectTrigger size="sm" aria-label={t('products.grid.bulkAction')} className="w-56"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {BULK_ACTIONS.filter((b) => !b.compare || canCompare).map((b) => <SelectItem key={b.id} value={b.id}>{t(`products.grid.bulk.${b.id}`)}</SelectItem>)}
                  {canAddSelected && <SelectItem value="stock:add">{t('products.grid.bulk.stock:add')}</SelectItem>}
                  {canAddSelected && <SelectItem value="stock:split">{t('products.grid.bulk.stock:split')}</SelectItem>}
                  {canAdjustSelected && simpleStock && <SelectItem value="stock:count">{t('products.grid.bulk.stock:count')}</SelectItem>}
                </SelectContent>
              </Select>
              {(stockChoice || bulk.action.kind !== 'active') && (
                <div className="flex flex-col gap-1">
                  <Input
                    aria-label={splittingStock ? t('products.grid.stockTotal') : stockChoice ? t('products.grid.stockEach') : t('products.grid.bulkValue')}
                    className="h-7 w-28"
                    inputMode={stockChoice && !allowDecimal ? 'numeric' : 'decimal'}
                    placeholder={splittingStock ? t('products.grid.stockTotalPlaceholder') : stockChoice ? t('products.grid.stockEachPlaceholder') : bulk.action.kind === 'percent' ? t('products.grid.percentPlaceholder') : bulk.action.field === 'compare_at_price' || bulk.action.field === 'wholesale_price' ? t('products.grid.emptyClears') : '0.00'}
                    value={bulkValue}
                    aria-invalid={bulkError ? true : undefined}
                    onChange={(e) => setBulkValue(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault()
                        applyBulkEdit()
                      }
                    }}
                  />
                  {bulkError && <p className="text-xs text-destructive">{bulkError}</p>}
                  {!bulkError && splitPreview && <p className="text-xs text-muted-foreground" aria-live="polite" data-testid="split-preview">{splitPreview}</p>}
                </div>
              )}
              <Button type="button" size="sm" onClick={applyBulkEdit}>{countingStock && bulkValue.trim() === '' ? t('products.grid.countStock') : t('products.grid.applyTo', { count: selected.size })}</Button>
              {canAdjustSelected && !stockChoice && (
                <PageItem id="adjust_stock">
                  {(words) => (
                    <Button type="button" size="sm" variant="outline" onClick={() => setAdjusting({ targets: stockTargets(selected) })}>
                      <PackagePlusIcon data-icon="inline-start" /> {words(t('products.grid.adjustStock'))}
                    </Button>
                  )}
                </PageItem>
              )}
              <Button type="button" size="sm" variant="ghost" onClick={() => setSelected(new Set())}>{t('products.grid.clearSelection')}</Button>
            </div>
          )}

          <div ref={tableRef} className="relative overflow-x-auto rounded-md border" onKeyDown={onKeyDown} onPaste={onPaste}>
            <table className="w-full text-sm" aria-label={t('products.grid.table')}>
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr>
                  <th scope="col" className="sticky left-0 z-10 w-9 min-w-9 bg-muted px-2 py-2">
                    <Checkbox aria-label={t('products.grid.selectAll')} checked={allSelected} onCheckedChange={(on) => setSelected(on === true ? new Set(liveRows) : new Set())} />
                  </th>
                  <th scope="col" className="sticky left-9 z-10 min-w-32 bg-muted px-2 py-2 font-medium">{t('products.grid.variant')}</th>
                  {columns.map((c) => <th key={c.key} scope="col" className="px-1 py-2 font-medium whitespace-nowrap">{t(`products.grid.short.${c.key}`)}</th>)}
                  {showStock && <th scope="col" className="px-2 py-2 text-right font-medium whitespace-nowrap">{t('products.grid.inStock')}</th>}
                  <th scope="col" className="px-2 py-2 font-medium">{t('products.grid.active')}</th>
                  <th scope="col" className="px-2 py-2 font-medium whitespace-nowrap">{t('products.grid.packsPrices')}</th>
                </tr>
                {canTypeQuantity && liveRows.length > 1 && (
                  <tr className="border-t">
                    <td className="sticky left-0 z-10 w-9 min-w-9 bg-muted px-2 py-1.5" />
                    <td className="sticky left-9 z-10 bg-muted px-2 py-1.5 text-left whitespace-nowrap">{t('products.grid.sameQty')}</td>
                    {columns.map((c) => (
                      <td key={c.key} className="px-1 py-1.5">
                        {c.key === 'opening_stock' && (
                          <Input
                            aria-label={t('products.grid.sameQtyLabel')}
                            className={cn('h-8 bg-background px-2 text-right tabular-nums', c.width)}
                            inputMode="decimal"
                            placeholder={t('products.grid.sameQtyPlaceholder')}
                            value={sameQty}
                            readOnly={addStock.isPending}
                            onChange={(e) => fillQuantity(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key !== 'Enter') return
                              // Enter saves the quantities, like Enter in the column below, and never submits the grid form by itself.
                              e.preventDefault()
                              if (!e.repeat && hasQuantities()) saveTyped()
                            }}
                          />
                        )}
                      </td>
                    ))}
                    {showStock && <td />}
                    <td colSpan={2} />
                  </tr>
                )}
              </thead>
              <tbody>
                {variants.fields.map((field, i) => {
                  const row = rows[i]
                  if (!row || row.removed) return null
                  const label = rowLabel(row, optionList)
                  const saved = row.id ? product.variants.find((v) => v.id === row.id) : undefined
                  const stock = row.id ? stockOf(product, row.id, stockStore) : null
                  const low = stock !== null && saved && compareDecimal(saved.reorder_level, '0') > 0 && !stock.startsWith('-') && compareDecimal(stock, trimDecimal(saved.reorder_level)) <= 0
                  const comboError = rowError(i, 'option_values')
                  const extrasError = ['packs', 'price_tiers', 'branch_prices'].some((k) => (errors.variants?.[i] as Record<string, unknown> | undefined)?.[k] !== undefined)
                  const open = expanded.has(i) || extrasError
                  const extras = [
                    row.packs.length && t('products.grid.extras.packs', { count: row.packs.length }),
                    row.price_tiers.length && t('products.grid.extras.tiers', { count: row.price_tiers.length }),
                    row.branch_prices.length && t('products.grid.extras.branchPrices', { count: row.branch_prices.length }),
                  ].filter(Boolean).join(' · ')
                  return (
                    <Fragment key={field.id}>
                    <tr className={cn('border-t align-top', selected.has(i) && 'bg-primary/5')}>
                      <td className="sticky left-0 z-[1] w-9 min-w-9 bg-card px-2 py-2">
                        <Checkbox aria-label={t('products.grid.selectRow', { label })} checked={selected.has(i)} onCheckedChange={(on) => toggle(i, on === true)} />
                      </td>
                      <th scope="row" className="sticky left-9 z-[1] bg-card px-2 py-2 text-left font-medium">
                        <span className="block whitespace-nowrap">{label}</span>
                        {!row.id && <Badge variant="info" className="mt-0.5">{t('products.grid.new')}</Badge>}
                        {(saved?.back_in_stock_open ?? 0) > 0 && <Waiting count={saved!.back_in_stock_open ?? 0} />}
                        {comboError && <p className="text-xs font-normal text-destructive">{comboError}</p>}
                      </th>
                      {columns.map((c) => {
                        const addTo = c.key === 'opening_stock' ? row.id : undefined
                        const error = addTo ? quantityErrors?.[addTo]?.message : rowError(i, c.key)
                        const bound = addTo ? quantities.register(`add.${addTo}`, { validate: checkQuantity }) : form.register(`variants.${i}.${c.key}`)
                        const isQty = c.key === 'opening_stock'
                        return (
                          <td key={c.key} className="px-1 py-1.5">
                            <Input
                              data-row={i}
                              data-col={c.key}
                              aria-label={addTo ? t('products.grid.addQtyOf', { label }) : t('products.grid.cell', { column: t(`products.grid.col.${c.key}`), label })}
                              aria-invalid={error ? true : undefined}
                              className={cn('h-8 px-2', c.width, 'mono' in c && c.mono && 'font-mono text-xs', 'decimal' in c && c.decimal && 'text-right tabular-nums')}
                              inputMode={'decimal' in c && c.decimal ? 'decimal' : undefined}
                              placeholder={c.key === 'sku' ? t('products.grid.auto') : c.key === 'wholesale_price' || c.key === 'compare_at_price' ? '—' : c.key === 'opening_stock' ? '0' : undefined}
                              disabled={c.key === 'compare_at_price' && !canCompare}
                              readOnly={addTo ? addStock.isPending : undefined}
                              {...bound}
                              onChange={
                                isQty
                                  ? (e) => {
                                      void bound.onChange(e)
                                      typedQuantity(i, e.target.value)
                                    }
                                  : bound.onChange
                              }
                              // A quantity filled in from the first row is selected on focus, so typing replaces it.
                              onFocus={isQty ? (e) => {
                                if (i === liveRows[0] || handTyped.current.has(field.id) || e.currentTarget.value === '') return
                                e.currentTarget.select()
                                selectedOnFocus.current = true
                              } : undefined}
                              onMouseUp={isQty ? (e) => {
                                if (!selectedOnFocus.current) return
                                selectedOnFocus.current = false
                                e.preventDefault()
                              } : undefined}
                            />
                            {error && <p className={cn('mt-0.5 text-xs text-destructive', c.width)}>{error}</p>}
                          </td>
                        )
                      })}
                      {showStock && (
                        <td className="px-2 py-1.5 text-right whitespace-nowrap">
                          {row.id ? (
                            <span className="inline-flex items-center gap-1">
                              <span className={cn('tabular-nums', low && 'font-semibold text-warning-soft-foreground')}>{stock ?? '—'}</span>
                              {low && <span className="sr-only">{t('products.grid.low')}</span>}
                              {canAdjust && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="xs"
                                  aria-label={t('products.grid.adjustStockOf', { label })}
                                  onClick={() => setAdjusting({ targets: [{ variant_id: row.id!, label, stock: saved?.stock }] })}
                                >
                                  {t('products.grid.adjust')}
                                </Button>
                              )}
                            </span>
                          ) : (
                            <span className="text-xs text-muted-foreground">{t('products.grid.afterSaving')}</span>
                          )}
                        </td>
                      )}
                      <td className="px-2 py-2">
                        <Controller control={form.control} name={`variants.${i}.is_active`} render={({ field: f }) => (
                          <Switch aria-label={t('products.grid.activeOf', { label })} checked={f.value} onCheckedChange={f.onChange} />
                        )} />
                      </td>
                      <td className="px-2 py-1.5">
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          aria-expanded={open}
                          aria-label={t('products.grid.packsPricesOf', { label })}
                          onClick={() => setExpanded((s) => {
                            const next = new Set(s)
                            if (next.has(i)) next.delete(i)
                            else next.add(i)
                            return next
                          })}
                        >
                          {open ? <ChevronDownIcon data-icon="inline-start" /> : <ChevronRightIcon data-icon="inline-start" />}
                          <span className={cn('whitespace-nowrap', !extras && 'text-muted-foreground')}>{extras || t('products.grid.extras.add')}</span>
                        </Button>
                      </td>
                    </tr>
                    {open && (
                      <tr className={cn(selected.has(i) && 'bg-primary/5')}>
                        <td colSpan={columns.length + (showStock ? 5 : 4)} className="border-t border-dashed bg-muted/20">
                          <VariantExtras index={i} label={label} control={form.control} register={form.register} errors={errors} branches={branchList} />
                        </td>
                      </tr>
                    )}
                    </Fragment>
                  )
                })}
              </tbody>
              {showStock && liveRows.length > 1 && (
                <tfoot className="border-t-2 bg-muted/50 font-semibold">
                  <tr>
                    <td className="sticky left-0 z-[1] w-9 min-w-9 bg-muted px-2 py-2" />
                    <th scope="row" className="sticky left-9 z-[1] bg-muted px-2 py-2 text-left">{t('products.grid.total')}</th>
                    {columns.map((c) => (
                      <td key={c.key} className="px-3 py-2 text-right tabular-nums" data-testid={c.key === 'opening_stock' ? 'typed-total' : undefined}>
                        {c.key === 'opening_stock' && <TypedTotal grid={form.control} quantities={quantities.control} />}
                      </td>
                    ))}
                    <td className="px-2 py-2 text-right tabular-nums" data-testid="stock-total">{totalStock ?? '—'}</td>
                    <td colSpan={2} />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>

          {removedRows.length > 0 && (
            <div className="rounded-md border border-dashed p-3 text-sm">
              <p className="font-medium">{t('products.grid.removedTitle', { count: removedRows.length })}</p>
              <p className="text-muted-foreground">{t('products.grid.removedDescription')}</p>
              <ul className="mt-1 flex flex-wrap gap-1.5" aria-label={t('products.grid.removedList')}>
                {removedRows.map((i) => <li key={i}><Badge variant="outline">{rowLabel(rows[i]!)} · {rows[i]!.sku}</Badge></li>)}
              </ul>
            </div>
          )}

          {stockable && !simpleStock && canAdjust && <p className="text-sm text-muted-foreground">{t('products.grid.trackedStock')}</p>}

          {canTypeQuantity && (
            <div className="flex flex-wrap items-start gap-x-6 gap-y-3">
              <PageItem id="stock_store_id">
                {(words, help) => (
                  <div className="flex w-full max-w-md flex-col gap-1.5">
                    <Label>{words(t('products.grid.openingStockTo'))}</Label>
                    <Controller control={form.control} name="stock_store_id" render={({ field }) => (
                      <StoreSelect value={field.value || null} onChange={setStockTo} aria-label={words(t('products.grid.openingStockTo'))} invalid={!!errors.stock_store_id} />
                    )} />
                    {errors.stock_store_id?.message ? <p className="text-sm text-destructive">{errors.stock_store_id.message}</p> : <p className="text-xs text-muted-foreground">{help(t('products.grid.openingStockHint'))}</p>}
                  </div>
                )}
              </PageItem>
              <div className="flex flex-col items-start gap-2 sm:pt-5">
                <PageItem id="save_quantities">
                  {(words) => (
                    <Button type="button" variant="outline" disabled={addStock.isPending || save.isPending} onClick={() => (hasQuantities() ? saveTyped() : toast.error(t('products.adjust.noLines')))}>
                      {addStock.isPending ? <Loader2Icon data-icon="inline-start" className="animate-spin" /> : <PackagePlusIcon data-icon="inline-start" />}
                      {words(t('products.grid.saveQty'))}
                    </Button>
                  )}
                </PageItem>
                <QuantitySummary grid={form.control} quantities={quantities.control} inStock={stockStore && stockStore !== stockTo ? null : totalStock} />
              </div>
            </div>
          )}

          {rootError && <p role="alert" className="text-sm text-destructive">{rootError}</p>}

          <PageItems className={cn('flex flex-wrap items-center justify-end gap-3 border-t pt-4', isDirty && 'sticky bottom-0 z-20 -mx-4 bg-card/95 px-4 pb-3 backdrop-blur')}>
            {isDirty && <span className="text-sm text-muted-foreground">{t('products.grid.unsaved')}</span>}
            {isDirty && (
              <PageItem id="undo">
                {(words) => (
                  <Button type="button" variant="ghost" onClick={() => { form.reset({ ...toGridValues(product), stock_store_id: stockTo }); setSelected(new Set()) }}>
                    <Undo2Icon data-icon="inline-start" /> {words(t('products.grid.undo'))}
                  </Button>
                )}
              </PageItem>
            )}
            <PageItem id="save">
              {(words) => (
                <Button type="submit" disabled={save.isPending || !isDirty}>
                  {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
                  {words(t('products.grid.save'))}
                </Button>
              )}
            </PageItem>
          </PageItems>
        </form>
        {adjusting && <StockAdjustDialog productId={product.id} targets={adjusting.targets} initialMode={adjusting.mode} initialQuantity={adjusting.quantity} initialSplit={adjusting.split} trackBatches={product.track_batches} trackSerials={product.track_serials} allowDecimal={allowDecimal} onClose={() => setAdjusting(null)} />}
      </CardContent>
    </Card>
  )
}
