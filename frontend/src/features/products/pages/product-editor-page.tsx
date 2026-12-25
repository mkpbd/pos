import { useCallback, useEffect, useId, useMemo, useRef, useState, type ComponentProps, type DragEvent, type FormEvent, type ReactNode, type Ref } from 'react'
import { DndContext, KeyboardSensor, MouseSensor, TouchSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { SortableContext, arrayMove, rectSortingStrategy, sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { useQueryClient } from '@tanstack/react-query'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router'
import { Controller, useForm, useWatch, type UseFormReturn } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { ArchiveIcon, ArrowLeftIcon, CopyIcon, ImagePlusIcon, Loader2Icon, MoreHorizontalIcon, PlusIcon, StarIcon, TagIcon, Trash2Icon, XIcon } from 'lucide-react'
import { toast } from 'sonner'
import { CardHead } from '@/components/common/card-head'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { FormField } from '@/components/common/form-field'
import { JumpNav } from '@/components/common/jump-nav'
import { PageTitle } from '@/components/common/page-head'
import { PageFields, PageForm, PageItem, PageItems, PageLayout, PagePart } from '@/components/common/page-part'
import { usePartShows } from '@/components/common/page-part-context'
import { jumpTo } from '@/lib/folds'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { StoreSelect } from '@/components/common/store-select'
import { UnsavedGuard } from '@/components/common/unsaved-guard'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { useCan } from '@/features/auth/use-auth'
import { useBranchesQuery } from '@/features/branches/api'
import { flattenCategoryTree, useCatalogList } from '@/features/catalog/api'
import { useStartProductListingMutation } from '@/features/online-catalog/api'
import { OnlineListingSection } from '@/features/online-catalog/components/online-listing-section'
import {
  productKeys,
  useArchiveProductMutation,
  useOpeningStockMutation,
  useProductQuery,
  useRemoveProductImageMutation,
  useReorderProductImagesMutation,
  useSaveProductMutation,
  useUploadProductImagesMutation,
  type Product,
} from '@/features/products/api'
import { PurgeProductDialog } from '@/features/products/components/purge-product-dialog'
import { ProductSummary } from '@/features/products/components/product-summary'
import { BackInStockCard } from '@/features/products/components/back-in-stock-card'
import { CategoryField } from '@/features/products/components/category-field'
import { ExistingProductHint } from '@/features/products/components/existing-product-hint'
import { hasName, useExistingMatches } from '@/features/products/existing-products'
import { KitComponentsCard } from '@/features/products/components/kit-components-card'
import { OptionPhotosCard } from '@/features/products/components/option-photos-card'
import { QuickAddDialog, type QuickAdd } from '@/features/products/components/quick-add-dialog'
import { VariantFields } from '@/features/products/components/variant-fields'
import { NewProductOptions } from '@/features/products/components/new-product-options'
import { NewProductSpecifications } from '@/features/products/components/new-product-specifications'
import { VariantGrid } from '@/features/products/components/variant-grid'
import { useGenerateBarcodesMutation } from '@/features/labels/api'
import { SUPPLY_PERMISSIONS } from '@/features/supply-chain/api'
import { VariantSupplySection } from '@/features/supply-chain/components/variant-supply-section'
import { VariantLocationsSection } from '@/features/inventory/components/variant-locations-section'
import { copyFormValues, filledSpecifications, nextFormValues, productFormSchema, takesOpeningStock, toFormValues, toProductInput, variantCount, type ProductFormValues } from '@/features/products/product-form'
import { errorMessage } from '@/i18n/api-errors'
import { translate, useT } from '@/i18n/use-i18n'
import { handleFormError } from '@/lib/forms'
import { isZeroDecimal, trimDecimal } from '@/lib/money'
import { cn } from '@/lib/utils'

const NONE = '__none__'
/** UX-PC-03: which part of the page an unsaved field is in, so the bar can name it. */
const SELLING_FIELDS = new Set(['tax_rate_id', 'max_discount_percent', 'is_active', 'open_price'])
const TRACKING_FIELDS = new Set(['track_stock', 'track_batches', 'track_serials'])
const FIELDS = [
  'name', 'description', 'type', 'category_id', 'extra_category_ids', 'brand_id', 'unit_id', 'tax_rate_id', 'track_stock',
  'track_batches', 'track_serials', 'max_discount_percent', 'is_active', 'open_price', 'variants', 'options',
] as const

/** The message of a list field: its own or its first item's (the server names the item: "extra_category_ids.1"). */
function firstMessage(error: { message?: string } | ({ message?: string } | undefined)[] | undefined): string | undefined {
  if (!error) return undefined
  return Array.isArray(error) ? error.find((e) => e?.message)?.message : error.message
}

function deepMessage(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined
  if ('message' in error && typeof error.message === 'string') return error.message
  for (const value of Object.values(error)) {
    const message = deepMessage(value)
    if (message) return message
  }
  return undefined
}

function NullableSelect({ value, onChange, placeholder, options, ariaLabel }: {
  value: string | null
  onChange: (value: string | null) => void
  placeholder: string
  options: { value: string; label: string }[]
  ariaLabel?: string
}) {
  return (
    <Select value={value ?? NONE} onValueChange={(v) => onChange(v === NONE ? null : v)}>
      <SelectTrigger className="w-full" aria-label={ariaLabel}><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}>{placeholder}</SelectItem>
        {options.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
      </SelectContent>
    </Select>
  )
}

/** UX3: a choice with a button beside it that adds what is missing from the list. */
function WithAdd({ label, onAdd, children }: { label: string; onAdd?: () => void; children: ReactNode }) {
  if (!onAdd) return children
  return (
    <div className="flex gap-2">
      <div className="min-w-0 flex-1">{children}</div>
      <Button type="button" variant="outline" size="icon" aria-label={label} title={label} onClick={onAdd}><PlusIcon /></Button>
    </div>
  )
}

function SwitchRow({ id, label, hint, checked, onChange, disabled }: { id: string; label: string; hint?: ReactNode; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-md border p-3">
      <div className="flex flex-col gap-1">
        <Label htmlFor={id}>{label}</Label>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </div>
      <Switch id={id} checked={checked} onCheckedChange={onChange} disabled={disabled} />
    </div>
  )
}

// Mirrors the server: ManageProductImages::MAX_IMAGES and the 2 MB upload rule.
const MAX_IMAGES = 8
const MAX_IMAGE_BYTES = 2 * 1024 * 1024
const IMAGE_TYPES = 'image/jpeg,image/png,image/webp'

/** The picked files the server will take, at most `room` of them; says why any were left out. */
function takeImages(list: FileList | null, room: number, t: ReturnType<typeof useT>): File[] {
  const files: File[] = []
  for (const file of Array.from(list ?? [])) {
    // Dropped files skip the file picker's own filter.
    if (!IMAGE_TYPES.split(',').includes(file.type)) toast.error(t('products.images.wrongType', { name: file.name }))
    else if (file.size > MAX_IMAGE_BYTES) toast.error(t('products.images.tooBig', { name: file.name }))
    else files.push(file)
  }
  if (files.length > room) toast.error(t('products.images.tooMany', { max: MAX_IMAGES }))
  return files.slice(0, Math.max(room, 0))
}

/**
 * One picture: remove button, "Main" on the first, a star that makes any other one the main
 * picture, and (when sortable) a drag handle on the picture itself.
 */
function ImageTile({ src, imgRef, alt, disabled, onRemove, main, onMakeMain, sortable }: {
  src?: string
  imgRef?: Ref<HTMLImageElement>
  alt: string
  disabled: boolean
  onRemove: () => void
  main: boolean
  onMakeMain: () => void
  sortable?: ReturnType<typeof useSortable>
}) {
  const t = useT()
  return (
    <div
      ref={sortable?.setNodeRef}
      style={sortable && { transform: CSS.Translate.toString(sortable.transform), transition: sortable.transition }}
      className={cn('relative', sortable?.isDragging && 'z-10 opacity-80')}
    >
      <div
        ref={sortable?.setActivatorNodeRef}
        {...sortable?.attributes}
        {...sortable?.listeners}
        aria-label={sortable ? t('products.images.drag', { name: alt }) : undefined}
        className={cn('rounded-md', sortable && 'cursor-grab touch-manipulation outline-none focus-visible:ring-2 focus-visible:ring-ring')}
      >
        <img ref={imgRef} src={src} alt={alt} className="size-24 rounded-md border object-cover" draggable={false} />
      </div>
      {main ? (
        <Badge className="absolute bottom-1 left-1">{t('products.images.main')}</Badge>
      ) : (
        <Button type="button" variant="secondary" size="icon-xs" className="absolute bottom-1 left-1" aria-label={t('products.images.makeMain', { name: alt })} title={t('products.images.makeMain', { name: alt })} disabled={disabled} onClick={onMakeMain}>
          <StarIcon />
        </Button>
      )}
      <Button type="button" variant="secondary" size="icon-xs" className="absolute top-1 right-1" aria-label={t('products.images.remove', { name: alt })} disabled={disabled} onClick={onRemove}>
        <XIcon />
      </Button>
    </div>
  )
}

function SortableImageTile({ id, ...props }: Omit<ComponentProps<typeof ImageTile>, 'sortable'> & { id: string }) {
  const sortable = useSortable({ id, disabled: props.disabled })
  return <ImageTile {...props} sortable={sortable} />
}

/** A not-yet-uploaded picture, shown from the browser's copy of the file. */
function PendingImageTile({ file, ...props }: Omit<ComponentProps<typeof ImageTile>, 'src' | 'imgRef' | 'alt' | 'sortable'> & { file: File }) {
  // The preview URL lives as long as the <img> does (React 19 ref cleanup), so it is never leaked.
  const preview = useCallback((img: HTMLImageElement | null) => {
    if (!img) return
    const url = URL.createObjectURL(file)
    img.src = url
    return () => URL.revokeObjectURL(url)
  }, [file])
  return <ImageTile imgRef={preview} alt={file.name} {...props} />
}

function AddImagesButton({ busy, disabled, onPick }: { busy: boolean; disabled: boolean; onPick: (files: FileList | null) => void }) {
  const input = useRef<HTMLInputElement>(null)
  const t = useT()
  return (
    <>
      <input
        ref={input}
        type="file"
        multiple
        accept={IMAGE_TYPES}
        className="sr-only"
        aria-label={t('products.images.upload')}
        onChange={(e) => {
          onPick(e.target.files)
          e.target.value = ''
        }}
      />
      <PageItem id="add">
        {(words) => (
          <Button type="button" variant="outline" className="size-24 flex-col" disabled={busy || disabled} onClick={() => input.current?.click()}>
            {busy ? <Loader2Icon className="animate-spin" /> : <ImagePlusIcon />}
            <span className="text-xs">{words(t('products.images.add'))}</span>
          </Button>
        )}
      </PageItem>
    </>
  )
}

/** UX3: the pictures of a card; picture files dropped on it are added. */
function DropArea({ disabled, onDrop, children }: { disabled: boolean; onDrop: (files: FileList) => void; children: ReactNode }) {
  const [over, setOver] = useState(false)
  const hasFiles = (e: DragEvent) => e.dataTransfer.types.includes('Files')
  return (
    <CardContent
      className={cn('flex flex-wrap gap-3', over && !disabled && 'rounded-md outline-2 outline-offset-4 outline-ring outline-dashed')}
      onDragOver={(e) => {
        if (!hasFiles(e)) return
        e.preventDefault() // also while busy: the browser must not open the file and lose the form
        setOver(true)
      }}
      onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && setOver(false)}
      onDrop={(e) => {
        if (!hasFiles(e)) return
        e.preventDefault()
        setOver(false)
        if (!disabled) onDrop(e.dataTransfer.files)
      }}
    >
      {children}
    </CardContent>
  )
}

function ImagesCard({ product }: { product: Product }) {
  const upload = useUploadProductImagesMutation()
  const remove = useRemoveProductImageMutation(product.id)
  const reorder = useReorderProductImagesMutation(product.id)
  const t = useT()
  // Touch drags start after a short hold, so a swipe over the pictures still scrolls the page.
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const ids = product.images.map((i) => i.id)
  const saveOrder = (next: string[]) => reorder.mutate(next, { onError: (e) => toast.error(errorMessage(e)) })
  const add = (list: FileList | null) => {
    const files = takeImages(list, MAX_IMAGES - product.images.length, t)
    if (!files.length) return
    upload.mutate(
      { productId: product.id, files },
      { onSuccess: () => toast.success(t('products.images.added')), onError: (err) => toast.error(errorMessage(err)) },
    )
  }
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return
    saveOrder(arrayMove(ids, ids.indexOf(String(active.id)), ids.indexOf(String(over.id))))
  }

  return (
    <Card>
      <CardHeader>
        <PageItem id="heading">{(words) => <CardTitle>{words(t('products.images.title'))}</CardTitle>}</PageItem>
        <PageItem id="intro">{(words) => <CardDescription>{words(t('products.images.description'))} {product.images.length > 1 && t('products.images.orderHint')}</CardDescription>}</PageItem>
      </CardHeader>
      <DropArea disabled={upload.isPending} onDrop={add}>
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd} accessibility={{ screenReaderInstructions: { draggable: t('products.images.dragHelp') } }}>
          <SortableContext items={ids} strategy={rectSortingStrategy}>
            {product.images.map((image, index) => (
              <SortableImageTile
                key={image.id}
                id={image.id}
                src={image.url}
                alt={image.original_name}
                disabled={remove.isPending || reorder.isPending}
                main={index === 0}
                onMakeMain={() => saveOrder(arrayMove(ids, index, 0))}
                onRemove={() => remove.mutate(image.id, { onError: (e) => toast.error(errorMessage(e)) })}
              />
            ))}
          </SortableContext>
        </DndContext>
        <AddImagesButton
          busy={upload.isPending}
          disabled={product.images.length >= MAX_IMAGES}
          onPick={add}
        />
      </DropArea>
    </Card>
  )
}

