import { useId, useState, type ComponentType } from 'react'
import { ArrowDownIcon, ArrowUpIcon, Loader2Icon, PencilIcon, PlusIcon, Trash2Icon, XIcon } from 'lucide-react'
import { toast } from 'sonner'
import { FormField } from '@/components/common/form-field'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { RichTextEditor } from '@/features/content/components/rich-text-editor'
import { useMediaLookup } from '@/features/media/api'
import { MediaField, MediaThumb } from '@/features/media/components/media-picker'
import {
  BANNER_GRID_LAYOUTS,
  BANNER_PLACEMENT_LABELS,
  FEATURE_ICONS,
  useBannersQuery,
  useSaveSectionMutation,
  type AnySectionConfig,
  type Banner,
  type BannerGridLayout,
  type BannerPlacement,
  type FeatureIcon,
  type FeatureItem,
  type HomepageSection,
  type SectionConfigs,
  type SectionInput,
  type SectionPlacement,
  type SectionTypeInfo,
  type TestimonialItem,
} from '@/features/storefront/api'
import { BannerForm, type BannerLinkInputProps, type BannerSave } from '@/features/storefront/components/banner-form'
import { CatalogSectionFields } from '@/features/storefront/components/catalog-section-fields'
import { ColorField } from '@/features/storefront/components/color-field'
import { HotDealsFields } from '@/features/storefront/components/hot-deals-fields'
import { BlogPostsFields } from '@/features/storefront/components/blog-posts-fields'
import { normalizeBlogPosts } from '@/features/storefront/blog-posts-section'
import { normalizeHotDeals } from '@/features/storefront/hot-deals'
import { isCatalogSection, normalizeCatalogConfig, SECTION_ITEM_KIND, usesManualItems } from '@/features/storefront/catalog-sections'
import { fromLocalInput, toLocalInput } from '@/features/storefront/schedule'
import { ApiError } from '@/lib/api/client'
import { BanglaTranslations } from '@/features/translations/components/bangla-translations'
import { bnErrors, readBn, toTranslationsInput } from '@/features/translations/translations'
import { SECTION_TRANSLATION_NAMES, sectionTranslations, validateSectionDraft, type SectionDraft } from '@/features/storefront/components/section-draft'
import { fieldErrorMap } from '@/lib/forms'
import { errorMessage } from '@/i18n/api-errors'
import { enumLabel } from '@/i18n/labels'
import { useT } from '@/i18n/use-i18n'

type Errors = Record<string, string>

const MAX_FEATURES = 6
const MAX_TESTIMONIALS = 12

function move<T>(list: T[], index: number, direction: -1 | 1): T[] {
  const target = index + direction
  if (target < 0 || target >= list.length) return list
  const copy = [...list]
  const [item] = copy.splice(index, 1)
  if (item !== undefined) copy.splice(target, 0, item)
  return copy
}

function OptionalColor({ label, value, onChange }: { label: string; value: string | null; onChange: (value: string | null) => void }) {
  const id = useId()
  const t = useT()

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <Checkbox id={id} checked={value !== null} onCheckedChange={(v) => onChange(v === true ? '#f3f7fa' : null)} />
        <Label htmlFor={id}>{label}</Label>
      </div>
      {value !== null && <ColorField label={t('storeAdmin.color.value', { label })} value={value} onChange={onChange} />}
    </div>
  )
}

/**
 * Picks banners of one placement and puts them in order. A new banner can be created right
 * here (it joins the section at once), so an empty placement is not a dead end; a chosen one
 * is edited in place (its Edit button, thumbnail or name). `saveEdit` replaces the default
 * banner update (the store builder's copy-on-write edit); `linkInput` the banner form's link boxes.
 */
