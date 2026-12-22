import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useLocation, useSearchParams } from 'react-router'
import { BarcodeIcon, ChevronLeftIcon, ChevronRightIcon, FileInputIcon, FolderTreeIcon, PrinterIcon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { UnsavedGuard } from '@/components/common/unsaved-guard'
import { PageHeader } from '@/components/common/page-header'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { VariantPicker } from '@/components/common/variant-picker'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { useFetchLabelsMutation, useGenerateBarcodesMutation, useLabelSourceQuery, type LabelSource } from '@/features/labels/api'
import { BARCODE_FORMAT_LABELS, detectBarcodeFormat } from '@/features/labels/barcode/barcode'
import { AddFromCategoryDialog, AddFromDocumentDialog } from '@/features/labels/components/add-dialogs'
import { MAX_PER_ITEM, mergeItems, type LabelItem } from '@/features/labels/items'
import { LabelPage, type PrintLabel } from '@/features/labels/components/label-sheets'
import {
  DEFAULT_FIELDS,
  DEFAULT_TEMPLATE_ID,
  expandLabels,
  LABEL_TEMPLATES,
  MAX_LABELS,
  pageRule,
  paginate,
  TEMPLATE_GROUPS,
  templateById,
  totalLabels,
  type LabelFields,
  type LabelTemplateId,
} from '@/features/labels/templates'
import { errorMessage } from '@/i18n/api-errors'
import { enumLabel } from '@/i18n/labels'
import { useT } from '@/i18n/use-i18n'

/** What a label can show, named in `labels.field.<field>`. */
const FIELDS: (keyof LabelFields)[] = ['shop', 'product', 'variant', 'price', 'sku', 'digits', 'batch']

const SETTINGS_KEY = 'pos.labels.settings'

type Settings = { template: LabelTemplateId; fields: LabelFields }

function loadSettings(): Settings {
  try {
    const raw = window.localStorage.getItem(SETTINGS_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Settings>
      return { template: templateById(parsed.template).id, fields: { ...DEFAULT_FIELDS, ...(parsed.fields ?? {}) } }
    }
  } catch {
    // Storage blocked or corrupt: fall back to the defaults.
  }
  return { template: DEFAULT_TEMPLATE_ID, fields: DEFAULT_FIELDS }
}

function saveSettings(settings: Settings) {
  try {
    window.localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings))
  } catch {
    // Not remembered; the page still works.
  }
}

/** UX-PC-04: the products list sends its ticked variants in the page state (too many for the address). */
export type LabelsLocationState = { labelVariantIds?: string[] }

/** The label source in the URL: `?variant_ids=a,b`, `?goods_receipt_id=`, `?purchase_order_id=` or `?category_id=`. */
function sourceFromParams(params: URLSearchParams): LabelSource | null {
  // SC7: `&store_id=` adds that store's home location codes (shelf labels).
  const store = params.get('store_id') ? { store_id: params.get('store_id')! } : {}
  const ids = (params.get('variant_ids') ?? '').split(',').map((s) => s.trim()).filter(Boolean)
  if (ids.length) return { variant_ids: ids, ...store }
  for (const key of ['goods_receipt_id', 'purchase_order_id', 'category_id'] as const) {
    const value = params.get(key)
    if (value) return { [key]: value, ...store } as LabelSource
  }
  return null
}

const itemName = (i: Pick<LabelItem, 'product_name' | 'variant_name'>) => (i.variant_name ? `${i.product_name} — ${i.variant_name}` : i.product_name)

/** Renders every page into the print-only portal, opens the print dialog, then unmounts. */
function LabelPrinter({ pages, children, onDone }: { pages: number; children: ReactNode; onDone: () => void }) {
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      window.print()
      onDone()
    })
    return () => cancelAnimationFrame(frame)
  }, [onDone])

  return createPortal(<div className="print-root" data-pages={pages}>{children}</div>, document.body)
}

