import { useState, type ReactNode } from 'react'
import { Controller, useForm, useWatch, type UseFormReturn } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { ExternalLinkIcon, Loader2Icon, PencilIcon } from 'lucide-react'
import { toast } from 'sonner'
import { FormField } from '@/components/common/form-field'
import { PageFields, PageItem, PagePart } from '@/components/common/page-part'
import { isOpenForDesign } from '@/components/common/page-window-designs'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { useCan } from '@/features/auth/use-auth'
import { RichTextEditor } from '@/features/content/components/rich-text-editor'
import { MediaField } from '@/features/media/components/media-picker'
import {
  useBrandListingQuery,
  useCategoryListingQuery,
  useSaveBrandListingMutation,
  useSaveCategoryListingMutation,
  useWebBrandsQuery,
  useWebCategoriesQuery,
  type BrandListingResponse,
  type CategoryListingResponse,
  type WebBrandRow,
  type WebCategoryRow,
} from '@/features/online-catalog/api'
import { ListingAiWriter, type AiTarget } from '@/features/online-catalog/components/listing-ai-writer'
import { counter, SEO_DESCRIPTION_MAX, SEO_TITLE_MAX } from '@/features/online-catalog/listing-form'
import {
  BRAND_DESCRIPTION_MAX,
  brandListingSchema,
  TERM_NAME_MAX,
  categoryListingSchema,
  toBrandInput,
  toBrandValues,
  toCategoryInput,
  toCategoryValues,
  webStatus,
  type BrandListingValues,
  type CategoryListingValues,
} from '@/features/online-catalog/taxonomy-form'
import { StorefrontHeader } from '@/features/storefront/components/storefront-header'
import { BanglaTranslations } from '@/features/translations/components/bangla-translations'
import { handleTranslatedFormError, rhfBnErrors } from '@/features/translations/translations'
import { translate, useT } from '@/i18n/use-i18n'
import { rich } from '@/lib/i18n/rich'

type Row = { id: string; name: string; is_active: boolean; listing: WebCategoryRow['listing']; depth?: number }

/** Shared fields of both listing forms. */
type CommonValues = { is_visible: boolean; slug: string; seo_title: string; seo_description: string }

/**
 * The inputs both listing forms have, each a piece of its own so that a design of the window can
 * give it another place (U5b): `id` and `name` say which input of the form it is, as on a
 * `PageItem` and a `FormField`.
 */
type Common = { form: UseFormReturn<CommonValues> }

/** Narrowed view of either form for the shared inputs (same names in both schemas). */
const common = <T extends CommonValues>(form: UseFormReturn<T>) => form as unknown as UseFormReturn<CommonValues>

function VisibleField({ form }: Common & { id: 'is_visible' }) {
  const t = useT()
  return (
    <PageItem id="is_visible">
      {(words, help) => (
        <div className="flex items-center justify-between gap-3 rounded-md border p-3">
          <div>
            <Label htmlFor="listing-visible">{words(t('onlineCatalog.web.visibleLabel'))}</Label>
            <p className="text-xs text-muted-foreground">{help(t('onlineCatalog.web.visibleHint'))}</p>
          </div>
          <Controller control={form.control} name="is_visible" render={({ field }) => <Switch id="listing-visible" checked={field.value} onCheckedChange={field.onChange} />} />
        </div>
      )}
    </PageItem>
  )
}
VisibleField.itemProp = 'id'

function SlugField({ form, base, fallbackSlug }: Common & { name: 'slug'; base: string; fallbackSlug: string }) {
  const t = useT()
  const slug = useWatch({ control: form.control, name: 'slug' })
  return (
    <FormField name="slug" label={t('onlineCatalog.listing.webAddress')} error={form.formState.errors.slug?.message} hint={rich(t('onlineCatalog.web.addressHint'), { path: <span className="font-mono break-all">{base}/{slug || fallbackSlug || t('onlineCatalog.listing.yourAddress')}</span> })}>
      <Input maxLength={120} spellCheck={false} autoCapitalize="none" {...form.register('slug', { setValueAs: (v: string) => v.trim().toLowerCase() })} />
    </FormField>
  )
}
SlugField.itemProp = 'name'

