import { useCallback, useMemo, useRef, useState, type ComponentProps, type Ref } from 'react'
import { DndContext, KeyboardSensor, MouseSensor, TouchSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { SortableContext, arrayMove, rectSortingStrategy, sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { Link, useNavigate, useParams } from 'react-router'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { ArchiveIcon, ArrowLeftIcon, ImagePlusIcon, Loader2Icon, StarIcon, TagIcon, XIcon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { FormField } from '@/components/common/form-field'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { useCan } from '@/features/auth/use-auth'
import { flattenCategoryTree, useCatalogList } from '@/features/catalog/api'
import { OnlineListingSection } from '@/features/online-catalog/components/online-listing-section'
import {
  useArchiveProductMutation,
  useProductQuery,
  useRemoveProductImageMutation,
  useReorderProductImagesMutation,
  useSaveProductMutation,
  useUploadProductImagesMutation,
  type Product,
} from '@/features/products/api'
import { BackInStockCard } from '@/features/products/components/back-in-stock-card'
import { CategoryField } from '@/features/products/components/category-field'
import { KitComponentsCard } from '@/features/products/components/kit-components-card'
import { OptionPhotosCard } from '@/features/products/components/option-photos-card'
import { VariantFields } from '@/features/products/components/variant-fields'
import { VariantGrid } from '@/features/products/components/variant-grid'
import { VariantSupplySection } from '@/features/supply-chain/components/variant-supply-section'
import { VariantLocationsSection } from '@/features/inventory/components/variant-locations-section'
import { productFormSchema, toFormValues, toProductInput, type ProductFormValues } from '@/features/products/product-form'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'
import { handleFormError } from '@/lib/forms'
import { trimDecimal } from '@/lib/money'
import { cn } from '@/lib/utils'

const NONE = '__none__'
const FIELDS = [
  'name', 'description', 'type', 'category_id', 'extra_category_ids', 'brand_id', 'unit_id', 'tax_rate_id', 'track_stock',
  'track_batches', 'track_serials', 'max_discount_percent', 'is_active', 'open_price', 'variants',
] as const

/** The message of a list field: its own or its first item's (the server names the item: "extra_category_ids.1"). */
function firstMessage(error: { message?: string } | ({ message?: string } | undefined)[] | undefined): string | undefined {
  if (!error) return undefined
  return Array.isArray(error) ? error.find((e) => e?.message)?.message : error.message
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

function SwitchRow({ id, label, hint, checked, onChange, disabled }: { id: string; label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-md border p-3">
      <div>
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
    if (file.size > MAX_IMAGE_BYTES) toast.error(t('products.images.tooBig', { name: file.name }))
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
      <Button type="button" variant="outline" className="size-24 flex-col" disabled={busy || disabled} onClick={() => input.current?.click()}>
        {busy ? <Loader2Icon className="animate-spin" /> : <ImagePlusIcon />}
        <span className="text-xs">{t('products.images.add')}</span>
      </Button>
    </>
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
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return
    saveOrder(arrayMove(ids, ids.indexOf(String(active.id)), ids.indexOf(String(over.id))))
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('products.images.title')}</CardTitle>
        <CardDescription>{t('products.images.description')} {product.images.length > 1 && t('products.images.orderHint')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap gap-3">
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
          onPick={(list) => {
            const files = takeImages(list, MAX_IMAGES - product.images.length, t)
            if (files.length) {
              upload.mutate(
                { productId: product.id, files },
                { onSuccess: () => toast.success(t('products.images.added')), onError: (err) => toast.error(errorMessage(err)) },
              )
            }
          }}
        />
      </CardContent>
    </Card>
  )
}

/** Pictures picked while creating a product; they upload right after the product is created. */
function NewImagesCard({ files, onChange, disabled }: { files: File[]; onChange: (files: File[]) => void; disabled: boolean }) {
  const t = useT()
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('products.images.title')}</CardTitle>
        <CardDescription>{t('products.images.description')} {t('products.images.uploadOnCreate')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap gap-3">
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
          onPick={(list) => onChange([...files, ...takeImages(list, MAX_IMAGES - files.length, t)])}
        />
      </CardContent>
    </Card>
  )
}

function ProductForm({ product }: { product?: Product }) {
  const navigate = useNavigate()
  const can = useCan()
  const t = useT()
  const save = useSaveProductMutation()
  const archive = useArchiveProductMutation()
  const uploadImages = useUploadProductImagesMutation()
  const [newImages, setNewImages] = useState<File[]>([])
  const [confirmArchive, setConfirmArchive] = useState(false)
  const categories = useCatalogList('categories')
  const brands = useCatalogList('brands')
  const units = useCatalogList('units')
  const taxRates = useCatalogList('taxRates')
  const tree = useMemo(() => flattenCategoryTree(categories.data ?? []), [categories.data])

  const form = useForm<ProductFormValues>({ resolver: zodResolver(productFormSchema), defaultValues: toFormValues(product) })
  const { errors, isDirty } = form.formState
  const [type, trackStock] = useWatch({ control: form.control, name: ['type', 'track_stock'] })

  // Active records, plus whatever the product already references (even if since deactivated).
  const activeOr = <T extends { id: string; is_active: boolean }>(rows: T[] | undefined, current: string | null | undefined) =>
    (rows ?? []).filter((r) => r.is_active || r.id === current)

  const onSubmit = form.handleSubmit((values) =>
    save.mutate(
      { id: product?.id, input: toProductInput(values, product) },
      {
        onSuccess: (saved) => {
          toast.success(t(product ? 'products.editor.saved' : 'products.editor.created', { name: saved.name }))
          // Server-assigned SKUs and canonical spellings become the new baseline.
          form.reset(toFormValues(saved))
          if (product) return
          const open = () => navigate(`/products/${saved.id}`, { replace: true })
          if (!newImages.length) return open()
          // The product exists now; a picture that fails can be added again on its page.
          uploadImages.mutate(
            { productId: saved.id, files: newImages },
            { onError: (err) => toast.error(errorMessage(err)), onSettled: open },
          )
        },
        onError: (error) => handleFormError(error, form.setError, FIELDS, { nested: true }),
      },
    ),
  )

  return (
    <form onSubmit={onSubmit} noValidate className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button asChild variant="ghost" size="icon" aria-label={t('products.editor.back')}>
            <Link to="/products"><ArrowLeftIcon /></Link>
          </Button>
          <h1 className="font-heading text-2xl font-semibold tracking-tight">{product ? product.name : t('products.new')}</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          {product && can('products.view') && (
            <Button asChild variant="outline">
              <Link to={`/products/labels?variant_ids=${product.variants.map((v) => v.id).join(',')}`}><TagIcon data-icon="inline-start" /> {t('products.printLabels')}</Link>
            </Button>
          )}
          {product && (
            <Button type="button" variant="outline" onClick={() => setConfirmArchive(true)}>
              <ArchiveIcon data-icon="inline-start" /> {t('products.editor.archive')}
            </Button>
          )}
          <Button type="submit" disabled={save.isPending || uploadImages.isPending || (!!product && !isDirty)}>
            {(save.isPending || uploadImages.isPending) && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            {product ? t('products.editor.saveDetails') : t('products.editor.create')}
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader><CardTitle>{t('products.editor.details')}</CardTitle></CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <FormField label={t('products.form.name')} error={errors.name?.message} className="sm:col-span-2">
            <Input autoFocus={!product} {...form.register('name')} />
          </FormField>
          <FormField label={t('products.form.description')} error={errors.description?.message} className="sm:col-span-2">
            <Textarea rows={2} {...form.register('description')} />
          </FormField>
          <FormField label={t('products.form.type')} error={errors.type?.message}>
            <Controller control={form.control} name="type" render={({ field }) => (
              <Select value={field.value} onValueChange={field.onChange}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="standard">{t('products.form.typeStandard')}</SelectItem>
                  <SelectItem value="service">{t('products.form.typeService')}</SelectItem>
                </SelectContent>
              </Select>
            )} />
          </FormField>
          <FormField label={t('products.form.unit')} error={errors.unit_id?.message}>
            <Controller control={form.control} name="unit_id" render={({ field }) => (
              <Select value={field.value || undefined} onValueChange={field.onChange}>
                <SelectTrigger className="w-full"><SelectValue placeholder={t('products.form.unitPlaceholder')} /></SelectTrigger>
                <SelectContent>
                  {activeOr(units.data, product?.unit?.id).map((u) => <SelectItem key={u.id} value={u.id}>{u.name} ({u.code})</SelectItem>)}
                </SelectContent>
              </Select>
            )} />
          </FormField>
          <Controller control={form.control} name="category_id" render={({ field: main }) => (
            <Controller control={form.control} name="extra_category_ids" render={({ field: extra }) => (
              <FormField label={t('products.form.category')} error={errors.category_id?.message ?? firstMessage(errors.extra_category_ids)} hint={t('products.form.categoryHint')}>
                <CategoryField
                  value={main.value === null ? [] : [main.value, ...extra.value]}
                  onChange={([first = null, ...rest]) => {
                    main.onChange(first)
                    extra.onChange(rest)
                  }}
                  options={tree.filter((c) => c.is_active || c.id === product?.category?.id || product?.extra_categories?.some((e) => e.id === c.id))}
                />
              </FormField>
            )} />
          )} />
          <FormField label={t('products.form.brand')} error={errors.brand_id?.message}>
            <Controller control={form.control} name="brand_id" render={({ field }) => (
              <NullableSelect value={field.value} onChange={field.onChange} placeholder={t('products.form.noBrand')}
                options={activeOr(brands.data, product?.brand?.id).map((b) => ({ value: b.id, label: b.name }))} />
            )} />
          </FormField>
          <FormField label={t('products.form.tax')} error={errors.tax_rate_id?.message}>
            <Controller control={form.control} name="tax_rate_id" render={({ field }) => (
              <NullableSelect value={field.value} onChange={field.onChange} placeholder={t('products.form.taxExempt')}
                options={activeOr(taxRates.data, product?.tax_rate?.id).map((r) => ({ value: r.id, label: `${r.name} (${trimDecimal(r.rate)} %)` }))} />
            )} />
          </FormField>
          <FormField label={t('products.form.maxDiscount')} error={errors.max_discount_percent?.message} hint={t('products.form.maxDiscountHint')}>
            <Input inputMode="decimal" {...form.register('max_discount_percent')} />
          </FormField>
          <Controller control={form.control} name="is_active" render={({ field }) => (
            <SwitchRow id="product-active" label={t('products.form.active')} hint={t('products.form.activeHint')} checked={field.value} onChange={field.onChange} />
          )} />
          {/* POS1a: open price. */}
          <Controller control={form.control} name="open_price" render={({ field }) => (
            <SwitchRow
              id="product-open-price"
              label={t('products.form.openPrice')}
              hint={t('products.form.openPriceHint')}
              checked={field.value}
              onChange={field.onChange}
            />
          )} />
        </CardContent>
      </Card>

      {type === 'standard' && (
        <Card>
          <CardHeader>
            <CardTitle>{t('products.tracking.title')}</CardTitle>
            <CardDescription>{t('products.tracking.description')}</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 sm:grid-cols-3">
            <Controller control={form.control} name="track_stock" render={({ field }) => (
              <SwitchRow id="track-stock" label={t('products.tracking.stock')} checked={field.value} onChange={field.onChange} />
            )} />
            <Controller control={form.control} name="track_batches" render={({ field }) => (
              <SwitchRow id="track-batches" label={t('products.tracking.batches')} checked={field.value} onChange={field.onChange} disabled={!trackStock} />
            )} />
            <Controller control={form.control} name="track_serials" render={({ field }) => (
              <SwitchRow id="track-serials" label={t('products.tracking.serials')} checked={field.value} onChange={field.onChange} disabled={!trackStock} />
            )} />
            {errors.track_stock?.message && <p className="text-sm text-destructive sm:col-span-3">{errors.track_stock.message}</p>}
          </CardContent>
        </Card>
      )}

      {!product && <NewImagesCard files={newImages} onChange={setNewImages} disabled={save.isPending || uploadImages.isPending} />}

      {!product && (
        <Card>
          <CardHeader>
            <CardTitle>{t('products.price.title')}</CardTitle>
            <CardDescription>{t('products.price.description')}</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <div className="grid min-w-3xl grid-cols-[repeat(6,minmax(0,1fr))_minmax(0,1.6fr)_3rem] items-start gap-2 text-xs font-medium text-muted-foreground">
                <span>{t('products.price.sku')}</span><span>{t('products.price.cost')}</span><span>{t('products.price.selling')}</span><span>{t('products.price.wholesale')}</span><span>{t('products.price.reorderAt')}</span><span>{t('products.price.weight')}</span><span>{t('products.price.barcodes')}</span><span>{t('products.price.active')}</span>
              </div>
              <div className="grid min-w-3xl grid-cols-[repeat(6,minmax(0,1fr))_minmax(0,1.6fr)_3rem] items-start gap-2 border-t py-2">
                <VariantFields index={0} register={form.register} control={form.control} errors={errors} />
              </div>
            </div>
          </CardContent>
        </Card>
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
                navigate('/products', { replace: true })
              },
              onError: (e) => toast.error(errorMessage(e)),
            })
          }
        />
      )}
    </form>
  )
}