/** Pictures picked while creating a product; they upload right after the product is created. */
function NewImagesCard({ files, onChange, disabled }: { files: File[]; onChange: (files: File[]) => void; disabled: boolean }) {
  const t = useT()
  const add = (list: FileList | null) => onChange([...files, ...takeImages(list, MAX_IMAGES - files.length, t)])
  return (
    <Card>
      <CardHeader>
        <PageItem id="heading">{(words) => <CardTitle>{words(t('products.images.title'))}</CardTitle>}</PageItem>
        <PageItem id="intro">{(words) => <CardDescription>{words(t('products.images.description'))} {t('products.images.uploadOnCreate')}</CardDescription>}</PageItem>
      </CardHeader>
      <DropArea disabled={disabled} onDrop={add}>
        {files.map((file, i) => (
          <PendingImageTile
            key={`${i}-${file.name}-${file.lastModified}`}
            file={file}
            disabled={disabled}
            main={i === 0}
            onMakeMain={() => onChange(arrayMove(files, i, 0))}
            onRemove={() => onChange(files.filter((_, j) => j !== i))}
          />
        ))}
        <AddImagesButton
          busy={false}
          disabled={disabled || files.length >= MAX_IMAGES}
          onPick={add}
        />
      </DropArea>
    </Card>
  )
}