export function LabelsPage() {
  const me = useAuth()
  const can = useCan()
  const t = useT()
  const [params] = useSearchParams()
  const location = useLocation()
  const stateIds = (location.state as LabelsLocationState | null)?.labelVariantIds
  const fromState = !params.size && !!stateIds?.length
  /** Which arrival the source belongs to: its labels are added once. */
  const paramsKey = fromState ? `state:${location.key}` : params.toString()
  const source = useMemo(
    () => (fromState ? { variant_ids: stateIds! } : sourceFromParams(new URLSearchParams(paramsKey))),
    [fromState, stateIds, paramsKey],
  )
  const initial = useLabelSourceQuery(source)
  const fetchLabels = useFetchLabelsMutation()
  const generate = useGenerateBarcodesMutation()

  const [items, setItems] = useState<LabelItem[]>([])
  const [shopName, setShopName] = useState<string | null>(null)
  // The URL source whose labels were added (once, even if the query refetches).
  const [adopted, setAdopted] = useState<string | null>(null)
  const [settings, setSettings] = useState<Settings>(loadSettings)
  const [pageIndex, setPageIndex] = useState(0)
  const [adding, setAdding] = useState<'document' | 'category' | null>(null)
  const [confirmGenerate, setConfirmGenerate] = useState(false)
  const [printing, setPrinting] = useState(false)
  // UX-PC-07: the list lives only on this page; leaving before printing it asks first.
  const [printedItems, setPrintedItems] = useState<LabelItem[] | null>(null)
  const neverLeaving = useRef(false)
  const unprinted = items.length > 0 && items !== printedItems

  // Labels from the URL (receipt, order, product) are added once when they arrive.
  if (initial.data && source && adopted !== paramsKey) {
    setAdopted(paramsKey)
    setItems((list) => mergeItems(list, initial.data.labels))
    if (initial.data.shop?.name) setShopName(initial.data.shop.name)
  }

  const template = templateById(settings.template)
  const total = totalLabels(items)
  const tooMany = total > MAX_LABELS
  const printable = useMemo<PrintLabel[]>(() => expandLabels(items), [items])
  const pages = useMemo(() => paginate(printable, template), [printable, template])
  const shown = Math.min(pageIndex, Math.max(pages.length - 1, 0))
  const missing = [...new Set(items.filter((i) => !i.barcode).map((i) => i.variant_id))]
  const canGenerate = can('products.manage') && missing.length > 0
  const canUseDocuments = can('purchases.view')
  const shop = shopName ?? me.organization?.name ?? ''

  const update = (next: Settings) => {
    setSettings(next)
    saveSettings(next)
  }

  const add = (from: LabelSource, done?: () => void) =>
    fetchLabels.mutate(from, {
      onSuccess: (res) => {
        if (res.shop?.name) setShopName(res.shop.name)
        if (res.labels.length === 0) {
          toast.info(t('labels.nothingToAdd'))
        } else {
          setItems((list) => mergeItems(list, res.labels))
          toast.success(res.labels.length === 1 ? t('labels.addedOne', { name: itemName(res.labels[0]!) }) : t('labels.addedMany', { count: res.labels.length }))
        }
        done?.()
      },
      onError: (e) => toast.error(errorMessage(e)),
    })

  const setQuantity = (key: string, value: string) => {
    const n = Math.max(0, Math.min(MAX_PER_ITEM, Math.floor(Number(value) || 0)))
    setItems((list) => list.map((i) => (i.key === key ? { ...i, quantity: n } : i)))
  }

  const runGenerate = () =>
    generate.mutate(missing, {
      onSuccess: (results) => {
        const byVariant = new Map(results.map((r) => [r.variant_id, r.barcode]))
        setItems((list) => list.map((i) => (!i.barcode && byVariant.get(i.variant_id) ? { ...i, barcode: byVariant.get(i.variant_id)!, barcode_format: 'ean13' } : i)))
        const created = results.filter((r) => r.generated).length
        toast.success(t('labels.barcodesCreated', { count: created }))
        setConfirmGenerate(false)
      },
      onError: (e) => {
        toast.error(errorMessage(e))
        setConfirmGenerate(false)
      },
    })

  return (
    <div className="flex flex-col gap-6">
      <UnsavedGuard when={unprinted} leavingRef={neverLeaving} title={t('labels.unprinted.title')} description={t('labels.unprinted.text')} />
      <PageHeader
        title={t('labels.title')}
        description={t('labels.description')}
        actions={
          <Button disabled={total === 0 || tooMany || printing} onClick={() => setPrinting(true)}>
            <PrinterIcon data-icon="inline-start" /> {total === 0 ? t('labels.print') : t('labels.printCount', { count: String(total) })}
          </Button>
        }
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>{t('labels.items.title')}</CardTitle>
            <CardDescription>{t('labels.items.description')}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <VariantPicker value={null} aria-label={t('labels.items.addProduct')} onChange={(option) => add({ variant_ids: [option.id] })} />
            <div className="flex flex-wrap gap-2">
              {canUseDocuments && (
                <Button variant="outline" size="sm" onClick={() => setAdding('document')}><FileInputIcon data-icon="inline-start" /> {t('labels.items.fromDocument')}</Button>
              )}
              <Button variant="outline" size="sm" onClick={() => setAdding('category')}><FolderTreeIcon data-icon="inline-start" /> {t('labels.items.fromCategory')}</Button>
              {canGenerate && (
                <Button variant="outline" size="sm" onClick={() => setConfirmGenerate(true)}>
                  <BarcodeIcon data-icon="inline-start" /> {t('labels.items.createBarcodes', { count: missing.length })}
                </Button>
              )}
            </div>

            {initial.isFetching && items.length === 0 ? (
              <LoadingState rows={3} label={t('labels.items.loading')} />
            ) : initial.error && items.length === 0 ? (
              <ErrorState error={initial.error} onRetry={() => initial.refetch()} />
            ) : items.length === 0 ? (
              <p className="rounded-md border border-dashed p-4 text-center text-sm text-muted-foreground">{t('labels.items.empty')}</p>
            ) : (
              <ul className="flex flex-col divide-y rounded-md border" aria-label={t('labels.items.list')}>
                {items.map((item) => {
                  const name = itemName(item)
                  return (
                    <li key={item.key} className="flex flex-wrap items-center gap-x-3 gap-y-2 p-2">
                      <div className="min-w-0 flex-1 basis-48">
                        <div className="truncate text-sm font-medium">{name}</div>
                        <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                          <span className="font-mono">{item.sku}</span>
                          {item.barcode ? (
                            <span className="font-mono">{item.barcode} · {BARCODE_FORMAT_LABELS[item.barcode_format ?? detectBarcodeFormat(item.barcode)]}</span>
                          ) : (
                            <Badge variant="warning">{t('labels.items.noBarcode')}</Badge>
                          )}
                          {item.batch_number && <span>{item.expires_on ? t('labels.items.batchExpiry', { batch: item.batch_number, date: item.expires_on }) : t('labels.items.batch', { batch: item.batch_number })}</span>}
                        </div>
                      </div>
                      <Input
                        type="number"
                        inputMode="numeric"
                        min={0}
                        max={MAX_PER_ITEM}
                        step={1}
                        className="w-20"
                        aria-label={t('labels.items.quantity', { name })}
                        value={item.quantity}
                        onChange={(e) => setQuantity(item.key, e.target.value)}
                      />
                      <Button variant="ghost" size="icon" aria-label={t('labels.items.remove', { name })} onClick={() => setItems((list) => list.filter((i) => i.key !== item.key))}>
                        <Trash2Icon />
                      </Button>
                    </li>
                  )
                })}
              </ul>
            )}
            {items.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span aria-live="polite">{t('labels.items.summary', { labels: t('labels.items.labels', { count: String(total) }), pages: t('labels.items.pages', { count: String(pages.length) }) })}</span>
                <Button variant="ghost" size="sm" onClick={() => setItems([])}>{t('labels.items.clear')}</Button>
              </div>
            )}
            {tooMany && <p role="alert" className="text-sm text-destructive">{t('labels.items.tooMany', { max: String(MAX_LABELS) })}</p>}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t('labels.settings.title')}</CardTitle>
            <CardDescription>{t('labels.settings.description')}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="label-template">{t('labels.settings.size')}</Label>
              <Select value={template.id} onValueChange={(v) => { update({ ...settings, template: v as LabelTemplateId }); setPageIndex(0) }}>
                <SelectTrigger id="label-template" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {TEMPLATE_GROUPS.map((g) => (
                    <SelectGroup key={g.group}>
                      <SelectLabel>{t(`labels.group.${g.group}`)}</SelectLabel>
                      {LABEL_TEMPLATES.filter((x) => x.group === g.group).map((x) => <SelectItem key={x.id} value={x.id}>{enumLabel(t, 'labels.template', x.id, x.name)}</SelectItem>)}
                    </SelectGroup>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                {template.group === 'roll' ? t('labels.settings.rollHint') : t('labels.settings.sheetHint')}
              </p>
            </div>
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-sm font-medium">{t('labels.settings.show')}</legend>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {FIELDS.map((field) => (
                  <div key={field} className="flex items-center gap-2">
                    <Checkbox
                      id={`label-field-${field}`}
                      checked={settings.fields[field]}
                      onCheckedChange={(v) => update({ ...settings, fields: { ...settings.fields, [field]: v === true } })}
                    />
                    <Label htmlFor={`label-field-${field}`} className="font-normal">{t(`labels.field.${field}`)}</Label>
                  </div>
                ))}
              </div>
            </fieldset>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t('labels.preview.title')}</CardTitle>
          <CardDescription>{t('labels.preview.description')}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {pages.length > 1 && (
            <div className="flex items-center gap-2 text-sm">
              <Button variant="outline" size="icon-sm" aria-label={t('labels.preview.previous')} disabled={shown === 0} onClick={() => setPageIndex(shown - 1)}><ChevronLeftIcon /></Button>
              <span aria-live="polite">{t('labels.preview.page', { page: String(shown + 1), total: String(pages.length) })}</span>
              <Button variant="outline" size="icon-sm" aria-label={t('labels.preview.next')} disabled={shown >= pages.length - 1} onClick={() => setPageIndex(shown + 1)}><ChevronRightIcon /></Button>
            </div>
          )}
          <div className="max-w-full overflow-auto rounded-md bg-muted p-3" data-testid="label-preview">
            <div className="w-max shadow-sm">
              <LabelPage
                labels={pages[shown] ?? []}
                template={template}
                fields={settings.fields}
                shopName={shop}
                outline
                ariaLabel={t('labels.preview.pageLabel', { page: String(shown + 1) })}
              />
            </div>
          </div>
        </CardContent>
      </Card>

      {adding === 'document' && (
        <AddFromDocumentDialog open onOpenChange={(o) => !o && setAdding(null)} pending={fetchLabels.isPending} onAdd={(s) => add(s, () => setAdding(null))} />
      )}
      {adding === 'category' && (
        <AddFromCategoryDialog open onOpenChange={(o) => !o && setAdding(null)} pending={fetchLabels.isPending} onAdd={(s) => add(s, () => setAdding(null))} />
      )}
      <ConfirmDialog
        open={confirmGenerate}
        onOpenChange={setConfirmGenerate}
        title={t('labels.generate.title')}
        description={t('labels.generate.description', { count: missing.length })}
        confirmLabel={t('labels.generate.confirm')}
        destructive={false}
        pending={generate.isPending}
        onConfirm={runGenerate}
      />
      {printing && (
        <LabelPrinter pages={pages.length} onDone={() => { setPrinting(false); setPrintedItems(items) }}>
          <style>{`${pageRule(template)} @media print { .label-page { break-after: page; page-break-after: always; } .label-page:last-child { break-after: auto; page-break-after: auto; } }`}</style>
          {pages.map((labels, i) => (
            <LabelPage key={i} labels={labels} template={template} fields={settings.fields} shopName={shop} />
          ))}
        </LabelPrinter>
      )}
    </div>
  )
}