export function BannerChooser({ placement, value, onChange, limits, error, saveEdit, linkInput, openEdit, onOpenEditDone }: {
  placement: BannerPlacement
  value: string[]
  onChange: (ids: string[]) => void
  limits: { min: number; max: number }
  error?: string
  saveEdit?: BannerSave
  linkInput?: ComponentType<BannerLinkInputProps>
  /** B24c (store builder): show this chosen banner's form (once it is loaded); `onOpenEditDone` when that form closes. */
  openEdit?: string | null
  onOpenEditDone?: () => void
}) {
  const t = useT()
  const banners = useBannersQuery()
  const [creating, setCreating] = useState(false)
  const [chosen, setChosen] = useState<Banner | null>(null)
  const available = (banners.data ?? []).filter((b) => b.placement === placement)
  const byId = new Map(available.map((b) => [b.id, b]))
  const requested = openEdit && value.includes(openEdit) ? byId.get(openEdit) : undefined
  const editing = chosen ?? requested ?? null
  const setEditing = (banner: Banner | null) => {
    setChosen(banner)
    if (banner === null && requested) onOpenEditDone?.()
  }
  const media = useMediaLookup(available.map((b) => b.desktop_media_id))
  const rest = available.filter((b) => !value.includes(b.id))
  const canAdd = value.length < limits.max

  return (
    <div className="flex flex-col gap-2">
      <Label>{t('storeAdmin.chooser.label', { count: value.length, range: limits.min === limits.max ? t('storeAdmin.chooser.exactly', { count: limits.min }) : `${limits.min}–${limits.max}` })}</Label>
      {value.length > 0 && (
        <ol className="flex flex-col gap-2" aria-label={t('storeAdmin.chooser.chosen')}>
          {value.map((id, i) => {
            const banner = byId.get(id)
            return (
              <li key={id} className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border p-2">
                {banner ? (
                  // The Edit button is the keyboard path; the picture and name are a bigger mouse target for the same thing.
                  <button type="button" tabIndex={-1} className="flex min-w-0 flex-1 basis-40 cursor-pointer items-center gap-3 rounded-sm text-left hover:underline" onClick={() => setEditing(banner)}>
                    <MediaThumb id={banner.desktop_media_id} byId={media.byId} className="h-10 w-16" />
                    <span className="min-w-0 flex-1 truncate text-sm">{banner.name}{!banner.is_live && t('storeAdmin.chooser.notLive')}</span>
                  </button>
                ) : (
                  <span className="min-w-0 flex-1 basis-40 truncate text-sm">{t('storeAdmin.chooser.banner')}</span>
                )}
                <div className="ml-auto flex items-center">
                  {banner && (
                    <Button type="button" variant="ghost" size="sm" aria-label={t('storeAdmin.action.editName', { name: banner.name })} onClick={() => setEditing(banner)}>
                      <PencilIcon data-icon="inline-start" /> {t('storeAdmin.action.edit')}
                    </Button>
                  )}
                  <Button type="button" variant="ghost" size="icon-sm" aria-label={t('storeAdmin.action.moveUp', { name: banner?.name ?? t('storeAdmin.chooser.bannerLower') })} disabled={i === 0} onClick={() => onChange(move(value, i, -1))}><ArrowUpIcon /></Button>
                  <Button type="button" variant="ghost" size="icon-sm" aria-label={t('storeAdmin.action.moveDown', { name: banner?.name ?? t('storeAdmin.chooser.bannerLower') })} disabled={i === value.length - 1} onClick={() => onChange(move(value, i, 1))}><ArrowDownIcon /></Button>
                  <Button type="button" variant="ghost" size="icon-sm" aria-label={t('storeAdmin.action.remove', { name: banner?.name ?? t('storeAdmin.chooser.bannerLower') })} onClick={() => onChange(value.filter((x) => x !== id))}><XIcon /></Button>
                </div>
              </li>
            )
          })}
        </ol>
      )}
      {available.length === 0 && !banners.isPending && (
        <p className="text-sm text-muted-foreground">{t('storeAdmin.chooser.none', { placement: BANNER_PLACEMENT_LABELS[placement].toLowerCase() })}</p>
      )}
      {canAdd && (
        <div className="flex flex-wrap items-center gap-2">
          {rest.length > 0 && (
            <Select value="" onValueChange={(id) => onChange([...value, id])}>
              <SelectTrigger aria-label={t('storeAdmin.chooser.add')} className="w-full sm:w-72"><SelectValue placeholder={t('storeAdmin.chooser.addPlaceholder')} /></SelectTrigger>
              <SelectContent>
                {rest.map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
          <Button type="button" variant="outline" size="sm" onClick={() => setCreating(true)}>
            <PlusIcon data-icon="inline-start" /> {t('storeAdmin.chooser.create')}
          </Button>
        </div>
      )}
      {error && <p className="text-sm text-destructive">{error}</p>}

      <Dialog open={creating} onOpenChange={setCreating}>
        {/* React events bubble through portals: keep the banner form's submit away from the section form. */}
        <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl" onSubmit={(e) => e.stopPropagation()} onInteractOutside={(e) => e.preventDefault()}>
          {creating && (
            <BannerForm
              placement={placement}
              LinkInput={linkInput}
              onDone={(saved) => {
                setCreating(false)
                if (saved && !value.includes(saved.id)) onChange([...value, saved.id])
              }}
            />
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl" onSubmit={(e) => e.stopPropagation()} onInteractOutside={(e) => e.preventDefault()}>
          {editing && <BannerForm key={editing.id} banner={editing} placement={placement} save={saveEdit} LinkInput={linkInput} onDone={() => setEditing(null)} />}
        </DialogContent>
      </Dialog>
    </div>
  )
}

function FeaturesEditor({ items, onChange, errors }: { items: FeatureItem[]; onChange: (items: FeatureItem[]) => void; errors: Errors }) {
  const t = useT()
  const patch = (i: number, p: Partial<FeatureItem>) => onChange(items.map((item, j) => (j === i ? { ...item, ...p } : item)))

  return (
    <div className="flex flex-col gap-3">
      <Label>{t('storeAdmin.features.label')}</Label>
      {items.map((item, i) => (
        <fieldset key={i} className="grid gap-3 rounded-md border p-3 sm:grid-cols-[10rem_1fr_auto]">
          <legend className="sr-only">{t('storeAdmin.features.item', { n: i + 1 })}</legend>
          <Select value={item.icon} onValueChange={(v) => patch(i, { icon: v as FeatureIcon })}>
            <SelectTrigger aria-label={t('storeAdmin.features.icon', { n: i + 1 })}><SelectValue /></SelectTrigger>
            <SelectContent>{FEATURE_ICONS.map((icon) => <SelectItem key={icon} value={icon}>{t(`storeAdmin.icon.${icon}`)}</SelectItem>)}</SelectContent>
          </Select>
          <div className="flex flex-col gap-2">
            <Input aria-label={t('storeAdmin.features.title', { n: i + 1 })} placeholder={t('storeAdmin.form.title')} maxLength={60} value={item.title} aria-invalid={errors[`config.items.${i}.title`] ? true : undefined} onChange={(e) => patch(i, { title: e.target.value })} />
            {errors[`config.items.${i}.title`] && <p className="text-sm text-destructive">{errors[`config.items.${i}.title`]}</p>}
            <Input aria-label={t('storeAdmin.features.text', { n: i + 1 })} placeholder={t('storeAdmin.features.shortText')} maxLength={160} value={item.text ?? ''} onChange={(e) => patch(i, { text: e.target.value || null })} />
          </div>
          <div className="flex items-start">
            <Button type="button" variant="ghost" size="icon-sm" aria-label={t('storeAdmin.features.moveUp', { n: i + 1 })} disabled={i === 0} onClick={() => onChange(move(items, i, -1))}><ArrowUpIcon /></Button>
            <Button type="button" variant="ghost" size="icon-sm" aria-label={t('storeAdmin.features.moveDown', { n: i + 1 })} disabled={i === items.length - 1} onClick={() => onChange(move(items, i, 1))}><ArrowDownIcon /></Button>
            <Button type="button" variant="ghost" size="icon-sm" aria-label={t('storeAdmin.features.remove', { n: i + 1 })} onClick={() => onChange(items.filter((_, j) => j !== i))}><Trash2Icon /></Button>
          </div>
        </fieldset>
      ))}
      {items.length < MAX_FEATURES && (
        <Button type="button" variant="outline" size="sm" className="self-start" onClick={() => onChange([...items, { icon: 'star', title: '', text: null }])}>
          <PlusIcon data-icon="inline-start" /> {t('storeAdmin.features.add')}
        </Button>
      )}
      {errors['config.items'] && <p className="text-sm text-destructive">{errors['config.items']}</p>}
    </div>
  )
}

function TestimonialsEditor({ items, onChange, errors }: { items: TestimonialItem[]; onChange: (items: TestimonialItem[]) => void; errors: Errors }) {
  const t = useT()
  const patch = (i: number, p: Partial<TestimonialItem>) => onChange(items.map((item, j) => (j === i ? { ...item, ...p } : item)))

  return (
    <div className="flex flex-col gap-3">
      <Label>{t('storeAdmin.quotes.label')}</Label>
      {items.map((item, i) => (
        <fieldset key={i} className="flex flex-col gap-3 rounded-md border p-3">
          <legend className="sr-only">{t('storeAdmin.quotes.item', { n: i + 1 })}</legend>
          <Textarea aria-label={t('storeAdmin.quotes.text', { n: i + 1 })} placeholder={t('storeAdmin.quotes.textPlaceholder')} maxLength={500} rows={2} value={item.quote} aria-invalid={errors[`config.items.${i}.quote`] ? true : undefined} onChange={(e) => patch(i, { quote: e.target.value })} />
          {errors[`config.items.${i}.quote`] && <p className="text-sm text-destructive">{errors[`config.items.${i}.quote`]}</p>}
          <div className="grid gap-3 sm:grid-cols-3">
            <Input aria-label={t('storeAdmin.quotes.name', { n: i + 1 })} placeholder={t('storeAdmin.form.name')} maxLength={80} value={item.name} aria-invalid={errors[`config.items.${i}.name`] ? true : undefined} onChange={(e) => patch(i, { name: e.target.value })} />
            <Input aria-label={t('storeAdmin.quotes.role', { n: i + 1 })} placeholder={t('storeAdmin.quotes.rolePlaceholder')} maxLength={80} value={item.role ?? ''} onChange={(e) => patch(i, { role: e.target.value || null })} />
            <Select value={item.rating === null ? 'none' : String(item.rating)} onValueChange={(v) => patch(i, { rating: v === 'none' ? null : Number(v) })}>
              <SelectTrigger aria-label={t('storeAdmin.quotes.rating', { n: i + 1 })}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">{t('storeAdmin.quotes.noStars')}</SelectItem>
                {[5, 4, 3, 2, 1].map((n) => <SelectItem key={n} value={String(n)}>{t('storeAdmin.quotes.stars', { count: n })}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          {errors[`config.items.${i}.name`] && <p className="text-sm text-destructive">{errors[`config.items.${i}.name`]}</p>}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <MediaField value={item.avatar_media_id} onChange={(id) => patch(i, { avatar_media_id: id })} title={t('storeAdmin.quotes.photo')} />
            <div className="flex">
              <Button type="button" variant="ghost" size="icon-sm" aria-label={t('storeAdmin.quotes.moveUp', { n: i + 1 })} disabled={i === 0} onClick={() => onChange(move(items, i, -1))}><ArrowUpIcon /></Button>
              <Button type="button" variant="ghost" size="icon-sm" aria-label={t('storeAdmin.quotes.moveDown', { n: i + 1 })} disabled={i === items.length - 1} onClick={() => onChange(move(items, i, 1))}><ArrowDownIcon /></Button>
              <Button type="button" variant="ghost" size="icon-sm" aria-label={t('storeAdmin.quotes.remove', { n: i + 1 })} onClick={() => onChange(items.filter((_, j) => j !== i))}><Trash2Icon /></Button>
            </div>
          </div>
        </fieldset>
      ))}
      {items.length < MAX_TESTIMONIALS && (
        <Button type="button" variant="outline" size="sm" className="self-start" onClick={() => onChange([...items, { quote: '', name: '', role: null, rating: 5, avatar_media_id: null }])}>
          <PlusIcon data-icon="inline-start" /> {t('storeAdmin.quotes.add')}
        </Button>
      )}
      {errors['config.items'] && <p className="text-sm text-destructive">{errors['config.items']}</p>}
    </div>
  )
}

/** The type-specific part of the form (catalog sections are handled by CatalogSectionFields). */
export function ConfigFields({ info, config, onChange, errors }: { info: SectionTypeInfo; config: AnySectionConfig; onChange: (config: AnySectionConfig) => void; errors: Errors }) {
  const t = useT()
  switch (info.type) {
    case 'hero_slider': {
      const c = config as SectionConfigs['hero_slider']
      return (
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label={t('storeAdmin.config.changeSlides')}>
            <Select value={String(c.autoplay_seconds)} onValueChange={(v) => onChange({ ...c, autoplay_seconds: Number(v) })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="0">{t('storeAdmin.config.byVisitor')}</SelectItem>
                {[4, 6, 8, 10, 15].map((s) => <SelectItem key={s} value={String(s)}>{t('storeAdmin.config.everySeconds', { count: s })}</SelectItem>)}
              </SelectContent>
            </Select>
          </FormField>
          <FormField label={t('storeAdmin.config.height')}>
            <Select value={c.height} onValueChange={(v) => onChange({ ...c, height: v as 'medium' | 'large' })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="large">{t('storeAdmin.config.large')}</SelectItem>
                <SelectItem value="medium">{t('storeAdmin.config.medium')}</SelectItem>
              </SelectContent>
            </Select>
          </FormField>
          <FormField label={t('storeAdmin.config.width')}>
            {/* Full width is the standard: it is not stored, as the server does not store it. */}
            <Select value={c.width ?? 'full'} onValueChange={(v) => onChange(v === 'boxed' ? { ...c, width: 'boxed' } : { autoplay_seconds: c.autoplay_seconds, height: c.height })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="full">{t('storeAdmin.config.fullWidth')}</SelectItem>
                <SelectItem value="boxed">{t('storeAdmin.config.boxed')}</SelectItem>
              </SelectContent>
            </Select>
          </FormField>
        </div>
      )
    }
    case 'banner_grid': {
      const c = config as SectionConfigs['banner_grid']
      return (
        <FormField label={t('storeAdmin.config.layout')} error={errors['config.layout']}>
          <Select value={c.layout} onValueChange={(v) => onChange({ ...c, layout: v as BannerGridLayout })}>
            <SelectTrigger className="sm:w-80"><SelectValue /></SelectTrigger>
            <SelectContent>{BANNER_GRID_LAYOUTS.map((l) => <SelectItem key={l} value={l}>{t(`storeAdmin.layout.${l}`)}</SelectItem>)}</SelectContent>
          </Select>
        </FormField>
      )
    }
    case 'rich_text': {
      const c = config as SectionConfigs['rich_text']
      return (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="section-text">{t('storeAdmin.form.text')}</Label>
            <RichTextEditor id="section-text" label={t('storeAdmin.translation.sectionText')} value={c.body_html} onChange={(body_html) => onChange({ ...c, body_html })} invalid={!!errors['config.body_html']} />
            {errors['config.body_html'] && <p className="text-sm text-destructive">{errors['config.body_html']}</p>}
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label={t('storeAdmin.config.alignment')}>
              <Select value={c.alignment} onValueChange={(v) => onChange({ ...c, alignment: v as 'left' | 'center' })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="left">{t('storeAdmin.form.left')}</SelectItem><SelectItem value="center">{t('storeAdmin.config.centred')}</SelectItem></SelectContent>
              </Select>
            </FormField>
            <FormField label={t('storeAdmin.config.width')}>
              <Select value={c.width} onValueChange={(v) => onChange({ ...c, width: v as 'narrow' | 'wide' })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent><SelectItem value="narrow">{t('storeAdmin.config.narrow')}</SelectItem><SelectItem value="wide">{t('storeAdmin.config.fullWidth')}</SelectItem></SelectContent>
              </Select>
            </FormField>
          </div>
          <OptionalColor label={t('storeAdmin.form.backgroundColour')} value={c.background} onChange={(background) => onChange({ ...c, background })} />
        </div>
      )
    }
    case 'features_strip': {
      const c = config as SectionConfigs['features_strip']
      return (
        <div className="flex flex-col gap-4">
          <FeaturesEditor items={c.items} onChange={(items) => onChange({ ...c, items })} errors={errors} />
          <OptionalColor label={t('storeAdmin.form.backgroundColour')} value={c.background} onChange={(background) => onChange({ ...c, background })} />
        </div>
      )
    }
    case 'testimonials': {
      const c = config as SectionConfigs['testimonials']
      return (
        <div className="flex flex-col gap-4">
          <TestimonialsEditor items={c.items} onChange={(items) => onChange({ ...c, items })} errors={errors} />
          <OptionalColor label={t('storeAdmin.form.backgroundColour')} value={c.background} onChange={(background) => onChange({ ...c, background })} />
        </div>
      )
    }
    case 'hot_deals':
      return <HotDealsFields config={config as SectionConfigs['hot_deals']} onChange={onChange} errors={errors} />
    case 'blog_posts':
      return <BlogPostsFields config={config as SectionConfigs['blog_posts']} onChange={onChange} errors={errors} />
    case 'newsletter': {
      const c = config as SectionConfigs['newsletter']
      return (
        <div className="flex flex-col gap-4">
          <FormField label={t('storeAdmin.form.text')} hint={t('storeAdmin.config.newsletterHint')}>
            <Input maxLength={255} value={c.text ?? ''} onChange={(e) => onChange({ ...c, text: e.target.value || null })} />
          </FormField>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label={t('storeAdmin.form.buttonLabel')} error={errors['config.button_label']}>
              <Input maxLength={30} value={c.button_label} onChange={(e) => onChange({ ...c, button_label: e.target.value })} />
            </FormField>
            <div className="flex flex-col gap-1.5">
              <Label>{t('storeAdmin.form.pictureOptional')}</Label>
              <MediaField value={c.image_media_id} onChange={(image_media_id) => onChange({ ...c, image_media_id })} title={t('storeAdmin.config.newsletterPicture')} />
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <ColorField label={t('storeAdmin.form.background')} value={c.background} onChange={(background) => onChange({ ...c, background })} error={errors['config.background']} />
            <ColorField label={t('storeAdmin.form.textColour')} value={c.foreground} onChange={(foreground) => onChange({ ...c, foreground })} error={errors['config.foreground']} />
          </div>
        </div>
      )
    }
  }
}

/** Add or edit one homepage section; mounted inside DialogContent. */
/** `placement` shop (SGP1): a product group of the shop page — the same form in its own words, and it needs a title. */
export function SectionEditor({ info, section, placement = 'home', onDone }: { info: SectionTypeInfo; section?: HomepageSection; placement?: SectionPlacement; onDone: () => void }) {
  const t = useT()
  const shop = placement === 'shop'
  const save = useSaveSectionMutation()
  const [draft, setDraft] = useState<SectionDraft>(() => ({
    title: section?.title ?? '',
    subtitle: section?.subtitle ?? '',
    config: section?.config ?? structuredClone(info.defaults),
    bannerIds: section?.banner_ids ?? [],
    // Names come with the section when the API sends them; otherwise they are looked up by id.
    items: section?.items?.map((i) => ({ id: i.id, name: i.name, image_url: i.image_url ?? null })) ?? (section?.item_ids ?? []).map((id) => ({ id, name: '' })),
    isEnabled: section?.is_enabled ?? true,
    startsAt: toLocalInput(section?.starts_at ?? null),
    endsAt: toLocalInput(section?.ends_at ?? null),
    bn: readBn(section?.translations, SECTION_TRANSLATION_NAMES),
  }))
  const [errors, setErrors] = useState<Errors>({})
  const set = (patch: Partial<SectionDraft>) => setDraft((d) => ({ ...d, ...patch }))
  const bnFields = sectionTranslations(info.type, draft)

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const local = validateSectionDraft(info, draft)
    if (shop && !draft.title.trim()) local.title = t('storeAdmin.check.title')
    if (Object.keys(local).length > 0) return setErrors(local)
    setErrors({})

    const input: Partial<SectionInput> = {
      title: draft.title.trim() || null,
      subtitle: draft.subtitle.trim() || null,
      config: isCatalogSection(info.type)
        ? normalizeCatalogConfig(info.type, draft.config)
        : info.type === 'hot_deals'
          ? normalizeHotDeals(draft.config as SectionConfigs['hot_deals'])
          : info.type === 'blog_posts'
            ? normalizeBlogPosts(draft.config as SectionConfigs['blog_posts'])
            : draft.config,
      is_enabled: draft.isEnabled,
      starts_at: fromLocalInput(draft.startsAt),
      ends_at: fromLocalInput(draft.endsAt),
      ...(info.banner_placement && info.items ? { banner_ids: draft.bannerIds } : {}),
      ...(SECTION_ITEM_KIND[info.type] ? { item_ids: usesManualItems(info.type, draft.config) ? draft.items.map((i) => i.id) : [] } : {}),
      ...(section ? {} : { type: info.type, ...(shop && { placement }) }),
      ...(bnFields.length > 0 ? { translations: toTranslationsInput(draft.bn, bnFields.map((f) => f.name), section?.translations) } : {}),
    }
    save.mutate(
      { id: section?.id, input },
      {
        onSuccess: () => {
          toast.success(shop ? t(section ? 'storeAdmin.productGroups.saved' : 'storeAdmin.productGroups.added') : t(section ? 'storeAdmin.section.saved' : 'storeAdmin.section.added'))
          onDone()
        },
        onError: (error) => setErrors(error instanceof ApiError && error.code !== 'VALIDATION_FAILED' ? { form: errorMessage(error) } : fieldErrorMap(error)),
      },
    )
  }

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle>
          {shop
            ? t(section ? 'storeAdmin.productGroups.editTitle' : 'storeAdmin.productGroups.newTitle')
            : t(section ? 'storeAdmin.section.editTitle' : 'storeAdmin.section.newTitle', { type: enumLabel(t, 'storeAdmin.sectionType', info.type, info.label).toLowerCase() })}
        </DialogTitle>
        <DialogDescription>{shop ? t('storeAdmin.productGroups.editorHint') : enumLabel(t, 'storeAdmin.sectionTypeHint', info.type, info.description)}</DialogDescription>
      </DialogHeader>

      {info.type !== 'hero_slider' && (
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label={t('storeAdmin.form.title')} error={errors.title} required={shop} hint={shop ? undefined : t('storeAdmin.section.titleHint')}>
            <Input maxLength={120} value={draft.title} onChange={(e) => set({ title: e.target.value })} />
          </FormField>
          <FormField label={t('storeAdmin.form.subtitle')} error={errors.subtitle}>
            <Input maxLength={255} value={draft.subtitle} onChange={(e) => set({ subtitle: e.target.value })} />
          </FormField>
        </div>
      )}

      {info.banner_placement && info.items && (
        <BannerChooser
          placement={info.banner_placement}
          value={draft.bannerIds}
          onChange={(bannerIds) => set({ bannerIds })}
          limits={info.type === 'banner_grid' && (draft.config as SectionConfigs['banner_grid']).layout === '3-col-split' ? { min: 4, max: 4 } : info.items}
          error={errors.banner_ids}
        />
      )}

      {isCatalogSection(info.type) ? (
        <CatalogSectionFields
          type={info.type}
          config={draft.config}
          onChange={(config, extra) => set({ config, ...extra })}
          items={draft.items}
          onItemsChange={(items) => set({ items })}
          errors={errors}
          // A group of a category is named after it until it has a title of its own.
          title={shop ? draft.title : undefined}
          viewAllHint={shop ? t('storeAdmin.productGroups.viewAllHint') : undefined}
        />
      ) : (
        <ConfigFields info={info} config={draft.config} onChange={(config) => set({ config })} errors={errors} />
      )}
      {errors.item_ids && !usesManualItems(info.type, draft.config) && <p className="text-sm text-destructive">{errors.item_ids}</p>}

      {bnFields.length > 0 && <BanglaTranslations fields={bnFields} value={draft.bn} onChange={(bn) => set({ bn })} errors={bnErrors(errors)} />}

      <div className="grid gap-4 rounded-md bg-muted/50 p-3 sm:grid-cols-3">
        <div className="flex items-center gap-2">
          <Switch id="section-enabled" checked={draft.isEnabled} onCheckedChange={(isEnabled) => set({ isEnabled })} />
          <Label htmlFor="section-enabled">{t(shop ? 'storeAdmin.productGroups.shown' : 'storeAdmin.section.shown')}</Label>
        </div>
        <FormField label={t('storeAdmin.form.showFrom')} hint={t('storeAdmin.form.optional')}>
          <Input type="datetime-local" value={draft.startsAt} onChange={(e) => set({ startsAt: e.target.value })} />
        </FormField>
        <FormField label={t('storeAdmin.form.showUntil')} error={errors.ends_at} hint={t('storeAdmin.form.optional')}>
          <Input type="datetime-local" value={draft.endsAt} onChange={(e) => set({ endsAt: e.target.value })} />
        </FormField>
      </div>

      {errors.form && <p role="alert" className="text-sm text-destructive">{errors.form}</p>}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onDone}>{t('common.cancel')}</Button>
        <Button type="submit" disabled={save.isPending}>
          {save.isPending && <Loader2Icon className="animate-spin" data-icon="inline-start" />} {shop ? t(section ? 'storeAdmin.productGroups.save' : 'storeAdmin.productGroups.add') : t(section ? 'storeAdmin.section.save' : 'storeAdmin.section.add')}
        </Button>
      </DialogFooter>
    </form>
  )
}