/**
 * UX3: what is on the shelf already, posted as opening stock once the product exists. Products
 * with batches or serial numbers need more than a quantity; a note says where that is entered.
 */
function OpeningStockCard({ form, allowDecimal }: { form: UseFormReturn<ProductFormValues>; allowDecimal: boolean }) {
  const t = useT()
  const { errors } = form.formState
  const [type, track_stock, track_batches, track_serials, options] = useWatch({ control: form.control, name: ['type', 'track_stock', 'track_batches', 'track_serials', 'options'] })
  const branches = useBranchesQuery({ page: 1, per_page: 100, is_active: true })
  const stores = (branches.data?.items ?? []).flatMap((b) => b.stores.filter((s) => s.is_active))
  const only = stores.length === 1 ? stores[0]?.id : undefined
  const { resetField, getValues } = form
  useEffect(() => {
    if (only && !getValues('stock_store_id')) resetField('stock_store_id', { defaultValue: only })
  }, [only, getValues, resetField])

  if (type !== 'standard' || !track_stock) return null
  const simple = takesOpeningStock({ type, track_stock, track_batches, track_serials })
  const variants = variantCount(options ?? [])
  return (
    <Card>
      <CardHeader>
        <PageItem id="heading">{(words) => <CardTitle>{words(t('products.opening.title'))}</CardTitle>}</PageItem>
        {simple ? (
          <PageItem id="intro">{(words) => <CardDescription>{words(t('products.opening.description'))}</CardDescription>}</PageItem>
        ) : (
          <CardDescription>{t('products.opening.tracked')}</CardDescription>
        )}
      </CardHeader>
      {simple && (
        <PageFields as={CardContent} className="grid items-start gap-4 sm:grid-cols-2">
          <PageItem id="opening_stock">
            {(words) => (
              <FormField label={variants > 1 ? t('products.opening.quantityEach') : words(t('products.opening.quantity'))} error={errors.opening_stock?.message} hint={variants > 1 ? t('products.opening.eachHint', { count: variants }) : undefined}>
                <Input inputMode={allowDecimal ? 'decimal' : 'numeric'} placeholder="0" {...form.register('opening_stock')} />
              </FormField>
            )}
          </PageItem>
          <FormField name="stock_store_id" label={t('products.opening.store')} error={errors.stock_store_id?.message}>
            {(label) => (
              <Controller control={form.control} name="stock_store_id" render={({ field }) => (
                <StoreSelect value={field.value || null} onChange={field.onChange} aria-label={label} invalid={!!errors.stock_store_id} />
              )} />
            )}
          </FormField>
        </PageFields>
      )}
    </Card>
  )
}

