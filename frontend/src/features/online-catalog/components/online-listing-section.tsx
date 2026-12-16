import { useEffect, useId, useState } from 'react'
import { Controller, useFieldArray, useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { ArrowDownIcon, ArrowUpIcon, ExternalLinkIcon, Loader2Icon, PlusIcon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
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
import { RichTextEditor } from '@/features/content/components/rich-text-editor'
import { useProductListingQuery, useSaveProductListingMutation, type ProductListingResponse } from '@/features/online-catalog/api'
import { ListingAiWriter, type AiTarget } from '@/features/online-catalog/components/listing-ai-writer'
import { ListingBadgesField } from '@/features/online-catalog/components/listing-badges-field'
import { ProductPicker } from '@/features/online-catalog/components/ordered-picker'
import { ProductVideoField } from '@/features/online-catalog/components/product-video-field'
import {
  applyListingError,
  counter,
  listingFormSchema,
  listingState,
  PRODUCT_NAME_MAX,
  MAX_RELATED,
  MAX_SPECIFICATIONS,
  SEO_DESCRIPTION_MAX,
  SEO_TITLE_MAX,
  SHORT_DESCRIPTION_MAX,
  toListingFormValues,
  toListingInput,
  type ListingFormValues,
} from '@/features/online-catalog/listing-form'
import { useSizeGuidesQuery } from '@/features/storefront/size-guides'
import { BanglaTranslations } from '@/features/translations/components/bangla-translations'
import { rhfBnErrors } from '@/features/translations/translations'
import { translate, useI18n, useT } from '@/i18n/use-i18n'
import { rich } from '@/lib/i18n/rich'

const NO_IMAGE = '__none__'
const FROM_CATEGORY = '__category__'

/** P1a: the product's size guide, or the one its category gives it. */
function SizeGuideSelect({ id, value, onChange, inherited, disabled }: { id: string; value: string | null; onChange: (id: string | null) => void; inherited: { name: string } | null | undefined; disabled: boolean }) {
  const t = useT()
  const guides = useSizeGuidesQuery()
  const list = guides.data ?? []
  return (
    <Select value={value ?? FROM_CATEGORY} onValueChange={(v) => onChange(v === FROM_CATEGORY ? null : v)} disabled={disabled}>
      <SelectTrigger id={id} className="w-full sm:w-80"><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value={FROM_CATEGORY}>{inherited ? t('onlineCatalog.listing.fromCategory', { name: inherited.name }) : t('onlineCatalog.listing.fromCategoryNone')}</SelectItem>
        {list.map((g) => <SelectItem key={g.id} value={g.id}>{g.name}</SelectItem>)}
        {value && !list.some((g) => g.id === value) && <SelectItem value={value}>{guides.isPending ? t('onlineCatalog.loading') : t('onlineCatalog.listing.currentGuide')}</SelectItem>}
      </SelectContent>
    </Select>
  )
}

function SwitchRow({ id, label, hint, checked, onChange, disabled, error }: { id: string; label: string; hint?: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; error?: string }) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-3 rounded-md border p-3">
        <div>
          <Label htmlFor={id}>{label}</Label>
          {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
        </div>
        <Switch id={id} checked={checked} onCheckedChange={onChange} disabled={disabled} aria-invalid={error ? true : undefined} />
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  )
}

function Heading({ children }: { children: string }) {
  return <h3 className="text-sm font-semibold tracking-tight">{children}</h3>
}

/** AI2a: the texts "Write with AI" can fill, with their form paths (English and Bangla); labels in the current language. */
const aiTargets = (): readonly AiTarget[] => [
  { field: 'short_description', label: translate('onlineCatalog.listing.shortDescription'), path: 'short_description', bnPath: 'translations.bn.short_description', max: SHORT_DESCRIPTION_MAX },
  { field: 'description', label: translate('onlineCatalog.listing.webDescription'), path: 'description_html', bnPath: 'translations.bn.description_html', html: true },
  { field: 'seo_title', label: translate('onlineCatalog.listing.seoTitle'), path: 'seo_title', bnPath: 'translations.bn.seo_title', max: SEO_TITLE_MAX },
  { field: 'seo_description', label: translate('onlineCatalog.listing.metaDescription'), path: 'seo_description', bnPath: 'translations.bn.seo_description', max: SEO_DESCRIPTION_MAX },
]

function ListingForm({ productId, data, canManage, onDirtyChange }: { productId: string; data: ProductListingResponse; canManage: boolean; onDirtyChange?: (dirty: boolean) => void }) {
  const { t, money } = useI18n()
  const save = useSaveProductListingMutation(productId)
  const ids = useId()
  const AI_TARGETS = aiTargets()
  const form = useForm<ListingFormValues>({ resolver: zodResolver(listingFormSchema), defaultValues: toListingFormValues(data) })
  const { errors, isDirty } = form.formState
  useEffect(() => onDirtyChange?.(isDirty), [isDirty, onDirtyChange])
  const specs = useFieldArray({ control: form.control, name: 'specifications' })
  const [slug, shortDescription, seoTitle, seoDescription, isPublished, descriptionHtml] = useWatch({
    control: form.control,
    name: ['slug', 'short_description', 'seo_title', 'seo_description', 'is_published', 'description_html'],
  })
  const { product, listing } = data
  const state = listingState(listing.state)
  const variantIds = product.variants.map((v) => v.id)
  const disabled = !canManage
  // Remounting the Bangla section after AI filled Bangla texts opens it, so they can be checked.
  const [bnKey, setBnKey] = useState(0)
  const onAiApplied = (languages: string[]) => {
    if (languages.includes('bn')) setBnKey((k) => k + 1)
  }

  const onSubmit = form.handleSubmit((values) =>
    save.mutate(toListingInput(values, { bn: form.formState.defaultValues?.translations?.bn }), {
      onSuccess: (saved) => {
        toast.success(t('onlineCatalog.listing.saved'))
        // The server's slug and state become the new baseline; related lists were saved as shown.
        form.reset({ ...toListingFormValues(saved), related: values.related, frequently_bought: values.frequently_bought })
      },
      onError: (error) => applyListingError(error, form.setError, variantIds),
    }),
  )

  return (
    <Card id="online-store" aria-labelledby={`${ids}-title`}>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1.5">
          <CardTitle id={`${ids}-title`} className="flex flex-wrap items-center gap-2">
            {t('onlineCatalog.listing.onlineStore')} <Badge variant={state.variant}>{state.label}</Badge>
          </CardTitle>
          <CardDescription>{t('onlineCatalog.listing.description')}</CardDescription>
        </div>
        {listing.state === 'live' && (
          <Button asChild variant="outline" size="sm">
            <a href={data.url} target="_blank" rel="noreferrer"><ExternalLinkIcon data-icon="inline-start" /> {t('onlineCatalog.listing.viewOnStore')}</a>
          </Button>
        )}
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6" aria-label={t('onlineCatalog.listing.formLabel')}>
          <fieldset disabled={disabled} className="flex min-w-0 flex-col gap-6">
            <section className="flex flex-col gap-3">
              <Heading>{t('onlineCatalog.listing.publishing')}</Heading>
              {!product.is_active && <p className="text-sm text-muted-foreground">{t('onlineCatalog.listing.inactiveProduct')}</p>}
              <div className="grid gap-3 sm:grid-cols-2">
                <Controller control={form.control} name="is_published" render={({ field }) => (
                  <SwitchRow id={`${ids}-published`} label={t('onlineCatalog.listing.published')} hint={t('onlineCatalog.listing.publishedHint')} checked={field.value} onChange={field.onChange} disabled={disabled} error={errors.is_published?.message} />
                )} />
                <Controller control={form.control} name="is_featured" render={({ field }) => (
                  <SwitchRow id={`${ids}-featured`} label={t('onlineCatalog.listing.featured')} hint={t('onlineCatalog.listing.featuredHint')} checked={field.value} onChange={field.onChange} disabled={disabled} />
                )} />
              </div>
              {isPublished && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <FormField label={t('onlineCatalog.listing.publishFrom')} error={errors.published_at?.message} hint={t('onlineCatalog.listing.publishFromHint')}>
                    <Input type="datetime-local" {...form.register('published_at')} />
                  </FormField>
                  <FormField label={t('onlineCatalog.listing.unpublishAt')} error={errors.unpublished_at?.message} hint={t('onlineCatalog.listing.unpublishAtHint')}>
                    <Input type="datetime-local" {...form.register('unpublished_at')} />
                  </FormField>
                </div>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <FormField label={t('onlineCatalog.listing.newUntil')} error={errors.is_new_until?.message} hint={t('onlineCatalog.listing.newUntilHint')}>
                  <Input type="date" {...form.register('is_new_until')} />
                </FormField>
                <FormField label={t('onlineCatalog.listing.sortWeight')} error={errors.sort_weight?.message} hint={t('onlineCatalog.listing.sortWeightHint')}>
                  <Input inputMode="numeric" {...form.register('sort_weight')} />
                </FormField>
              </div>
            </section>

            <section className="flex flex-col gap-3">
              <Heading>{t('onlineCatalog.listing.addressAndText')}</Heading>
              <ListingAiWriter subject="product" id={productId} form={form} targets={AI_TARGETS} preset={['short_description', 'description']} buttonLabel={t('onlineCatalog.listing.aiDescriptions')} onApplied={onAiApplied} />
              <FormField
                label={t('onlineCatalog.listing.webAddress')}
                error={errors.slug?.message}
                hint={rich(t('onlineCatalog.listing.addressHint'), { path: <span className="font-mono break-all">/product/{slug || listing.slug || t('onlineCatalog.listing.yourAddress')}</span> })}
              >
                <Input maxLength={120} spellCheck={false} autoCapitalize="none" {...form.register('slug', { setValueAs: (v: string) => v.trim().toLowerCase() })} />
              </FormField>
              <FormField label={t('onlineCatalog.listing.shortDescription')} error={errors.short_description?.message} hint={t('onlineCatalog.listing.shortDescriptionHint', { counter: counter(shortDescription, SHORT_DESCRIPTION_MAX) })}>
                <Textarea rows={2} maxLength={SHORT_DESCRIPTION_MAX} {...form.register('short_description')} />
              </FormField>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${ids}-description`}>{t('onlineCatalog.listing.webDescription')}</Label>
                <Controller control={form.control} name="description_html" render={({ field }) => (
                  <RichTextEditor id={`${ids}-description`} label={t('onlineCatalog.listing.webDescription')} value={field.value} onChange={field.onChange} invalid={!!errors.description_html} disabled={disabled} />
                )} />
                {errors.description_html?.message && <p className="text-sm text-destructive">{errors.description_html.message}</p>}
              </div>
            </section>

            {listing.video_url !== undefined && (
              <section className="flex flex-col gap-3">
                <Heading>{t('onlineCatalog.listing.video')}</Heading>
                <Controller control={form.control} name="video_url" render={({ field }) => (
                  <ProductVideoField value={field.value ?? ''} onChange={field.onChange} onBlur={field.onBlur} error={errors.video_url?.message} disabled={disabled} />
                )} />
              </section>
            )}

            {listing.badges !== undefined && (
              <section className="flex flex-col gap-3">
                <Heading>{t('onlineCatalog.listing.badges')}</Heading>
                <ListingBadgesField control={form.control} register={form.register} errors={errors.badges} canManage={canManage} disabled={disabled} />
              </section>
            )}

            <section className="flex flex-col gap-3">
              <Heading>{t('onlineCatalog.listing.specifications')}</Heading>
              {specs.fields.length === 0 && <p className="text-sm text-muted-foreground">{t('onlineCatalog.listing.noSpecifications')}</p>}
              {specs.fields.length > 0 && (
                <ol className="flex flex-col gap-2" aria-label={t('onlineCatalog.listing.specifications')}>
                  {specs.fields.map((row, i) => (
                    <li key={row.id} className="grid gap-2 rounded-md border p-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_auto] sm:items-start">
                      <div className="flex flex-col gap-1">
                        <Input aria-label={t('onlineCatalog.listing.specLabel', { n: i + 1 })} placeholder={t('onlineCatalog.listing.labelPlaceholder')} maxLength={60} aria-invalid={errors.specifications?.[i]?.label ? true : undefined} {...form.register(`specifications.${i}.label`)} />
                        {errors.specifications?.[i]?.label?.message && <p className="text-sm text-destructive">{errors.specifications[i]?.label?.message}</p>}
                      </div>
                      <div className="flex flex-col gap-1">
                        <Input aria-label={t('onlineCatalog.listing.specValue', { n: i + 1 })} placeholder={t('onlineCatalog.listing.valuePlaceholder')} maxLength={200} aria-invalid={errors.specifications?.[i]?.value ? true : undefined} {...form.register(`specifications.${i}.value`)} />
                        {errors.specifications?.[i]?.value?.message && <p className="text-sm text-destructive">{errors.specifications[i]?.value?.message}</p>}
                      </div>
                      {canManage && (
                        <div className="flex">
                          <Button type="button" variant="ghost" size="icon-sm" aria-label={t('onlineCatalog.listing.specUp', { n: i + 1 })} disabled={i === 0} onClick={() => specs.move(i, i - 1)}><ArrowUpIcon /></Button>
                          <Button type="button" variant="ghost" size="icon-sm" aria-label={t('onlineCatalog.listing.specDown', { n: i + 1 })} disabled={i === specs.fields.length - 1} onClick={() => specs.move(i, i + 1)}><ArrowDownIcon /></Button>
                          <Button type="button" variant="ghost" size="icon-sm" aria-label={t('onlineCatalog.listing.specRemove', { n: i + 1 })} onClick={() => specs.remove(i)}><Trash2Icon /></Button>
                        </div>
                      )}
                    </li>
                  ))}
                </ol>
              )}
              {errors.specifications?.message && <p className="text-sm text-destructive">{errors.specifications.message}</p>}
              {canManage && specs.fields.length < MAX_SPECIFICATIONS && (
                <Button type="button" variant="outline" size="sm" className="self-start" onClick={() => specs.append({ label: '', value: '' })}>
                  <PlusIcon data-icon="inline-start" /> {t('onlineCatalog.listing.addSpecification')}
                </Button>
              )}
            </section>

            <section className="flex flex-col gap-3">
              <Heading>{t('onlineCatalog.listing.variants')}</Heading>
              <p className="text-sm text-muted-foreground">{t('onlineCatalog.listing.variantsHint')}</p>
              <div className="overflow-x-auto rounded-md border">
                <table className="w-full min-w-[34rem] text-sm">
                  <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 font-medium">{t('onlineCatalog.listing.col.variant')}</th>
                      <th className="px-3 py-2 font-medium">{t('onlineCatalog.listing.col.sellingPrice')}</th>
                      <th className="px-3 py-2 font-medium">{t('onlineCatalog.listing.col.compareAt')}</th>
                      <th className="px-3 py-2 font-medium">{t('onlineCatalog.listing.col.image')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {product.variants.map((v, i) => {
                      const name = [v.name || Object.values(v.option_values).join(' / ') || null, v.sku].filter(Boolean).join(' · ')
                      const error = errors.variants?.[i]?.compare_at_price?.message ?? errors.variants?.[i]?.image_id?.message
                      return (
                        <tr key={v.id} className="border-t align-top">
                          <td className="px-3 py-2">
                            <span className="block font-medium">{v.name || Object.values(v.option_values).join(' / ') || t('onlineCatalog.listing.defaultVariant')}</span>
                            <span className="block font-mono text-xs text-muted-foreground">{v.sku}{v.is_active ? '' : t('onlineCatalog.listing.inactiveVariant')}</span>
                          </td>
                          <td className="px-3 py-2 tabular-nums">{money(v.selling_price)}</td>
                          <td className="px-3 py-2">
                            <Input
                              className="w-32"
                              inputMode="decimal"
                              aria-label={t('onlineCatalog.listing.compareAtFor', { name })}
                              aria-invalid={errors.variants?.[i]?.compare_at_price ? true : undefined}
                              {...form.register(`variants.${i}.compare_at_price`)}
                            />
                            {error && <p className="mt-1 text-sm text-destructive">{error}</p>}
                          </td>
                          <td className="px-3 py-2">
                            <Controller control={form.control} name={`variants.${i}.image_id`} render={({ field }) => (
                              <Select value={field.value ?? NO_IMAGE} onValueChange={(id) => field.onChange(id === NO_IMAGE ? null : id)} disabled={disabled || product.images.length === 0}>
                                <SelectTrigger aria-label={t('onlineCatalog.listing.imageFor', { name })} className="w-40"><SelectValue /></SelectTrigger>
                                <SelectContent>
                                  <SelectItem value={NO_IMAGE}>{t('onlineCatalog.listing.productImages')}</SelectItem>
                                  {product.images.map((img, n) => (
                                    <SelectItem key={img.id} value={img.id}>
                                      <img src={img.url} alt="" className="size-6 rounded object-cover" /> {t('onlineCatalog.listing.imageN', { n: n + 1 })}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            )} />
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            {listing.size_guide_id !== undefined && (
              <section className="flex flex-col gap-2">
                <Heading>{t('onlineCatalog.listing.sizeGuide')}</Heading>
                <Label htmlFor={`${ids}-size-guide`}>{t('onlineCatalog.listing.sizeGuideLabel')}</Label>
                <Controller control={form.control} name="size_guide_id" render={({ field }) => (
                  <SizeGuideSelect id={`${ids}-size-guide`} value={field.value ?? null} onChange={field.onChange} inherited={listing.inherited_size_guide} disabled={disabled} />
                )} />
                <p className="text-xs text-muted-foreground">{t('onlineCatalog.listing.sizeGuideHint')}</p>
                {errors.size_guide_id?.message && <p className="text-sm text-destructive">{errors.size_guide_id.message}</p>}
              </section>
            )}

            <section className="grid gap-6 md:grid-cols-2">
              <Controller control={form.control} name="related" render={({ field }) => (
                <ProductPicker
                  label={t('onlineCatalog.listing.related')}
                  addLabel={t('onlineCatalog.listing.addRelated')}
                  value={field.value}
                  onChange={field.onChange}
                  max={MAX_RELATED}
                  excludeIds={[productId]}
                  disabled={disabled}
                  hint={t('onlineCatalog.listing.relatedHint', { max: MAX_RELATED })}
                  error={errors.related?.message}
                />
              )} />
              <Controller control={form.control} name="frequently_bought" render={({ field }) => (
                <ProductPicker
                  label={t('onlineCatalog.listing.boughtTogether')}
                  addLabel={t('onlineCatalog.listing.addBoughtTogether')}
                  value={field.value}
                  onChange={field.onChange}
                  max={MAX_RELATED}
                  excludeIds={[productId]}
                  disabled={disabled}
                  hint={t('onlineCatalog.listing.boughtTogetherHint', { max: MAX_RELATED })}
                  error={errors.frequently_bought?.message}
                />
              )} />
            </section>

            <section className="flex flex-col gap-3">
              <Heading>{t('onlineCatalog.listing.searchEngines')}</Heading>
              <ListingAiWriter subject="product" id={productId} form={form} targets={AI_TARGETS} preset={['seo_title', 'seo_description']} buttonLabel={t('onlineCatalog.listing.aiSeo')} onApplied={onAiApplied} />
              <FormField label={t('onlineCatalog.listing.seoTitle')} error={errors.seo_title?.message} hint={t('onlineCatalog.listing.seoTitleHint', { counter: counter(seoTitle, SEO_TITLE_MAX) })}>
                <Input maxLength={SEO_TITLE_MAX} {...form.register('seo_title')} />
              </FormField>
              <FormField label={t('onlineCatalog.listing.metaDescription')} error={errors.seo_description?.message} hint={t('onlineCatalog.listing.metaDescriptionHint', { counter: counter(seoDescription, SEO_DESCRIPTION_MAX) })}>
                <Textarea rows={2} maxLength={SEO_DESCRIPTION_MAX} {...form.register('seo_description')} />
              </FormField>
            </section>

            <Controller key={bnKey} control={form.control} name="translations.bn" render={({ field }) => (
              <BanglaTranslations
                    fields={[
                  { name: 'name', label: t('onlineCatalog.listing.productName'), base: product.name, max: PRODUCT_NAME_MAX },
                  { name: 'short_description', label: t('onlineCatalog.listing.shortDescription'), base: shortDescription, kind: 'textarea', max: SHORT_DESCRIPTION_MAX },
                  { name: 'description_html', label: t('onlineCatalog.listing.webDescription'), base: descriptionHtml, kind: 'rich' },
                  { name: 'seo_title', label: t('onlineCatalog.listing.seoTitle'), base: seoTitle, max: SEO_TITLE_MAX },
                  { name: 'seo_description', label: t('onlineCatalog.listing.metaDescription'), base: seoDescription, kind: 'textarea', max: SEO_DESCRIPTION_MAX },
                ]}
                value={field.value}
                onChange={field.onChange}
                errors={rhfBnErrors(errors.translations)}
                disabled={disabled}
              />
            )} />
          </fieldset>

          {canManage && (
            <div className="flex flex-wrap items-center justify-end gap-3 border-t pt-4">
              {isDirty && <span className="text-sm text-muted-foreground">{t('onlineCatalog.listing.unsaved')}</span>}
              <Button type="submit" disabled={save.isPending || (listing.exists && !isDirty)}>
                {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
                {t('onlineCatalog.listing.save')}
              </Button>
            </div>
          )}
        </form>
      </CardContent>
    </Card>
  )
}

/** The product's web listing: shown to online_catalog.view, editable with online_catalog.manage. */
export function OnlineListingSection({ productId, onDirtyChange }: { productId: string; onDirtyChange?: (dirty: boolean) => void }) {
  const t = useT()
  const can = useCan()
  const query = useProductListingQuery(productId)

  if (query.isPending) return <LoadingState rows={4} label={t('onlineCatalog.listing.loading')} />
  if (query.error) return <ErrorState error={query.error} onRetry={() => query.refetch()} />

  // Remount when the product's variants or images change so rows always match the product.
  const shapeKey = `${query.data.product.variants.map((v) => `${v.id}:${v.selling_price}`).join(',')}|${query.data.product.images.map((i) => i.id).join(',')}`
  return <ListingForm key={shapeKey} productId={productId} data={query.data} canManage={can('online_catalog.manage')} onDirtyChange={onDirtyChange} />
}