function SeoTitleField({ form }: Common & { name: 'seo_title' }) {
  const t = useT()
  const seoTitle = useWatch({ control: form.control, name: 'seo_title' })
  return (
    <FormField name="seo_title" label={t('onlineCatalog.listing.seoTitle')} error={form.formState.errors.seo_title?.message} hint={counter(seoTitle, SEO_TITLE_MAX)}>
      <Input maxLength={SEO_TITLE_MAX} {...form.register('seo_title')} />
    </FormField>
  )
}
SeoTitleField.itemProp = 'name'

function SeoDescriptionField({ form }: Common & { name: 'seo_description' }) {
  const t = useT()
  const seoDescription = useWatch({ control: form.control, name: 'seo_description' })
  return (
    <FormField name="seo_description" label={t('onlineCatalog.listing.metaDescription')} error={form.formState.errors.seo_description?.message} hint={counter(seoDescription, SEO_DESCRIPTION_MAX)}>
      <Textarea rows={2} maxLength={SEO_DESCRIPTION_MAX} {...form.register('seo_description')} />
    </FormField>
  )
}
SeoDescriptionField.itemProp = 'name'

function DialogShell({ title, description, formId, pending, onClose, children }: { title: string; description: string; formId: string; pending: boolean; onClose: () => void; children: ReactNode }) {
  const t = useT()
  return (
    <>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </DialogHeader>
      {children}
      <DialogFooter>
        <PageItem id="cancel">{(words) => <Button type="button" variant="outline" onClick={onClose}>{words(t('onlineCatalog.cancel'))}</Button>}</PageItem>
        <PageItem id="submit">
          <Button type="submit" form={formId} disabled={pending}>
            {pending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            {t('onlineCatalog.web.saveListing')}
          </Button>
        </PageItem>
      </DialogFooter>
    </>
  )
}

/** AI2a: the texts "Write with AI" can fill on the category and brand forms (labels in the current language). */
const seoTargets = (): AiTarget[] => [
  { field: 'seo_title', label: translate('onlineCatalog.listing.seoTitle'), path: 'seo_title', bnPath: 'translations.bn.seo_title', max: SEO_TITLE_MAX },
  { field: 'seo_description', label: translate('onlineCatalog.listing.metaDescription'), path: 'seo_description', bnPath: 'translations.bn.seo_description', max: SEO_DESCRIPTION_MAX },
]
const categoryAiTargets = (): AiTarget[] => [
  { field: 'description', label: translate('onlineCatalog.web.description'), path: 'description_html', bnPath: 'translations.bn.description_html', html: true },
  ...seoTargets(),
]
const brandAiTargets = (): AiTarget[] => [
  { field: 'description', label: translate('onlineCatalog.web.description'), path: 'description', bnPath: 'translations.bn.description', max: BRAND_DESCRIPTION_MAX },
  ...seoTargets(),
]

const CATEGORY_FIELDS = ['is_visible', 'slug', 'image_media_id', 'banner_media_id', 'description_html', 'seo_title', 'seo_description', 'translations'] as const

function CategoryForm({ data, onClose }: { data: CategoryListingResponse; onClose: () => void }) {
  const t = useT()
  const save = useSaveCategoryListingMutation()
  const form = useForm<CategoryListingValues>({ resolver: zodResolver(categoryListingSchema), defaultValues: toCategoryValues(data) })
  const { errors } = form.formState
  const [descriptionHtml, seoTitle, seoDescription] = useWatch({ control: form.control, name: ['description_html', 'seo_title', 'seo_description'] })
  const [bnKey, setBnKey] = useState(0)

  const submit = form.handleSubmit((values) =>
    save.mutate(
      { id: data.category.id, input: toCategoryInput(values, data.listing.translations) },
      {
        onSuccess: () => {
          toast.success(t('onlineCatalog.web.saved', { name: data.category.name }))
          onClose()
        },
        onError: (error) => handleTranslatedFormError(error, form.setError, CATEGORY_FIELDS),
      },
    ),
  )

  return (
    <DialogShell title={t('onlineCatalog.web.listingTitle', { name: data.category.name })} description={t('onlineCatalog.web.categoryPage')} formId="category-listing-form" pending={save.isPending} onClose={onClose}>
      <PagePart id="form">
        <PageFields as="form" id="category-listing-form" noValidate onSubmit={submit} className="flex flex-col gap-4">
          <VisibleField id="is_visible" form={common(form)} />
          <SlugField name="slug" form={common(form)} base="/category" fallbackSlug={data.listing.slug} />
          <PageFields className="grid gap-4 sm:grid-cols-2">
            <PageItem id="image_media_id">
              {(words) => (
                <div className="flex flex-col gap-1.5">
                  <Label>{words(t('onlineCatalog.web.image'))}</Label>
                  <Controller control={form.control} name="image_media_id" render={({ field }) => <MediaField value={field.value} onChange={field.onChange} title={t('onlineCatalog.web.categoryImage')} />} />
                  {errors.image_media_id?.message && <p className="text-sm text-destructive">{errors.image_media_id.message}</p>}
                </div>
              )}
            </PageItem>
            <PageItem id="banner_media_id">
              {(words) => (
                <div className="flex flex-col gap-1.5">
                  <Label>{words(t('onlineCatalog.web.banner'))}</Label>
                  <Controller control={form.control} name="banner_media_id" render={({ field }) => <MediaField value={field.value} onChange={field.onChange} title={t('onlineCatalog.web.categoryBanner')} />} />
                  {errors.banner_media_id?.message && <p className="text-sm text-destructive">{errors.banner_media_id.message}</p>}
                </div>
              )}
            </PageItem>
          </PageFields>
          <PageItem id="ai_writer">
            <ListingAiWriter subject="category" id={data.category.id} form={form} targets={categoryAiTargets()} onApplied={(langs) => langs.includes('bn') && setBnKey((k) => k + 1)} />
          </PageItem>
          <PageItem id="description_html">
            {(words) => (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="category-description">{words(t('onlineCatalog.web.description'))}</Label>
                <Controller control={form.control} name="description_html" render={({ field }) => (
                  <RichTextEditor id="category-description" label={t('onlineCatalog.web.categoryDescription')} value={field.value} onChange={field.onChange} invalid={!!errors.description_html} />
                )} />
                {errors.description_html?.message && <p className="text-sm text-destructive">{errors.description_html.message}</p>}
              </div>
            )}
          </PageItem>
          <SeoTitleField name="seo_title" form={common(form)} />
          <SeoDescriptionField name="seo_description" form={common(form)} />
          <PageItem id="translations">
            <Controller key={bnKey} control={form.control} name="translations.bn" render={({ field }) => (
              <BanglaTranslations
                fields={[
                  { name: 'name', label: t('onlineCatalog.web.categoryName'), base: data.category.name, max: TERM_NAME_MAX },
                  { name: 'description_html', label: t('onlineCatalog.web.description'), base: descriptionHtml, kind: 'rich' },
                  { name: 'seo_title', label: t('onlineCatalog.listing.seoTitle'), base: seoTitle, max: SEO_TITLE_MAX },
                  { name: 'seo_description', label: t('onlineCatalog.listing.metaDescription'), base: seoDescription, kind: 'textarea', max: SEO_DESCRIPTION_MAX },
                ]}
                value={field.value}
                onChange={field.onChange}
                errors={rhfBnErrors(errors.translations)}
              />
            )} />
          </PageItem>
        </PageFields>
      </PagePart>
    </DialogShell>
  )
}

const BRAND_FIELDS = ['is_visible', 'slug', 'logo_media_id', 'description', 'seo_title', 'seo_description', 'translations'] as const

function BrandForm({ data, onClose }: { data: BrandListingResponse; onClose: () => void }) {
  const t = useT()
  const save = useSaveBrandListingMutation()
  const form = useForm<BrandListingValues>({ resolver: zodResolver(brandListingSchema), defaultValues: toBrandValues(data) })
  const { errors } = form.formState
  const [description, seoTitle, seoDescription] = useWatch({ control: form.control, name: ['description', 'seo_title', 'seo_description'] })
  const [bnKey, setBnKey] = useState(0)

  const submit = form.handleSubmit((values) =>
    save.mutate(
      { id: data.brand.id, input: toBrandInput(values, data.listing.translations) },
      {
        onSuccess: () => {
          toast.success(t('onlineCatalog.web.saved', { name: data.brand.name }))
          onClose()
        },
        onError: (error) => handleTranslatedFormError(error, form.setError, BRAND_FIELDS),
      },
    ),
  )

  return (
    <DialogShell title={t('onlineCatalog.web.listingTitle', { name: data.brand.name })} description={t('onlineCatalog.web.brandPage')} formId="brand-listing-form" pending={save.isPending} onClose={onClose}>
      <PagePart id="form">
        <PageFields as="form" id="brand-listing-form" noValidate onSubmit={submit} className="flex flex-col gap-4">
          <VisibleField id="is_visible" form={common(form)} />
          <SlugField name="slug" form={common(form)} base="/brand" fallbackSlug={data.listing.slug} />
          <PageItem id="logo_media_id">
            {(words) => (
              <div className="flex flex-col gap-1.5">
                <Label>{words(t('onlineCatalog.web.logo'))}</Label>
                <Controller control={form.control} name="logo_media_id" render={({ field }) => <MediaField value={field.value} onChange={field.onChange} title={t('onlineCatalog.web.brandLogo')} />} />
                {errors.logo_media_id?.message && <p className="text-sm text-destructive">{errors.logo_media_id.message}</p>}
              </div>
            )}
          </PageItem>
          <PageItem id="ai_writer">
            <ListingAiWriter subject="brand" id={data.brand.id} form={form} targets={brandAiTargets()} onApplied={(langs) => langs.includes('bn') && setBnKey((k) => k + 1)} />
          </PageItem>
          <FormField name="description" label={t('onlineCatalog.web.description')} error={errors.description?.message} hint={counter(description, BRAND_DESCRIPTION_MAX)}>
            <Textarea rows={3} maxLength={BRAND_DESCRIPTION_MAX} {...form.register('description')} />
          </FormField>
          <SeoTitleField name="seo_title" form={common(form)} />
          <SeoDescriptionField name="seo_description" form={common(form)} />
          <PageItem id="translations">
            <Controller key={bnKey} control={form.control} name="translations.bn" render={({ field }) => (
              <BanglaTranslations
                fields={[
                  { name: 'name', label: t('onlineCatalog.web.brandName'), base: data.brand.name, max: TERM_NAME_MAX },
                  { name: 'description', label: t('onlineCatalog.web.description'), base: description, kind: 'textarea', rows: 3, max: BRAND_DESCRIPTION_MAX },
                  { name: 'seo_title', label: t('onlineCatalog.listing.seoTitle'), base: seoTitle, max: SEO_TITLE_MAX },
                  { name: 'seo_description', label: t('onlineCatalog.listing.metaDescription'), base: seoDescription, kind: 'textarea', max: SEO_DESCRIPTION_MAX },
                ]}
                value={field.value}
                onChange={field.onChange}
                errors={rhfBnErrors(errors.translations)}
              />
            )} />
          </PageItem>
        </PageFields>
      </PagePart>
    </DialogShell>
  )
}

function LoadedDialog<T>({ query, children }: { query: { isPending: boolean; error: unknown; data: T | undefined; refetch: () => unknown }; children: (data: T) => ReactNode }) {
  if (query.isPending) return <LoadingState rows={4} label={translate('onlineCatalog.web.loadingListing')} />
  if (query.error || query.data === undefined) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />
  return <>{children(query.data)}</>
}

function CategoryDialog({ id, onClose }: { id: string | null; onClose: () => void }) {
  const query = useCategoryListingQuery(id)
  return (
    <Dialog window="window.storefront.category" open={id !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl" onInteractOutside={(e) => e.preventDefault()}>
        {id !== null && <LoadedDialog query={query}>{(data) => <CategoryForm key={data.category.id} data={data} onClose={onClose} />}</LoadedDialog>}
      </DialogContent>
    </Dialog>
  )
}

function BrandDialog({ id, onClose }: { id: string | null; onClose: () => void }) {
  const query = useBrandListingQuery(id)
  return (
    <Dialog window="window.storefront.brand" open={id !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl" onInteractOutside={(e) => e.preventDefault()}>
        {id !== null && <LoadedDialog query={query}>{(data) => <BrandForm key={data.brand.id} data={data} onClose={onClose} />}</LoadedDialog>}
      </DialogContent>
    </Dialog>
  )
}

function ListingTable({ rows, base, canManage, onEdit, noun }: { rows: Row[]; base: string; canManage: boolean; onEdit: (row: Row) => void; noun: 'category' | 'brand' }) {
  const t = useT()
  return (
    <div className="overflow-x-auto rounded-md border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead column="name">{t('onlineCatalog.web.col.name')}</TableHead>
            <TableHead column="address" className="hidden sm:table-cell">{t('onlineCatalog.web.col.address')}</TableHead>
            <TableHead column="on_store">{t('onlineCatalog.web.col.onStore')}</TableHead>
            {canManage && <TableHead column="actions" className="w-16"><span className="sr-only">{t('onlineCatalog.web.col.actions')}</span></TableHead>}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => {
            const status = webStatus(row)
            const path = row.listing ? `${base}/${row.listing.slug}` : null
            return (
              <TableRow key={row.id}>
                <TableCell column="name">
                  <span style={{ paddingLeft: `${(row.depth ?? 0) * 1.25}rem` }} className="font-medium">{(row.depth ?? 0) > 0 && '└ '}{row.name}</span>
                </TableCell>
                <TableCell column="address" className="hidden font-mono text-xs text-muted-foreground sm:table-cell">
                  {path && status.visible ? (
                    <a href={path} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline-offset-4 hover:underline">{path} <ExternalLinkIcon className="size-3" aria-hidden /></a>
                  ) : (path ?? '—')}
                </TableCell>
                <TableCell column="on_store"><Badge variant={status.variant}>{status.label}</Badge></TableCell>
                {canManage && (
                  <TableCell column="actions" className="text-right">
                    <Button variant="ghost" size="icon-sm" aria-label={t('onlineCatalog.web.editListingOf', { name: row.name })} title={t(noun === 'category' ? 'onlineCatalog.web.editCategory' : 'onlineCatalog.web.editBrand')} onClick={() => onEdit(row)}><PencilIcon /></Button>
                  </TableCell>
                )}
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </div>
  )
}

export function WebCategoriesPage() {
  const t = useT()
  const can = useCan()
  const canManage = can('online_catalog.manage')
  const rows = useWebCategoriesQuery()
  const [editing, setEditing] = useState<string | null>(null)

  return (
    <div className="flex flex-col gap-6">
      <StorefrontHeader />
      <PagePart id="table">
        <Card>
          <CardHeader>
            <PageItem id="heading">{(words) => <CardTitle>{words(t('onlineCatalog.web.categoriesTitle'))}</CardTitle>}</PageItem>
            <PageItem id="note">{(words) => <CardDescription>{words(t('onlineCatalog.web.categoriesText'))}</CardDescription>}</PageItem>
          </CardHeader>
          <CardContent>
            {rows.isPending ? (
              <LoadingState rows={4} label={t('onlineCatalog.web.loadingCategories')} />
            ) : rows.error ? (
              <ErrorState error={rows.error} onRetry={() => rows.refetch()} />
            ) : rows.data.length === 0 ? (
              <EmptyState title={t('onlineCatalog.web.noCategories')} description={t('onlineCatalog.web.noCategoriesHint')} />
            ) : (
              <ListingTable rows={rows.data} base="/category" canManage={canManage} onEdit={(r) => setEditing(r.id)} noun="category" />
            )}
          </CardContent>
        </Card>
      </PagePart>
      <CategoryDialog id={editing ?? (isOpenForDesign('window.storefront.category') ? (rows.data?.[0]?.id ?? null) : null)} onClose={() => setEditing(null)} />
    </div>
  )
}

export function WebBrandsPage() {
  const t = useT()
  const can = useCan()
  const canManage = can('online_catalog.manage')
  const rows = useWebBrandsQuery()
  const [editing, setEditing] = useState<string | null>(null)

  return (
    <div className="flex flex-col gap-6">
      <StorefrontHeader />
      <PagePart id="table">
        <Card>
          <CardHeader>
            <PageItem id="heading">{(words) => <CardTitle>{words(t('onlineCatalog.web.brandsTitle'))}</CardTitle>}</PageItem>
            <PageItem id="note">{(words) => <CardDescription>{words(t('onlineCatalog.web.brandsText'))}</CardDescription>}</PageItem>
          </CardHeader>
          <CardContent>
            {rows.isPending ? (
              <LoadingState rows={4} label={t('onlineCatalog.web.loadingBrands')} />
            ) : rows.error ? (
              <ErrorState error={rows.error} onRetry={() => rows.refetch()} />
            ) : rows.data.length === 0 ? (
              <EmptyState title={t('onlineCatalog.web.noBrands')} description={t('onlineCatalog.web.noBrandsHint')} />
            ) : (
              <ListingTable rows={rows.data satisfies WebBrandRow[]} base="/brand" canManage={canManage} onEdit={(r) => setEditing(r.id)} noun="brand" />
            )}
          </CardContent>
        </Card>
      </PagePart>
      <BrandDialog id={editing ?? (isOpenForDesign('window.storefront.brand') ? (rows.data?.[0]?.id ?? null) : null)} onClose={() => setEditing(null)} />
    </div>
  )
}