type Section = { id: string; label: string }

/** A part of the page the section menu jumps to, clear of the sticky bars. */
function PageSection({ id, children }: { id: string; children: ReactNode }) {
  return <section id={id} className="flex scroll-mt-44 flex-col gap-6">{children}</section>
}

/**
 * The product's own fields under a bar that stays in view: name, status, Save and, on a saved
 * product, the menu of the page's sections (`children`, which save by themselves).
 * `othersUnsaved`: those of them with unsaved edits; the bar names them and leaving the page asks first.
 * `copyOf`: a new product that starts with this one's details, prices and options.
 */
function ProductForm({ product, copyOf, sections = [], othersUnsaved = [], children }: { product?: Product; copyOf?: Product; sections?: Section[]; othersUnsaved?: Section[]; children?: ReactNode }) {
  const navigate = useNavigate()
  const location = useLocation()
  const formId = useId()
  /** The page's own navigation (created, archived) is not "leaving without saving". */
  const leavingRef = useRef(false)
  const can = useCan()
  const t = useT()
  const save = useSaveProductMutation()
  const archive = useArchiveProductMutation()
  const uploadImages = useUploadProductImagesMutation()
  const openingStock = useOpeningStockMutation()
  const makeBarcodes = useGenerateBarcodesMutation()
  const startListing = useStartProductListingMutation()
  const queryClient = useQueryClient()
  const [newImages, setNewImages] = useState<File[]>([])
  /** The product exists; its barcode, stock and pictures are on their way. */
  const [finishing, setFinishing] = useState(false)
  const [quickAdd, setQuickAdd] = useState<QuickAdd | null>(null)
  const [confirmArchive, setConfirmArchive] = useState(false)
  const [confirmPurge, setConfirmPurge] = useState(false)
  const categories = useCatalogList('categories')
  const brands = useCatalogList('brands')
  const units = useCatalogList('units')
  const taxRates = useCatalogList('taxRates')
  const tree = useMemo(() => flattenCategoryTree(categories.data ?? []), [categories.data])

  const form = useForm<ProductFormValues>({ resolver: zodResolver(productFormSchema), defaultValues: copyOf ? copyFormValues(copyOf) : toFormValues(product) })
  const { errors, isDirty, dirtyFields } = form.formState
  const [type, trackStock] = useWatch({ control: form.control, name: ['type', 'track_stock'] })
  const [name, unitId] = useWatch({ control: form.control, name: ['name', 'unit_id'] })
  const sameName = useExistingMatches(product || !name.trim() ? [] : [name.trim()], hasName)
  const allowDecimal = units.data?.find((u) => u.id === unitId)?.allow_decimal ?? true
  /** What the form starts from; its category, brand… stay listed when since deactivated. */
  const base = product ?? copyOf
  const copiesVariants = !!copyOf?.options?.length
  /** Copied variants have no fields on this form: what the server says about them is shown as it is. */
  // PO1: variants made from the options have no fields past the first either (e.g. a SKU already used).
  const firstVariantError = copiesVariants
    ? deepMessage(errors.variants)
    : deepMessage(Object.entries(errors.variants ?? {}).filter(([key]) => /^[1-9]\d*$/.test(key)).map(([, value]) => value))

  // Active records, plus whatever the product already references (even if since deactivated).
  const activeOr = <T extends { id: string; is_active: boolean }>(rows: T[] | undefined, current: string | null | undefined) =>
    (rows ?? []).filter((r) => r.is_active || r.id === current)

  // UX2: most products are counted in pieces; the unit is filled in, not an edit.
  const { resetField, getValues } = form
  useEffect(() => {
    if (product || !units.data || getValues('unit_id')) return
    const active = units.data.filter((u) => u.is_active)
    const unit = active.length === 1 ? active[0] : active.find((u) => u.code.toLowerCase() === 'pcs')
    if (unit) resetField('unit_id', { defaultValue: unit.id })
  }, [product, units.data, getValues, resetField])

  // PE1: Ctrl+S (⌘S) presses the Save of the part being typed in (details, variants, online store…),
  // or Save details elsewhere on the page; never the browser's "Save page". A disabled Save stays a no-op.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || (e.code !== 'KeyS' && e.key.toLowerCase() !== 's')) return
      e.preventDefault()
      const active = document.activeElement instanceof Element ? document.activeElement : null
      const own = active?.closest('form') ?? null
      // A dialog without a form of its own (a confirmation) is not saved from behind.
      if (!own && active?.closest('[role="dialog"], [role="alertdialog"]')) return
      const target = own ?? document.getElementById(formId)
      if (!(target instanceof HTMLFormElement)) return
      const button = target.querySelector<HTMLButtonElement>('button[type="submit"]')
        ?? (target.id ? document.querySelector<HTMLButtonElement>(`button[type="submit"][form="${target.id}"]`) : null)
      if (button && !button.disabled) button.click()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [formId])

  /** Save is always in view, the wrong field may not be. Found by the form it belongs to: with a page design it stands outside the form's element. */
  const showFirstError = () => requestAnimationFrame(() =>
    [...document.querySelectorAll('[aria-invalid="true"], p.text-destructive')]
      .find((el) => (el.closest('form') ?? el.closest('.b-app-place')?.querySelector<HTMLButtonElement>(`[form="${formId}"]`)?.form)?.id === formId)
      ?.scrollIntoView?.({ block: 'center' }))
  // Where the list was: its filters and page came along in the link.
  const listPath = `/products${(location.state as { productList?: string } | null)?.productList ?? ''}`
  const busy = save.isPending || finishing
  // UX-PC-03: each unsaved part by name, in page order; each one is saved by its own button.
  const formParts = new Set(isDirty ? Object.keys(dirtyFields).map((k) => SELLING_FIELDS.has(k) ? 'selling' : TRACKING_FIELDS.has(k) ? 'tracking' : 'details') : [])
  if (isDirty && !formParts.size) formParts.add('details')
  const unsavedParts: Section[] = [
    ...(formParts.has('details') ? [{ id: 'details', label: t('products.editor.details') }] : []),
    ...(formParts.has('selling') ? [{ id: 'selling', label: t('products.editor.selling') }] : []),
    ...(formParts.has('tracking') ? [{ id: 'tracking', label: t('products.tracking.title') }] : []),
    ...othersUnsaved,
  ]

  /** After POST /products: each step is its own request, so one that fails leaves the product and says what is missing. */
  const finish = async (saved: Product, values: ProductFormValues) => {
    const attempt = async (step: () => Promise<unknown>, failed: 'products.editor.barcodeFailed' | 'products.editor.stockFailed' | 'products.editor.imagesFailed' | 'products.editor.specificationsFailed') => {
      try {
        await step()
      } catch (e) {
        toast.error(t(failed, { name: saved.name, reason: errorMessage(e) }))
      }
    }
    const unnumbered = values.generate_barcode ? saved.variants.filter((v) => !v.barcodes.length).map((v) => v.id) : []
    const stocked = saved.variants.length > 0 && can('inventory.adjust') && !copiesVariants && takesOpeningStock(values) && values.opening_stock !== '' && !isZeroDecimal(values.opening_stock)
    if (unnumbered.length) await attempt(() => makeBarcodes.mutateAsync(unnumbered), 'products.editor.barcodeFailed')
    if (stocked) await attempt(() => openingStock.mutateAsync({ variantIds: saved.variants.map((v) => v.id), storeId: values.stock_store_id, quantity: values.opening_stock }), 'products.editor.stockFailed')
    if (newImages.length) await attempt(() => uploadImages.mutateAsync({ productId: saved.id, files: newImages }), 'products.editor.imagesFailed')
    // SP1: a new product has no listing yet; its specifications start one, unpublished.
    const specifications = can('online_catalog.manage') ? filledSpecifications(values.specifications) : []
    if (specifications.length) await attempt(() => startListing.mutateAsync({ productId: saved.id, specifications }), 'products.editor.specificationsFailed')
    // Its page must start from the product as it is now, not as it was created.
    if (unnumbered.length || stocked) queryClient.removeQueries({ queryKey: productKeys.detail(saved.id) })
  }

  /** `another`: create it and start the next one of the same kind. */
  const submit = (another: boolean, event?: FormEvent) => form.handleSubmit((values) => {
    if (busy) return
    if (!product && !allowDecimal && takesOpeningStock(values) && /\.\d*[1-9]/.test(values.opening_stock)) {
      form.setError('opening_stock', { message: translate('inventory.validation.wholeUnits') })
      showFirstError()
      return
    }
    save.mutate(
      { id: product?.id, input: toProductInput(values, product, copyOf) },
      {
        onSuccess: async (saved) => {
          if (product) {
            toast.success(t('products.editor.saved', { name: saved.name }))
            // Canonical spellings become the new baseline.
            form.reset(toFormValues(saved))
            return
          }
          setFinishing(true)
          await finish(saved, values)
          setFinishing(false)
          const path = `/products/${saved.id}#variants`
          if (another) {
            toast.success(t('products.editor.created', { name: saved.name }), { action: { label: t('products.editor.open'), onClick: () => void navigate(path) } })
            form.reset(nextFormValues(values, copyOf))
            setNewImages([])
            document.getElementById('details')?.scrollIntoView?.({ block: 'start' })
            // After the render: reset() forgets the inputs until they register again.
            requestAnimationFrame(() => form.setFocus('name'))
            return
          }
          toast.success(t('products.editor.created', { name: saved.name }))
          leavingRef.current = true
          // Options, sizes and colours come next: open the product there.
          void navigate(path, { replace: true, state: location.state })
        },
        onError: (error) => {
          handleFormError(error, form.setError, FIELDS, { nested: true })
          showFirstError()
        },
      },
    )
  }, showFirstError)(event)

  return (
    <PageLayout className="mx-auto flex w-full max-w-7xl flex-col gap-6">
      <UnsavedGuard when={isDirty || newImages.length > 0 || othersUnsaved.length > 0} leavingRef={leavingRef} />
      <PagePart id="header">
        <div className="sticky top-topbar z-10 -mx-4 -mt-4 flex flex-col gap-2 border-b bg-background/95 px-4 py-3 backdrop-blur md:-mt-6">
          <div className="flex items-center gap-2">
            <PageItem id="back">
              <Button asChild variant="ghost" size="icon" aria-label={t('products.editor.back')}>
                <Link to={listPath}><ArrowLeftIcon /></Link>
              </Button>
            </PageItem>
            <h1 className="min-w-0 truncate font-heading text-xl font-semibold tracking-tight sm:text-2xl" title={product?.name}><PageTitle>{product ? product.name : t('products.new')}</PageTitle></h1>
            {product && (
              <PageItem id="status">
                <Badge variant={product.is_active ? 'success' : 'outline'} className="max-sm:hidden">{t(product.is_active ? 'products.status.active' : 'products.status.inactive')}</Badge>
              </PageItem>
            )}
            <PageItems className="ml-auto flex shrink-0 items-center gap-2">
              {product && can('products.view') && (
                <PageItem id="print_labels">
                  {(words) => (
                    <Button asChild variant="outline">
                      <Link to={`/products/labels?variant_ids=${product.variants.map((v) => v.id).join(',')}`}><TagIcon data-icon="inline-start" /> <span className="max-lg:sr-only">{words(t('products.printLabels'))}</span></Link>
                    </Button>
                  )}
                </PageItem>
              )}
              {/* PE1: the rarer actions, Delete permanently last and apart, are one menu away from Save. */}
              {product && (
                <PageItem id="more">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button type="button" variant="outline" size="icon" aria-label={t('products.editor.more')} title={t('products.editor.more')}><MoreHorizontalIcon /></Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-max">
                      <DropdownMenuItem asChild>
                        <Link to={`/products/new?copy=${product.id}`} state={location.state}><CopyIcon /> {t('products.editor.copy')}</Link>
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => setConfirmArchive(true)}><ArchiveIcon /> {t('products.editor.archive')}</DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem variant="destructive" onSelect={() => setConfirmPurge(true)}><Trash2Icon /> {t('products.purge.button')}</DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </PageItem>
              )}
              {!product && (
                <PageItem id="create_another">
                  {(words) => (
                    <Button type="button" variant="outline" disabled={busy} title={words(t('products.editor.createAnother'))} onClick={() => void submit(true)}>
                      <PlusIcon data-icon="inline-start" /> <span className="max-sm:sr-only">{words(t('products.editor.createAnother'))}</span>
                    </Button>
                  )}
                </PageItem>
              )}
              <PageItem id="save">
                {(words) => (
                  <Button type="submit" form={formId} disabled={busy || (!!product && !isDirty)}>
                    {busy && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
                    {words(product ? t('products.editor.saveDetails') : t('products.editor.create'))}
                  </Button>
                )}
              </PageItem>
            </PageItems>
          </div>
          {product && unsavedParts.length > 0 && (
            <PageItem id="unsaved">
              {(words) => (
                <div className="flex flex-wrap items-center gap-x-1 text-sm text-muted-foreground" role="status">
                  <span>{words(t('products.editor.unsaved'))}</span>
                  <span aria-hidden>:</span>
                  {unsavedParts.map((part) => (
                    <Button key={part.id} type="button" variant="link" size="sm" className="h-auto px-1 py-0" aria-label={t('products.editor.unsavedJump', { part: part.label })} onClick={() => jumpTo(part.id)}>
                      {part.label}
                    </Button>
                  ))}
                </div>
              )}
            </PageItem>
          )}
          {sections.length > 0 && <PageItem id="sections"><JumpNav label={t('products.editor.sections')} sections={sections} /></PageItem>}
        </div>
      </PagePart>

      {product && <PagePart id="summary"><ProductSummary product={product} /></PagePart>}

      <PageForm id={formId} errors={{ ...errors, category_id: errors.category_id ?? errors.extra_category_ids }} onSubmit={(e) => void submit(false, e)} noValidate>
        <PageLayout className="flex flex-col gap-6">
          <PagePart id="notes">
            {copyOf && (
              <PageItem id="copied">
                <p className="rounded-md border bg-muted/40 p-3 text-sm" role="note">
                  {t(copiesVariants ? 'products.copy.noteVariants' : 'products.copy.note', { name: copyOf.name, count: copyOf.variants.length })}
                </p>
              </PageItem>
            )}
            <PageItem id="required_note">{(words) => <p className="text-sm text-muted-foreground">{words(t('common.requiredNote'))}</p>}</PageItem>
          </PagePart>

          <PagePart id="details">
            {/* The menu's jump leaves room for the note above the card. */}
            <Card id="details" className="scroll-mt-55">
              <CardHead title={t('products.editor.details')} />
              <PageFields as={CardContent} className="grid gap-4 sm:grid-cols-2">
                <FormField name="name" required label={t('products.form.name')} error={errors.name?.message} hint={sameName.length ? <ExistingProductHint matches={sameName} text="products.form.nameExists" /> : undefined} className="sm:col-span-2">
                  {/* A copy's name is there to be replaced. */}
                  <Input autoFocus={!product} onFocus={(e) => { if (copyOf && !form.formState.dirtyFields.name) e.currentTarget.select() }} {...form.register('name')} />
                </FormField>
                <FormField name="description" label={t('products.form.description')} error={errors.description?.message} className="sm:col-span-2">
                  <Textarea rows={2} {...form.register('description')} />
                </FormField>
                <FormField name="type" label={t('products.form.type')} error={errors.type?.message}>
                  {(label) => (
                    <Controller control={form.control} name="type" render={({ field }) => (
                      <Select value={field.value} onValueChange={field.onChange}>
                        <SelectTrigger className="w-full" aria-label={label}><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="standard">{t('products.form.typeStandard')}</SelectItem>
                          <SelectItem value="service">{t('products.form.typeService')}</SelectItem>
                        </SelectContent>
                      </Select>
                    )} />
                  )}
                </FormField>
                <FormField name="unit_id" required label={t('products.form.unit')} error={errors.unit_id?.message}>
                  {(label) => (
                    <Controller control={form.control} name="unit_id" render={({ field }) => (
                      <WithAdd label={t('catalog.units.new')} onAdd={can('units.manage') ? () => setQuickAdd({ kind: 'units', name: '' }) : undefined}>
                        <Select value={field.value || undefined} onValueChange={field.onChange}>
                          <SelectTrigger className="w-full" aria-label={label} aria-required aria-invalid={errors.unit_id ? true : undefined}><SelectValue placeholder={t('products.form.unitPlaceholder')} /></SelectTrigger>
                          <SelectContent>
                            {activeOr(units.data, base?.unit?.id).map((u) => <SelectItem key={u.id} value={u.id}>{u.name} ({u.code})</SelectItem>)}
                          </SelectContent>
                        </Select>
                      </WithAdd>
                    )} />
                  )}
                </FormField>
                <PageItem id="category_id">
                  {(words, help) => (
                    <Controller control={form.control} name="category_id" render={({ field: main }) => (
                      <Controller control={form.control} name="extra_category_ids" render={({ field: extra }) => (
                        <FormField label={words(t('products.form.category'))} error={errors.category_id?.message ?? firstMessage(errors.extra_category_ids)} hint={help(t('products.form.categoryHint'))}>
                          <CategoryField
                            value={main.value === null ? [] : [main.value, ...extra.value]}
                            onChange={([first = null, ...rest]) => {
                              main.onChange(first)
                              extra.onChange(rest)
                            }}
                            options={tree.filter((c) => c.is_active || c.id === base?.category?.id || base?.extra_categories?.some((e) => e.id === c.id))}
                            onCreate={can('categories.manage') ? (typed) => setQuickAdd({ kind: 'categories', name: typed }) : undefined}
                          />
                        </FormField>
                      )} />
                    )} />
                  )}
                </PageItem>
                <FormField name="brand_id" label={t('products.form.brand')} error={errors.brand_id?.message}>
                  {(ariaLabel) => (
                    <Controller control={form.control} name="brand_id" render={({ field }) => (
                      <WithAdd label={t('catalog.brands.new')} onAdd={can('brands.manage') ? () => setQuickAdd({ kind: 'brands', name: '' }) : undefined}>
                        <NullableSelect value={field.value} onChange={field.onChange} placeholder={t('products.form.noBrand')} ariaLabel={ariaLabel}
                          options={activeOr(brands.data, base?.brand?.id).map((b) => ({ value: b.id, label: b.name }))} />
                      </WithAdd>
                    )} />
                  )}
                </FormField>
              </PageFields>
            </Card>
          </PagePart>

          {/* UX-PC-05: what the till does with it, apart from what it is. */}
          <PagePart id="selling">
            <Card id="selling" className="scroll-mt-44">
              <CardHead title={t('products.editor.selling')} />
              <PageFields as={CardContent} className="grid gap-4 sm:grid-cols-2">
                <FormField name="tax_rate_id" label={t('products.form.tax')} error={errors.tax_rate_id?.message}>
                  {(ariaLabel) => (
                    <Controller control={form.control} name="tax_rate_id" render={({ field }) => (
                      <NullableSelect value={field.value} onChange={field.onChange} placeholder={t('products.form.taxExempt')} ariaLabel={ariaLabel}
                        options={activeOr(taxRates.data, base?.tax_rate?.id).map((r) => ({ value: r.id, label: `${r.name} (${trimDecimal(r.rate)} %)` }))} />
                    )} />
                  )}
                </FormField>
                <FormField name="max_discount_percent" label={t('products.form.maxDiscount')} error={errors.max_discount_percent?.message} hint={t('products.form.maxDiscountHint')}>
                  <Input inputMode="decimal" {...form.register('max_discount_percent')} />
                </FormField>
                <PageItem id="is_active">
                  {(words, help) => (
                    <Controller control={form.control} name="is_active" render={({ field }) => (
                      <SwitchRow id="product-active" label={words(t('products.form.active'))} hint={help(t('products.form.activeHint'))} checked={field.value} onChange={field.onChange} />
                    )} />
                  )}
                </PageItem>
                {/* POS1a: open price. */}
                <PageItem id="open_price">
                  {(words, help) => (
                    <Controller control={form.control} name="open_price" render={({ field }) => (
                      <SwitchRow
                        id="product-open-price"
                        label={words(t('products.form.openPrice'))}
                        hint={help(t('products.form.openPriceHint'))}
                        checked={field.value}
                        onChange={field.onChange}
                      />
                    )} />
                  )}
                </PageItem>
              </PageFields>
            </Card>
          </PagePart>

          {!product && !copiesVariants && <PagePart id="options"><NewProductOptions form={form} /></PagePart>}

          {!product && (
            <PagePart id="price">
              <Card>
                <CardHeader>
                  <PageItem id="heading">{(words) => <CardTitle>{copiesVariants ? t('products.copy.variantsTitle') : words(t('products.price.title'))}</CardTitle>}</PageItem>
                  <PageItem id="intro">{(words) => <CardDescription>{copiesVariants ? t('products.copy.variantsText') : words(t('products.price.description'))}</CardDescription>}</PageItem>
                </CardHeader>
                <CardContent className="flex flex-col gap-4">
                  {copiesVariants ? (
                    <ul className="flex flex-col gap-1 text-sm">
                      {copyOf.options?.map((o) => <li key={o.name}><span className="font-medium">{o.name}:</span> {o.values.join(', ')}</li>)}
                    </ul>
                  ) : (
                    <VariantFields index={0} register={form.register} control={form.control} setValue={form.setValue} errors={errors} />
                  )}
                  {firstVariantError && <p className="text-sm text-destructive">{firstVariantError}</p>}
                  <PageItem id="generate_barcode">
                    {(words, help) => (
                      <Controller control={form.control} name="generate_barcode" render={({ field }) => (
                        <SwitchRow id="generate-barcode" label={words(t('products.form.generateBarcode'))} hint={help(t('products.form.generateBarcodeHint'))} checked={field.value} onChange={field.onChange} />
                      )} />
                    )}
                  </PageItem>
                </CardContent>
              </Card>
            </PagePart>
          )}

          {/* UX-PC-01: tracking decides whether opening stock is asked for, so it comes first. */}
          {type === 'standard' && (
            <PagePart id="tracking">
              <Card id="tracking" className="scroll-mt-44">
                <CardHead title={t('products.tracking.title')} description={t('products.tracking.description')} />
                <PageFields as={CardContent} className="grid gap-3 sm:grid-cols-3">
                  <PageItem id="track_stock">
                    {(words, help) => (
                      <Controller control={form.control} name="track_stock" render={({ field }) => (
                        <SwitchRow id="track-stock" label={words(t('products.tracking.stock'))} hint={help()} checked={field.value} onChange={field.onChange} />
                      )} />
                    )}
                  </PageItem>
                  <PageItem id="track_batches">
                    {(words, help) => (
                      <Controller control={form.control} name="track_batches" render={({ field }) => (
                        <SwitchRow id="track-batches" label={words(t('products.tracking.batches'))} hint={help()} checked={field.value} onChange={field.onChange} disabled={!trackStock} />
                      )} />
                    )}
                  </PageItem>
                  <PageItem id="track_serials">
                    {(words, help) => (
                      <Controller control={form.control} name="track_serials" render={({ field }) => (
                        <SwitchRow id="track-serials" label={words(t('products.tracking.serials'))} hint={help()} checked={field.value} onChange={field.onChange} disabled={!trackStock} />
                      )} />
                    )}
                  </PageItem>
                  {errors.track_stock?.message && <p className="text-sm text-destructive sm:col-span-3">{errors.track_stock.message}</p>}
                </PageFields>
              </Card>
            </PagePart>
          )}

          {!product && !copiesVariants && can('inventory.adjust') && <PagePart id="opening_stock"><OpeningStockCard form={form} allowDecimal={allowDecimal} /></PagePart>}

          {!product && <PagePart id="images"><NewImagesCard files={newImages} onChange={setNewImages} disabled={busy} /></PagePart>}

          {!product && can('online_catalog.manage') && <PagePart id="specifications"><NewProductSpecifications form={form} /></PagePart>}
        </PageLayout>
      </PageForm>

      {children}

      {quickAdd && (
        <QuickAddDialog
          {...quickAdd}
          onClose={() => setQuickAdd(null)}
          onCreated={(id) => {
            const set = { shouldDirty: true, shouldValidate: true }
            if (quickAdd.kind === 'brands') form.setValue('brand_id', id, set)
            else if (quickAdd.kind === 'units') form.setValue('unit_id', id, set)
            else if (getValues('category_id') === null) form.setValue('category_id', id, set)
            else form.setValue('extra_category_ids', [...getValues('extra_category_ids'), id], set)
          }}
        />
      )}

      {product && (
        <ConfirmDialog
          open={confirmArchive}
          onOpenChange={setConfirmArchive}
          title={t('products.archive.title', { name: product.name })}
          description={t('products.archive.description')}
          confirmLabel={t('products.archive.confirm')}
          pending={archive.isPending}
          onConfirm={() =>
            archive.mutate(product.id, {
              onSuccess: () => {
                toast.success(t('products.archive.done', { name: product.name }))
                leavingRef.current = true
                navigate(listPath, { replace: true })
              },
              onError: (e) => toast.error(errorMessage(e)),
            })
          }
        />
      )}

      {/* PD1: hard delete, next to archiving (soft delete); a product with history is offered Archive instead. */}
      {product && (
        <PurgeProductDialog
          product={confirmPurge ? product : null}
          onClose={() => setConfirmPurge(false)}
          onDeleted={() => {
            leavingRef.current = true
            navigate(listPath, { replace: true })
          }}
          onArchive={() => {
            setConfirmPurge(false)
            setConfirmArchive(true)
          }}
        />
      )}
    </PageLayout>
  )
}