export function ProductEditorPage() {
  const { productId } = useParams()
  const can = useCan()
  const t = useT()
  const { data, error, isPending, refetch } = useProductQuery(productId)

  if (!productId) return <ProductForm key="new" />
  if (isPending) return <LoadingState rows={8} label={t('products.loadingOne')} />
  // Only without data: a failed background refetch keeps the open form (and what was typed).
  if (!data) return <ErrorState error={error} onRetry={() => refetch()} />

  // Remount per product so the form's defaults always belong to the product shown.
  return (
    <div className="flex flex-col gap-6">
      <ProductForm key={data.id} product={data} />
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
        <VariantGrid key={data.id} product={data} />
        <ImagesCard product={data} />
        {!!data.options?.length && data.images.length > 0 && (
          // Remount when the options or photos change so every value and photo is listed.
          <OptionPhotosCard key={`${JSON.stringify(data.options)}|${data.images.map((i) => i.id).join(',')}`} product={data} />
        )}
        {can('online_catalog.view') && <BackInStockCard productId={data.id} />}
      </div>
      <VariantSupplySection product={data} />
      <VariantLocationsSection key={`loc-${data.id}`} product={data} />
      <KitComponentsCard key={`kit-${data.id}`} product={data} />
      {can('online_catalog.view') && (
        <div className="mx-auto w-full max-w-5xl">
          <OnlineListingSection productId={data.id} />
        </div>
      )}
    </div>
  )
}