export function ProductEditorPage() {
  const { productId } = useParams()
  const [params] = useSearchParams()
  const copyId = productId ? null : params.get('copy')
  const t = useT()
  const { data, error, isPending, refetch } = useProductQuery(productId ?? copyId ?? undefined)

  if (!productId && !copyId) return <ProductForm key="new" />
  if (isPending) return <PagePart id="details"><LoadingState rows={8} label={t('products.loadingOne')} /></PagePart>
  // Only without data: a failed background refetch keeps the open form (and what was typed).
  if (!data) return <PagePart id="details"><ErrorState error={error} onRetry={() => refetch()} /></PagePart>

  if (copyId) return <ProductForm key={`copy-${data.id}`} copyOf={data} />

  // Remount per product so the form's defaults always belong to the product shown.
  return <SavedProduct key={data.id} product={data} />
}

function SavedProduct({ product }: { product: Product }) {
  const can = useCan()
  const t = useT()
  const { hash } = useLocation()
  const [gridUnsaved, setGridUnsaved] = useState(false)
  const [listingUnsaved, setListingUnsaved] = useState(false)
  const shows = usePartShows()
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.scrollIntoView?.({ block: 'start' })
  }, [hash])

  // The same conditions as the sections themselves, so the menu never points at nothing.
  const stocked = product.type === 'standard' && product.track_stock
  const sellable = product.variants.some((v) => v.is_active)
  const canOnline = can('online_catalog.view')
  const supply = product.type === 'standard' && sellable && (can(SUPPLY_PERMISSIONS.viewPurchasing) || (stocked && can(SUPPLY_PERMISSIONS.viewInventory)))
  const locations = stocked && sellable && can('inventory.view')
  const kit = stocked && sellable && !product.track_serials && can('products.view')
  const sections: Section[] = [
    { id: 'details', label: t('products.editor.details') },
    { id: 'selling', label: t('products.editor.selling') },
    { id: 'variants', label: t('products.editor.nav.variants') },
    { id: 'images', label: t('products.images.title') },
    ...(supply ? [{ id: 'supply', label: t('supplyChain.section.title') }] : []),
    ...(locations ? [{ id: 'locations', label: t('inventory.variantLocations.title') }] : []),
    ...(kit ? [{ id: 'kit', label: t('products.editor.nav.kit') }] : []),
    ...(canOnline ? [{ id: 'online', label: t('products.editor.nav.online') }] : []),
  ].filter((section) => shows(section.id))

  return (
    <ProductForm product={product} sections={sections} othersUnsaved={[
      ...(gridUnsaved ? [{ id: 'variants', label: t('products.editor.nav.variants') }] : []),
      ...(listingUnsaved ? [{ id: 'online', label: t('products.editor.nav.online') }] : []),
    ]}>
      <PagePart id="variants"><PageSection id="variants"><VariantGrid product={product} onDirtyChange={setGridUnsaved} /></PageSection></PagePart>
      <PagePart id="images"><PageSection id="images"><ImagesCard product={product} /></PageSection></PagePart>
      {!!product.options?.length && product.images.length > 0 && (
        <PagePart id="option_photos">
          {/* Remount when the options or photos change so every value and photo is listed. */}
          <OptionPhotosCard key={`${JSON.stringify(product.options)}|${product.images.map((i) => i.id).join(',')}`} product={product} />
        </PagePart>
      )}
      {canOnline && <PagePart id="back_in_stock"><BackInStockCard productId={product.id} /></PagePart>}
      {supply && <PagePart id="supply"><PageSection id="supply"><VariantSupplySection product={product} /></PageSection></PagePart>}
      {locations && <PagePart id="locations"><PageSection id="locations"><VariantLocationsSection product={product} /></PageSection></PagePart>}
      {kit && <PagePart id="kit"><PageSection id="kit"><KitComponentsCard product={product} /></PageSection></PagePart>}
      {canOnline && <PagePart id="online"><PageSection id="online"><OnlineListingSection productId={product.id} onDirtyChange={setListingUnsaved} /></PageSection></PagePart>}
    </ProductForm>
  )
}
