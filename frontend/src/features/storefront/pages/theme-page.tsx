import { useCallback, useEffect, useState } from 'react'
import { Controller, useForm, useWatch, type ControllerProps, type FieldErrors, type FieldPath, type Path } from 'react-hook-form'
import { useBlocker } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { zodResolver } from '@hookform/resolvers/zod'
import { CheckIcon, ExternalLinkIcon, HistoryIcon, Loader2Icon, UploadCloudIcon, XIcon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { FoldCard, FoldHead } from '@/components/common/fold-card'
import { FormField } from '@/components/common/form-field'
import { JumpNav } from '@/components/common/jump-nav'
import { PageFieldset, PageFields, PageForm, PageItem, PageItems, PageLayout, PagePart } from '@/components/common/page-part'
import { usePartShows } from '@/components/common/page-part-context'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { CardContent, CardHeader } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { useMediaLookup } from '@/features/media/api'
import { showFieldErrors } from '@/lib/folds'
import { cn } from '@/lib/utils'
import { loadFont } from '@/storefront/font-loader'
import { MediaField, MediaPicker, MediaThumb } from '@/features/media/components/media-picker'
import {
  fetchThemeDraft,
  LAYOUT_OPTIONS,
  MAX_PAYMENT_LOGOS,
  SOCIAL_NETWORKS,
  storefrontKeys,
  THEME_PRESETS,
  type LayoutVariantKey,
  type SocialNetwork,
  type ThemeDraft,
  type ThemePreset,
  type ThemePresetKey,
  type ThemeSettings,
  type ThemeVersion,
  useApplyThemePresetMutation,
  useDiscardThemeDraftMutation,
  useRestoreThemeVersionMutation,
  useSaveCustomCssMutation,
  useSaveThemeDraftMutation,
  useThemeDraftQuery,
  useThemePresetsQuery,
} from '@/features/storefront/api'
import { ColorField } from '@/features/storefront/components/color-field'
import { StorefrontHeader } from '@/features/storefront/components/storefront-header'
import { contrastRatio, meetsAA } from '@/features/storefront/contrast'
import { GlobalStylesPanel } from '@/features/storefront/theme/global-styles'
import { hasProductLayout } from '@/features/storefront/theme/product-layout'
import { ProductLayoutFields } from '@/features/storefront/theme/product-layout-card'
import { CartEffectsCard } from '@/features/storefront/theme/cart-effects-card'
import { DarkModeCard } from '@/features/storefront/theme/dark-mode-card'
import { ThemeConflictDialog, ThemePublishDialog, ThemeVersionsDialog } from '@/features/storefront/theme/theme-dialogs'
import { applyPalette, BUTTON_RADII, FONT_FAMILIES, FONT_LABELS, type PaletteColors } from '@/features/storefront/theme/theme-options'
import { LogoColours } from '@/features/storefront/theme/logo-colours'
import { ANNOUNCEMENT_TEXT_MAX, SIZE_GUIDE_WIDTHS, THEME_FIELDS, themeSchema, toDocument, toFormValues, type ThemeFormValues } from '@/features/storefront/theme-form'
import { LOGO_HEIGHT_LIMITS } from '@/storefront/builder/validate'
import { BanglaTranslations } from '@/features/translations/components/bangla-translations'
import { rhfBnErrors, type TranslationsMap } from '@/features/translations/translations'
import { errorMessage } from '@/i18n/api-errors'
import { enumLabel } from '@/i18n/labels'
import { useI18n, useT, type I18n } from '@/i18n/use-i18n'
import { ApiError } from '@/lib/api/client'
import { themeScheduleOf, useThemePublishing } from '@/features/store-builder/publishing-api'
import { formatStoreTime } from '@/features/store-builder/publishing/schedule-time'
import { ScheduleChip } from '@/features/store-builder/publishing/status-chips'

/** Without a store domain (no `preview_url`): the store's home page on this host, showing the saved draft theme to staff. */
const DRAFT_PREVIEW_URL = '/?preview=draft'

/** The layout choices, in the order shown; words are `storeTheme.layout.<key>`, `.hint` and `.<option>` (BN3b). */
const LAYOUT_FIELDS: LayoutVariantKey[] = ['top_bar', 'header_style', 'hero_style', 'card_style', 'footer_style', 'heading_case']
const SOCIAL_LABELS: Record<SocialNetwork, string> = { facebook: 'Facebook', instagram: 'Instagram', youtube: 'YouTube', tiktok: 'TikTok', x: 'X (Twitter)', linkedin: 'LinkedIn' }

/** The panel's keys of the form: colours, store palette, fonts and type scale, button shape and card radius. */
const GLOBAL_STYLE_KEYS = ['colors', 'palette', 'typography', 'shape'] as const

/** react-hook-form errors of a subtree (no prefix: of all of it) as `{ "colors.primary": message }`. */
function flattenErrors(errors: FieldErrors | undefined, prefix = '', out: Record<string, string> = {}): Record<string, string> {
  if (!errors) return out
  for (const [key, value] of Object.entries(errors)) {
    if (!value || typeof value !== 'object') continue
    const path = prefix && `${prefix}.${key}` || key
    if ('message' in value && typeof value.message === 'string') out[path] = value.message
    else flattenErrors(value as FieldErrors, path, out)
  }
  return out
}

/** U6: an id of a page design has two letters or more. */
const socialItem = (network: string) => (network === 'x' ? 'twitter' : network)

/** U6: the item of a page design (./theme-page.design.ts) that holds the field at this path. */
function itemOf(path: string): string {
  const [group = '', key = '', inner = ''] = path.split('.')
  switch (group) {
    case 'colors': case 'typography': case 'shape': case 'effects': return key
    case 'layout': return key === 'product' ? inner : key
    case 'palette': return 'store_palette'
    case 'dark_mode': return 'mode'
    case 'announcement': return `announcement_${key}`
    case 'footer': return key === 'social' ? socialItem(inner) : key === 'contact' ? `footer_${inner}` : key === 'payment_logo_media_ids' ? 'payment_logos' : `footer_${key}`
    default: return group
  }
}
const wrongItems = (errors: FieldErrors): Record<string, string> => Object.fromEntries(Object.entries(flattenErrors(errors)).map(([path, message]) => [itemOf(path), message]))

/** U6: a `Controller` whose input takes more than one column of the row; a page design reads that from the class. */
function WideController<Name extends FieldPath<ThemeFormValues>>(props: ControllerProps<ThemeFormValues, Name> & { className: string }) {
  return <Controller {...props} />
}

function PaymentLogos({ value, onChange, disabled }: { value: string[]; onChange: (ids: string[]) => void; disabled: boolean }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const { byId } = useMediaLookup(value)

  return (
    <div className="flex flex-wrap items-center gap-2">
      {value.map((id) => (
        <span key={id} className="relative">
          <MediaThumb id={id} byId={byId} className="size-12" />
          {!disabled && (
            <button type="button" aria-label={t('storeTheme.footer.removeLogo')} onClick={() => onChange(value.filter((x) => x !== id))} className="absolute -top-1.5 -right-1.5 rounded-full border bg-background p-0.5">
              <XIcon className="size-3" />
            </button>
          )}
        </span>
      ))}
      {!disabled && (
        <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
          {t(value.length ? 'storeTheme.footer.changeLogos' : 'storeTheme.footer.chooseLogos')}
        </Button>
      )}
      <MediaPicker open={open} onOpenChange={setOpen} title={t('storeTheme.footer.paymentLogos')} multiple max={MAX_PAYMENT_LOGOS} selected={value} onConfirm={onChange} />
    </div>
  )
}

function AnnouncementContrast({ foreground, background, className }: { foreground: string; background: string; className: string }) {
  const t = useT()
  const ratio = contrastRatio(foreground, background)
  const pass = meetsAA(ratio)
  return (
    <p className={cn('flex items-center gap-2 text-sm', className)} aria-label={t('storeTheme.announcement.contrast')}>
      <span className="inline-flex size-6 items-center justify-center rounded border text-xs font-semibold" style={{ color: foreground, background }} aria-hidden>
        Aa
      </span>
      {t('storeTheme.readability')} {ratio ? `${ratio.toFixed(1)}:1` : '—'}
      <Badge variant={pass ? 'success' : 'warning'}>{t(pass ? 'storeTheme.aaPass' : 'storeTheme.belowAa')}</Badge>
    </p>
  )
}

type Props = { draft: ThemeDraft; canManage: boolean; canPublish: boolean }

/**
 * The theme editor (B3: draft → publish). Edits stay in the form until "Save draft"; the store
 * changes only on "Publish". A stale save (409) asks whose version to keep.
 */
function ThemeEditor({ draft, canManage, canPublish }: Props) {
  const t = useT()
  const form = useForm<ThemeFormValues>({ resolver: zodResolver(themeSchema), defaultValues: toFormValues(draft.settings) })
  const { errors, isDirty } = form.formState
  const { control, register } = form
  const queryClient = useQueryClient()
  const save = useSaveThemeDraftMutation()
  // B11: publish now or later; the planned publish shows in the status bar.
  const { publish, schedule: scheduleMutation, cancel: cancelMutation } = useThemePublishing()
  const timeZone = useAuth().organization?.timezone
  const themeSchedule = themeScheduleOf(draft)
  const discard = useDiscardThemeDraftMutation()
  const restore = useRestoreThemeVersionMutation()
  const [conflict, setConflict] = useState<ThemeFormValues | null>(null)
  const [resolving, setResolving] = useState(false)
  const [publishing, setPublishing] = useState(false)
  const [discarding, setDiscarding] = useState(false)
  const [history, setHistory] = useState(false)
  useEffect(() => {
    form.reset(toFormValues(draft.settings))
  }, [draft.settings, form])

  const onInvalid = () => {
    toast.error(t('storeTheme.toast.fixFields'))
    showFieldErrors()
  }

  const applyServerErrors = (error: unknown): boolean => {
    if (!(error instanceof ApiError) || error.code !== 'VALIDATION_FAILED') return false
    let mapped = false
    for (const [key, messages] of Object.entries(error.fieldErrors)) {
      const path = key.replace(/^settings\./, '')
      if ((THEME_FIELDS as readonly string[]).includes(path.split('.')[0] ?? '')) {
        form.setError(path as Path<ThemeFormValues>, { type: 'server', message: messages[0] })
        mapped = true
      }
    }
    if (mapped) onInvalid()
    return mapped
  }

  /**
   * Saves the values as the draft; false when it did not (conflict, invalid, network). `base`: the
   * draft the values apply to — its layout keys outside this form (listing_columns) are kept.
   */
  const saveValues = async (values: ThemeFormValues, rev = draft.draft_revision, base: ThemeSettings = draft.settings): Promise<boolean> => {
    try {
      await save.mutateAsync({ revision: rev, settings: toDocument(values, base.announcement.translations as TranslationsMap, base) })
      return true
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) setConflict(values)
      else if (!applyServerErrors(error)) toast.error(error instanceof Error ? errorMessage(error) : t('storeTheme.toast.saveFailed'))
      return false
    }
  }

  /** Validates and saves when there are unsaved changes; true when the draft is saved. */
  const saveIfDirty = async (): Promise<boolean> => {
    if (!form.formState.isDirty) return true
    let values: ThemeFormValues | null = null
    await form.handleSubmit(
      (v) => {
        values = v
      },
      onInvalid,
    )()
    return values ? saveValues(values) : false
  }

  const onSubmit = form.handleSubmit(
    async (values) => {
      if (await saveValues(values)) toast.success(t('storeTheme.toast.saved'))
    },
    onInvalid,
  )

  const onConflict = async (choice: 'theirs' | 'mine') => {
    const mine = conflict
    setResolving(true)
    try {
      const latest = await fetchThemeDraft()
      if (choice === 'theirs' || !mine) {
        queryClient.setQueryData(storefrontKeys.themeDraft, latest)
        form.reset(toFormValues(latest.settings))
        setConflict(null)
        toast.success(t('storeTheme.toast.loadedLatest'))
      } else {
        setConflict(null)
        if (await saveValues(mine, latest.draft_revision, latest.settings)) toast.success(t('storeTheme.toast.saved'))
      }
    } catch (error) {
      toast.error(error instanceof Error ? errorMessage(error) : t('storeTheme.toast.loadLatestFailed'))
    } finally {
      setResolving(false)
    }
  }

  const onPreview = async () => {
    // Open the tab now (popup blockers allow it during the click), point it at the preview once saved.
    const tab = window.open('', '_blank')
    if (!(await saveIfDirty())) {
      tab?.close()
      return
    }
    const url = queryClient.getQueryData<ThemeDraft>(storefrontKeys.themeDraft)?.preview_url ?? draft.preview_url ?? DRAFT_PREVIEW_URL
    if (tab) tab.location.href = url
    else window.open(url, '_blank', 'noopener')
  }

  const onPublish = async (note: string | null, options: { cancelSchedule?: boolean } = {}) => {
    if (!(await saveIfDirty())) return
    try {
      await publish.mutateAsync({ note, ...options })
      setPublishing(false)
      toast.success(t('storeTheme.toast.published'))
    } catch (error) {
      toast.error(error instanceof Error ? errorMessage(error) : t('storeTheme.toast.publishFailed'))
    }
  }

  /** B11 "Publish later": the saved draft goes live at `publishAt` (it replaces a pending plan). */
  const onSchedule = async (publishAt: string, note: string | null) => {
    if (!(await saveIfDirty())) return
    try {
      const result = await scheduleMutation.mutateAsync({ publish_at: publishAt, note })
      setPublishing(false)
      toast.success(t('storeTheme.toast.scheduled', { when: formatStoreTime(themeScheduleOf(result)?.publish_at ?? publishAt, timeZone) }))
    } catch (error) {
      toast.error(error instanceof Error ? errorMessage(error) : t('storeTheme.toast.scheduleFailed'))
    }
  }

  const onCancelSchedule = async () => {
    try {
      await cancelMutation.mutateAsync()
      toast.success(t('storeTheme.toast.cancelled', { when: formatStoreTime(themeSchedule?.publish_at, timeZone) }))
    } catch (error) {
      if (error instanceof ApiError && error.code === 'NOTHING_SCHEDULED') toast.info(t('storeTheme.toast.nothingScheduled'))
      else toast.error(error instanceof Error ? errorMessage(error) : t('storeTheme.toast.cancelFailed'))
    }
  }

  const onDiscard = async () => {
    if (!draft.has_unpublished_changes) {
      form.reset(toFormValues(draft.settings))
      setDiscarding(false)
      return
    }
    try {
      const result = await discard.mutateAsync()
      form.reset(toFormValues(result.settings))
      setDiscarding(false)
      toast.success(t('storeTheme.toast.discarded'))
    } catch (error) {
      toast.error(error instanceof Error ? errorMessage(error) : t('storeTheme.toast.discardFailed'))
    }
  }

  const onRestore = async (version: ThemeVersion) => {
    try {
      const result = await restore.mutateAsync(version.id)
      form.reset(toFormValues(result.settings))
      setHistory(false)
      toast.success(t('storeTheme.toast.restored', { number: String(version.number) }))
    } catch (error) {
      toast.error(error instanceof Error ? errorMessage(error) : t('storeTheme.toast.restoreFailed'))
    }
  }

  // Unsaved guard: leaving the page (in the app or the browser) with unsaved edits asks first.
  useEffect(() => {
    if (!isDirty) return
    const onBeforeUnload = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [isDirty])
  const blocker = useBlocker(useCallback(({ currentLocation, nextLocation }) => isDirty && currentLocation.pathname !== nextLocation.pathname, [isDirty]))

  const [colors, palette, typography, shape, announcementEnabled, announcementText, announcementForeground, announcementBackground, productLayout] = useWatch({
    control,
    name: ['colors', 'palette', 'typography', 'shape', 'announcement.enabled', 'announcement.text', 'announcement.foreground', 'announcement.background', 'layout.product'],
  })
  const panelSettings: ThemeSettings = { ...draft.settings, colors, palette, typography, shape }
  const logoMediaId = useWatch({ control, name: 'logo_media_id' })
  const logoHeight = useWatch({ control, name: 'logo_height' })
  // FW: with full width on, the content width is not used (kept for when it is turned off).
  const fullWidth = useWatch({ control, name: 'layout.full_width' })

  /**
   * B21 "Get colours from my logo": the chosen palette goes into the form and the draft is saved
   * (never published). The toast's Undo puts the previous colours back and saves again.
   */
  const onUseLogoColours = async (picked: PaletteColors): Promise<boolean> => {
    const previous = form.getValues('colors')
    form.setValue('colors', applyPalette(previous, { key: 'logo', name: 'Logo', description: '', colors: picked }), { shouldDirty: true, shouldValidate: form.formState.isSubmitted })
    let values: ThemeFormValues | null = null
    await form.handleSubmit(
      (v) => {
        values = v
      },
      onInvalid,
    )()
    if (!values || !(await saveValues(values))) return false
    toast.success(t('storeTheme.toast.logoColours'), {
      action: {
        label: t('storeTheme.toast.undo'),
        onClick: () => {
          // The latest draft (the save above moved its revision on).
          const latest = queryClient.getQueryData<ThemeDraft>(storefrontKeys.themeDraft) ?? draft
          form.setValue('colors', previous, { shouldDirty: true })
          void saveValues(form.getValues(), latest.draft_revision, latest.settings).then((ok) => ok && toast.success(t('storeTheme.toast.coloursBack')))
        },
      },
    })
    return true
  }
  const panelErrors = Object.assign({}, ...GLOBAL_STYLE_KEYS.map((key) => flattenErrors(errors[key] as FieldErrors | undefined, key)), errors.palette?.message ? { palette: errors.palette.message } : {}) as Record<string, string>

  const onPanelChange = (next: ThemeSettings) => {
    const current: Record<string, unknown> = { colors, palette, typography, shape }
    for (const key of GLOBAL_STYLE_KEYS) {
      if (next[key] !== current[key]) form.setValue(key, next[key] as never, { shouldDirty: true, shouldValidate: form.formState.isSubmitted })
    }
  }

  const busy = save.isPending || publish.isPending || scheduleMutation.isPending || cancelMutation.isPending || discard.isPending || resolving
  const status = isDirty ? 'unsaved' : draft.has_unpublished_changes ? 'draft' : 'live'

  return (
    <PageForm errors={wrongItems(errors)} onSubmit={onSubmit} noValidate className="flex flex-col gap-3 sm:gap-6">
      <PagePart id="status">
        <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-muted/40 px-4 py-3 text-sm" role="status" aria-label={t('storeTheme.status.label')} data-testid="theme-status">
          <PageItem id="state">
            {status === 'unsaved' ? <Badge variant="warning">{t('storeTheme.status.unsaved')}</Badge> : status === 'draft' ? <Badge variant="secondary">{t('storeTheme.status.draft')}</Badge> : <Badge variant="success">{t('storeTheme.status.live')}</Badge>}
          </PageItem>
          <PageItem id="note">
            <span className="text-muted-foreground">
              {t(status === 'live' ? 'storeTheme.status.liveText' : 'storeTheme.status.draftText')}
              {draft.published && ` ${t('storeTheme.status.liveVersion', { number: String(draft.published.number) })}`}
            </span>
          </PageItem>
          <PageItem id="schedule">
            <span className="ml-auto">
              <ScheduleChip schedule={themeSchedule} timeZone={timeZone} canChange={canManage && canPublish} noun="theme" onCancel={onCancelSchedule} onReschedule={() => setPublishing(true)} />
            </span>
          </PageItem>
        </div>
      </PagePart>

      <PageFieldset disabled={!canManage} className="flex flex-col gap-3 sm:gap-6">
        <GlobalStylesPanel settings={panelSettings} onChange={onPanelChange} disabled={!canManage} errors={panelErrors} />

        <PageLayout className="grid gap-3 sm:gap-6 xl:grid-cols-2">
          <PagePart id="logo"><FoldCard id="theme-logo" className="xl:col-span-2">
            <CardHeader>
              <FoldHead title={t('storeTheme.branding.title')} description={t('storeTheme.branding.description')} />
            </CardHeader>
            <PageFields as={CardContent} className="grid gap-4 sm:grid-cols-2">
              <PageItem id="logo_media_id">{(words) => <div className="flex flex-col gap-1.5">
                <Label>{words(t('storeTheme.branding.logo'))}</Label>
                <Controller control={control} name="logo_media_id" render={({ field }) => <MediaField value={field.value} onChange={field.onChange} title={t('storeTheme.branding.chooseLogo')} disabled={!canManage} />} />
              </div>}</PageItem>
              <PageItem id="favicon_media_id">{(words) => <div className="flex flex-col gap-1.5">
                <Label>{words(t('storeTheme.branding.favicon'))}</Label>
                <Controller control={control} name="favicon_media_id" render={({ field }) => <MediaField value={field.value} onChange={field.onChange} title={t('storeTheme.branding.chooseFavicon')} disabled={!canManage} />} />
              </div>}</PageItem>
              {logoMediaId && (
                <PageItem id="logo_height">{(words, help) => <fieldset className="flex flex-col gap-3 sm:col-span-2" data-testid="logo-size">
                  <legend className="text-sm font-medium">{words(t('storeTheme.branding.logoSize'))}</legend>
                  <p className="text-sm text-muted-foreground">{help(t('storeTheme.branding.logoSizeHint'))}</p>
                  <div className="grid gap-4 sm:grid-cols-2">
                    {(['desktop', 'mobile'] as const).map((device) => (
                      <FormField
                        key={device}
                        label={t(device === 'desktop' ? 'storeTheme.branding.logoHeightDesktop' : 'storeTheme.branding.logoHeightMobile')}
                        error={errors.logo_height?.[device]?.message}
                        hint={`${LOGO_HEIGHT_LIMITS[device].min}–${LOGO_HEIGHT_LIMITS[device].max} px`}
                      >
                        <Input
                          type="number"
                          inputMode="numeric"
                          min={LOGO_HEIGHT_LIMITS[device].min}
                          max={LOGO_HEIGHT_LIMITS[device].max}
                          step={1}
                          placeholder={t('storeTheme.branding.logoHeightDefault')}
                          {...register(`logo_height.${device}`, { setValueAs: (v: unknown) => (v === '' || v === null || v === undefined ? null : Number(v)) })}
                        />
                      </FormField>
                    ))}
                  </div>
                  <PageItem id="reset_height">
                    {(own) => (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="self-start"
                        disabled={!canManage || (logoHeight.desktop === null && logoHeight.mobile === null)}
                        onClick={() => form.setValue('logo_height', { desktop: null, mobile: null }, { shouldDirty: true, shouldValidate: form.formState.isSubmitted })}
                      >
                        {own(t('storeTheme.branding.logoSizeReset'))}
                      </Button>
                    )}
                  </PageItem>
                </fieldset>}</PageItem>
              )}
            </PageFields>
          </FoldCard></PagePart>

          <PagePart id="logo_colours"><FoldCard id="theme-logo-colours" className="xl:col-span-2" data-testid="logo-colours-card">
            <CardHeader>
              <FoldHead title={t('storeTheme.logoCard.title')} description={t('storeTheme.logoCard.description')} />
            </CardHeader>
            <CardContent>
              <LogoColours
                logoMediaId={logoMediaId}
                onUse={onUseLogoColours}
                disabled={!canManage || busy}
                headingFont={FONT_FAMILIES[typography.heading_font]}
                bodyFont={FONT_FAMILIES[typography.body_font]}
                buttonRadius={BUTTON_RADII[shape.button_style]}
              />
            </CardContent>
          </FoldCard></PagePart>

          <PagePart id="width"><FoldCard id="theme-width" className="xl:col-span-2">
            <CardHeader>
              <FoldHead title={t('storeTheme.width.title')} description={t('storeTheme.width.description')} />
            </CardHeader>
            <PageFields as={CardContent} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <PageFields className="flex flex-col gap-4 sm:col-span-2 lg:col-span-1">
                <PageItem id="full_width">
                  {(words, help) => (
                    <Controller control={control} name="layout.full_width" render={({ field }) => (
                      <div className="flex items-start gap-2">
                        <Switch id="full-width" checked={field.value} onCheckedChange={field.onChange} disabled={!canManage} aria-describedby="full-width-hint" />
                        <div className="flex flex-col gap-1">
                          <Label htmlFor="full-width">{words(t('storeTheme.width.full'))}</Label>
                          <p id="full-width-hint" className="text-sm text-muted-foreground">{help(t('storeTheme.width.fullHint'))}</p>
                        </div>
                      </div>
                    )} />
                  )}
                </PageItem>
                <PageItem id="sticky_header">
                  {(words) => (
                    <Controller control={control} name="layout.sticky_header" render={({ field }) => (
                      <div className="flex items-center gap-2">
                        <Switch id="sticky-header" checked={field.value} onCheckedChange={field.onChange} disabled={!canManage} />
                        <Label htmlFor="sticky-header">{words(t('storeTheme.width.sticky'))}</Label>
                      </div>
                    )} />
                  )}
                </PageItem>
              </PageFields>
              <FormField name="container_width" label={t('storeTheme.width.content')} error={errors.layout?.container_width?.message} hint={fullWidth ? t('storeTheme.width.contentOff') : '960–1440'}>
                {/* FW: readOnly (not disabled) so the value is still saved for when Full width is turned off. */}
                <Input
                  type="number"
                  min={960}
                  max={1440}
                  step={10}
                  readOnly={fullWidth}
                  aria-disabled={fullWidth || undefined}
                  className={cn(fullWidth && 'cursor-not-allowed opacity-50')}
                  {...register('layout.container_width', { valueAsNumber: true })}
                />
              </FormField>
              <PageItem id="size_guide_width">
                {(words, help) => (
                  <Controller control={control} name="layout.size_guide_width" render={({ field }) => (
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="size-guide-width">{words(t('storeTheme.width.sizeGuide'))}</Label>
                      <Select value={field.value} onValueChange={field.onChange} disabled={!canManage}>
                        <SelectTrigger id="size-guide-width" className="w-full" aria-describedby="size-guide-width-hint"><SelectValue /></SelectTrigger>
                        <SelectContent>{SIZE_GUIDE_WIDTHS.map((o) => <SelectItem key={o} value={o}>{t(`storeTheme.width.sizeGuide.${o}`)}</SelectItem>)}</SelectContent>
                      </Select>
                      <p id="size-guide-width-hint" className="text-sm text-muted-foreground">{help(t('storeTheme.width.sizeGuideHint'))}</p>
                    </div>
                  )} />
                )}
              </PageItem>
            </PageFields>
          </FoldCard></PagePart>

          <PagePart id="layout"><FoldCard id="theme-layout" className="xl:col-span-2">
            <CardHeader>
              <FoldHead title={t('storeTheme.layout.title')} description={t('storeTheme.layout.description')} />
            </CardHeader>
            <PageFields as={CardContent} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {LAYOUT_FIELDS.map((key) => (
                <PageItem key={key} id={key}>
                  {(words, help) => (
                    <Controller control={control} name={`layout.${key}`} render={({ field }) => (
                      <div className="flex flex-col gap-1.5">
                        <Label htmlFor={`layout-${key}`}>{words(t(`storeTheme.layout.${key}`))}</Label>
                        <Select value={field.value} onValueChange={field.onChange} disabled={!canManage}>
                          <SelectTrigger id={`layout-${key}`} className="w-full" aria-describedby={`layout-${key}-hint`}><SelectValue /></SelectTrigger>
                          <SelectContent>{(LAYOUT_OPTIONS[key] as readonly string[]).map((o) => <SelectItem key={o} value={o}>{enumLabel(t, `storeTheme.layout.${key}`, o)}</SelectItem>)}</SelectContent>
                        </Select>
                        <p id={`layout-${key}-hint`} className={errors.layout?.[key] ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}>{errors.layout?.[key]?.message ?? help(t(`storeTheme.layout.${key}.hint`))}</p>
                      </div>
                    )} />
                  )}
                </PageItem>
              ))}
            </PageFields>
          </FoldCard></PagePart>

          <PagePart id="dark_mode">
            <Controller control={control} name="dark_mode" render={({ field }) => <DarkModeCard className="xl:col-span-2" value={field.value} onChange={field.onChange} colors={colors} disabled={!canManage} />} />
          </PagePart>

          <PagePart id="effects">
            <Controller control={control} name="effects" render={({ field }) => <CartEffectsCard className="xl:col-span-2" value={field.value} onChange={field.onChange} disabled={!canManage} />} />
          </PagePart>

          {productLayout !== undefined && (
            <PagePart id="product"><div className="xl:col-span-2">
              <Controller control={control} name="layout.product" render={({ field }) => (
                <ProductLayoutFields
                  value={field.value}
                  onChange={field.onChange}
                  disabled={!canManage}
                  errors={{
                    gallery: errors.layout?.product?.gallery?.message,
                    thumbnails: errors.layout?.product?.thumbnails?.message,
                    sticky_summary: errors.layout?.product?.sticky_summary?.message,
                    details: errors.layout?.product?.details?.message,
                  }}
                />
              )} />
            </div></PagePart>
          )}

          <PagePart id="announcement"><FoldCard id="theme-announcement">
            <CardHeader>
              <FoldHead title={t('storeTheme.announcement.title')} description={t('storeTheme.announcement.description')} />
            </CardHeader>
            <PageFields as={CardContent} className="grid gap-4 sm:grid-cols-2">
              <PageItem id="announcement_enabled">
                {(words) => (
                  <WideController className="sm:col-span-2" control={control} name="announcement.enabled" render={({ field }) => (
                    <div className="flex items-center gap-2 sm:col-span-2">
                      <Switch id="announcement-enabled" checked={field.value} onCheckedChange={field.onChange} disabled={!canManage} />
                      <Label htmlFor="announcement-enabled">{words(t('storeTheme.announcement.show'))}</Label>
                    </div>
                  )} />
                )}
              </PageItem>
              <FormField name="announcement_text" label={t('storeTheme.announcement.text')} error={errors.announcement?.text?.message} className="sm:col-span-2" hint={announcementEnabled ? undefined : t('storeTheme.announcement.hidden')}>
                <Input maxLength={ANNOUNCEMENT_TEXT_MAX} {...register('announcement.text')} />
              </FormField>
              <PageItem id="announcement_translations">
                <WideController className="sm:col-span-2" control={control} name="announcement.translations.bn" render={({ field }) => (
                  <BanglaTranslations
                    className="sm:col-span-2"
                    fields={[{ name: 'text', label: t('storeTheme.announcement.textLabel'), base: announcementText, max: ANNOUNCEMENT_TEXT_MAX }]}
                    value={field.value}
                    onChange={field.onChange}
                    errors={rhfBnErrors(errors.announcement?.translations)}
                    disabled={!canManage}
                  />
                )} />
              </PageItem>
              <FormField name="announcement_link" label={t('storeTheme.announcement.link')} error={errors.announcement?.link?.message} hint={t('storeTheme.announcement.linkHint')} className="sm:col-span-2">
                <Input {...register('announcement.link')} />
              </FormField>
              <PageItem id="announcement_background">
                {(words) => (
                  <Controller control={control} name="announcement.background" render={({ field }) => <ColorField label={words(t('storeTheme.announcement.background'))} value={field.value} onChange={field.onChange} error={errors.announcement?.background?.message} disabled={!canManage} />} />
                )}
              </PageItem>
              <PageItem id="announcement_foreground">
                {(words) => (
                  <Controller control={control} name="announcement.foreground" render={({ field }) => <ColorField label={words(t('storeTheme.announcement.foreground'))} value={field.value} onChange={field.onChange} error={errors.announcement?.foreground?.message} disabled={!canManage} />} />
                )}
              </PageItem>
              <PageItem id="readability"><AnnouncementContrast className="sm:col-span-2" foreground={announcementForeground} background={announcementBackground} /></PageItem>
              <FormField name="announcement_starts_at" label={t('storeTheme.announcement.from')} error={errors.announcement?.starts_at?.message}>
                <Input type="datetime-local" {...register('announcement.starts_at')} />
              </FormField>
              <FormField name="announcement_ends_at" label={t('storeTheme.announcement.until')} error={errors.announcement?.ends_at?.message}>
                <Input type="datetime-local" {...register('announcement.ends_at')} />
              </FormField>
            </PageFields>
          </FoldCard></PagePart>

          <PagePart id="footer"><FoldCard id="theme-footer">
            <CardHeader>
              <FoldHead title={t('storeTheme.footer.title')} description={t('storeTheme.footer.description')} />
            </CardHeader>
            <PageFields as={CardContent} className="grid gap-4 sm:grid-cols-2">
              <FormField name="footer_about" label={t('storeTheme.footer.about')} error={errors.footer?.about?.message} className="sm:col-span-2"><Textarea rows={3} maxLength={500} {...register('footer.about')} /></FormField>
              <FormField name="footer_copyright" label={t('storeTheme.footer.copyright')} error={errors.footer?.copyright?.message} className="sm:col-span-2"><Input maxLength={200} {...register('footer.copyright')} /></FormField>
              <FormField name="footer_email" label={t('storeTheme.footer.email')} error={errors.footer?.contact?.email?.message}><Input type="email" {...register('footer.contact.email')} /></FormField>
              <FormField name="footer_phone" label={t('storeTheme.footer.phone')} error={errors.footer?.contact?.phone?.message}><Input type="tel" {...register('footer.contact.phone')} /></FormField>
              <FormField name="footer_address" label={t('storeTheme.footer.address')} error={errors.footer?.contact?.address?.message} className="sm:col-span-2"><Input {...register('footer.contact.address')} /></FormField>
              {SOCIAL_NETWORKS.map((n) => (
                <FormField key={n} name={socialItem(n)} label={SOCIAL_LABELS[n]} error={errors.footer?.social?.[n]?.message}>
                  <Input type="url" placeholder="https://" {...register(`footer.social.${n}`)} />
                </FormField>
              ))}
              <PageItem id="payment_logos">
                {(words) => (
                  <div className="flex flex-col gap-1.5 sm:col-span-2">
                    <Label>{words(t('storeTheme.footer.paymentLogos'))}</Label>
                    <Controller control={control} name="footer.payment_logo_media_ids" render={({ field }) => <PaymentLogos value={field.value} onChange={field.onChange} disabled={!canManage} />} />
                    {errors.footer?.payment_logo_media_ids?.message && <p className="text-sm text-destructive">{errors.footer.payment_logo_media_ids.message}</p>}
                  </div>
                )}
              </PageItem>
            </PageFields>
          </FoldCard></PagePart>
        </PageLayout>
      </PageFieldset>

      <PagePart id="actions">
        <PageItems className="sticky bottom-0 z-10 flex flex-wrap items-center justify-end gap-2 border-t bg-background/95 py-3 backdrop-blur" data-testid="theme-actions">
          <PageItem id="state">
            <span className="mr-auto text-sm text-muted-foreground" aria-live="polite">
              {t(isDirty ? 'storeTheme.status.unsaved' : draft.has_unpublished_changes ? 'storeTheme.actions.draftSaved' : 'storeTheme.actions.nothing')}
            </span>
          </PageItem>
          <PageItem id="history">
            {(words) => (
              <Button type="button" variant="ghost" onClick={() => setHistory(true)}>
                <HistoryIcon data-icon="inline-start" /> {words(t('storeTheme.actions.history'))}
              </Button>
            )}
          </PageItem>
          {canManage && (
            <PageItem id="discard">
              {(words) => (
                <Button type="button" variant="outline" disabled={busy || !(isDirty || draft.has_unpublished_changes)} onClick={() => setDiscarding(true)}>
                  {words(t('storeTheme.actions.discard'))}
                </Button>
              )}
            </PageItem>
          )}
          <PageItem id="preview">
            {(words) => (
              <Button type="button" variant="outline" disabled={busy} onClick={() => void onPreview()}>
                <ExternalLinkIcon data-icon="inline-start" /> {words(t('storeTheme.actions.preview'))}
              </Button>
            )}
          </PageItem>
          {canManage && (
            <PageItem id="save">
              {(words) => (
                <Button type="submit" variant={canPublish ? 'outline' : 'default'} disabled={busy || !isDirty}>
                  {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
                  {words(t('storeTheme.actions.save'))}
                </Button>
              )}
            </PageItem>
          )}
          {canManage && canPublish && (
            <PageItem id="publish">
              {(words) => (
                <Button type="button" disabled={busy || !(isDirty || draft.has_unpublished_changes)} onClick={() => setPublishing(true)}>
                  <UploadCloudIcon data-icon="inline-start" /> {words(t('storeTheme.actions.publish'))}
                </Button>
              )}
            </PageItem>
          )}
        </PageItems>
      </PagePart>

      <ThemePublishDialog
        open={publishing}
        onOpenChange={setPublishing}
        pending={busy}
        unsaved={isDirty}
        onPublish={(note, options) => void onPublish(note, options)}
        later={canPublish ? { timeZone, current: themeSchedule, onSchedule: (at, note) => void onSchedule(at, note) } : undefined}
      />
      <ThemeConflictDialog open={conflict !== null} pending={resolving} onChoose={(choice) => void onConflict(choice)} />
      <ThemeVersionsDialog open={history} onOpenChange={setHistory} liveNumber={draft.published?.number ?? null} canRestore={canManage} onRestore={onRestore} />
      <ConfirmDialog
        open={discarding}
        onOpenChange={(open) => !discard.isPending && setDiscarding(open)}
        title={t('storeTheme.discard.title')}
        description={t(draft.has_unpublished_changes ? 'storeTheme.discard.all' : 'storeTheme.discard.unsaved')}
        confirmLabel={t('storeTheme.actions.discard')}
        pending={discard.isPending}
        onConfirm={() => void onDiscard()}
      />
      <ConfirmDialog
        open={blocker.state === 'blocked'}
        onOpenChange={(open) => !open && blocker.state === 'blocked' && blocker.reset()}
        title={t('storeTheme.leave.title')}
        description={t('storeTheme.leave.text')}
        confirmLabel={t('storeTheme.leave.confirm')}
        onConfirm={() => blocker.state === 'blocked' && blocker.proceed()}
      />
    </PageForm>
  )
}

const PREVIEW_SWATCHES = ['primary', 'accent', 'highlight', 'sale', 'heading', 'canvas'] as const

const PRESET_COLUMNS_SM: Record<number, string> = { 2: 'sm:grid-cols-2', 3: 'sm:grid-cols-3' }
const PRESET_COLUMNS_XL: Record<number, string> = { 3: 'xl:grid-cols-3', 4: 'xl:grid-cols-4', 5: 'xl:grid-cols-5' }

/**
 * The columns of the preset list; never a row with one card. B11: ten presets (default + nine demo
 * looks) as 2 × 5 on wide screens. A count that divides by none of 5, 4 and 3 (eleven, with the
 * computers look) takes the widths that leave no card alone (3 + 3 + 3 + 2 and 4 + 4 + 3); in the
 * two columns of a phone the last card of an odd count spans the row.
 */
function presetColumns(count: number): string {
  if (count % 5 === 0) return 'sm:grid-cols-2 xl:grid-cols-5'
  if (count % 4 === 0) return 'sm:grid-cols-2 xl:grid-cols-4'
  if (count % 3 === 0) return 'sm:grid-cols-3'
  const fit = (first: number, ...others: number[]) => [first, ...others].find((columns) => count % columns !== 1) ?? first
  return cn(PRESET_COLUMNS_SM[fit(3, 2)], PRESET_COLUMNS_XL[fit(4, 5, 3)], count % 2 === 1 && 'max-sm:[&>*:last-child]:col-span-2')
}

/** A preset as a selectable card: a miniature of its colours, heading font and buttons. */
/**
 * A built-in preset's name and description: in English as the server sends them; in Bangla by key
 * (a preset the dictionary doesn't know keeps the server's words).
 */
function presetText({ t, locale }: Pick<I18n, 't' | 'locale'>, preset: Pick<ThemePreset, 'key' | 'name' | 'description'>): { name: string; description: string } {
  if (locale === 'en' || !(THEME_PRESETS as readonly string[]).includes(preset.key)) return { name: preset.name, description: preset.description }
  return { name: t(`storeTheme.preset.${preset.key}.name`), description: t(`storeTheme.preset.${preset.key}.description`) }
}

function PresetOption({ preset, checked, current, disabled, onSelect }: { preset: ThemePreset; checked: boolean; current: boolean; disabled: boolean; onSelect: () => void }) {
  const i18n = useI18n()
  const { t } = i18n
  const text = presetText(i18n, preset)
  const { colors, typography, shape } = preset.theme
  const descriptionId = `preset-${preset.key}-description`
  const buttonRadius = shape.button_style === 'pill' ? '9999px' : shape.button_style === 'rounded' ? '0.375rem' : '0'
  // Only the fonts this card shows are downloaded (B10: no font is bundled with the admin up front).
  useEffect(() => {
    void loadFont(typography.heading_font)
    void loadFont(typography.body_font)
  }, [typography.heading_font, typography.body_font])

  return (
    <label
      className="group relative flex cursor-pointer flex-col overflow-hidden rounded-lg border bg-card transition hover:border-primary/60 has-[:checked]:border-primary has-[:checked]:ring-2 has-[:checked]:ring-primary/30 has-[:disabled]:cursor-default has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring"
      data-testid={`preset-${preset.key}`}
    >
      <input type="radio" name="theme-preset" value={preset.key} checked={checked} onChange={onSelect} disabled={disabled} aria-label={text.name} aria-describedby={descriptionId} className="sr-only" />
      <div aria-hidden className="flex h-24 flex-col justify-between p-3 sm:h-28 sm:p-4" style={{ background: colors.canvas, borderBottom: `4px solid ${colors.primary}` }}>
        <div className="flex items-start justify-between gap-2">
          <span className="text-3xl leading-none sm:text-4xl" style={{ fontFamily: FONT_FAMILIES[typography.heading_font], color: colors.heading, fontWeight: 600 }}>
            Aa
          </span>
          <span className="px-3 py-1 text-[0.65rem] font-semibold max-sm:hidden" style={{ background: colors.button ?? colors.primary, color: colors.button_foreground ?? colors.primary_foreground, borderRadius: buttonRadius, fontFamily: FONT_FAMILIES[typography.body_font] }}>
            {t('storeTheme.preset.sample')}
          </span>
        </div>
        <div className="flex gap-1.5">
          {PREVIEW_SWATCHES.map((c) => (
            <span key={c} className="size-4 rounded-full border border-black/10 sm:size-5" style={{ background: colors[c] }} />
          ))}
        </div>
      </div>
      <div className="flex flex-1 flex-col gap-1 p-3 sm:p-4">
        <span className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 font-medium">
          {text.name}
          {current && <Badge variant="secondary">{t('storeTheme.preset.current')}</Badge>}
        </span>
        {/* UX2: on phones two looks fit beside each other, so only the name shows (the text is still read out). */}
        <span id={descriptionId} className="text-sm text-muted-foreground max-sm:hidden">{text.description}</span>
        <span className="mt-1 text-xs text-muted-foreground max-sm:hidden">
          {FONT_LABELS[typography.heading_font]?.split(' (')[0]} · {FONT_LABELS[typography.body_font]?.split(' (')[0]}
        </span>
      </div>
      {checked && (
        <span aria-hidden className="absolute top-2 right-2 grid size-6 place-items-center rounded-full bg-primary text-primary-foreground">
          <CheckIcon className="size-4" />
        </span>
      )}
    </label>
  )
}

/**
 * The preset gallery: choose a complete look and apply it to the draft after a confirmation.
 * Applying replaces colours, fonts, shape and layout; the logo, favicon, announcement and footer
 * content stay. The store changes when the draft is published.
 */
function PresetCard({ draft, canManage }: { draft: ThemeDraft; canManage: boolean }) {
  const i18n = useI18n()
  const { t } = i18n
  const presets = useThemePresetsQuery()
  const apply = useApplyThemePresetMutation()
  const current: ThemePresetKey = draft.settings.preset ?? 'default'
  const [selected, setSelected] = useState<ThemePresetKey>(current)
  const [confirming, setConfirming] = useState(false)
  const chosen = presets.data?.find((p) => p.key === selected)
  const chosenName = chosen ? presetText(i18n, chosen).name : ''

  const onConfirm = () => {
    if (!chosen) return
    apply.mutate(chosen.key, {
      onSuccess: () => {
        setConfirming(false)
        toast.success(t('storeTheme.preset.applied', { name: chosenName }))
      },
      onError: (e) => {
        setConfirming(false)
        toast.error(errorMessage(e))
      },
    })
  }

  return (
    <FoldCard id="theme-preset">
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-1.5">
          <FoldHead title={t('storeTheme.preset.title')} description={t('storeTheme.preset.description')} />
        </div>
        <PageItem id="view_store">
          {(words) => (
            <Button asChild variant="outline">
              <a href="/?preview=1" target="_blank" rel="noreferrer"><ExternalLinkIcon data-icon="inline-start" /> {words(t('storeTheme.preset.viewStore'))}</a>
            </Button>
          )}
        </PageItem>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {presets.isPending ? (
          <LoadingState rows={2} label={t('storeTheme.preset.loading')} />
        ) : presets.error ? (
          <ErrorState error={presets.error} onRetry={() => presets.refetch()} />
        ) : (
          <div role="radiogroup" aria-label={t('storeTheme.preset.list')} className={cn('grid grid-cols-2 gap-3 sm:gap-4', presetColumns(presets.data.length))}>
            {presets.data.map((preset) => (
              <PresetOption key={preset.key} preset={preset} checked={selected === preset.key} current={current === preset.key} disabled={!canManage || apply.isPending} onSelect={() => setSelected(preset.key)} />
            ))}
          </div>
        )}
        {canManage && presets.data && (
          <div className="flex flex-wrap items-center justify-end gap-3">
            {apply.isError && <p role="alert" className="text-sm text-destructive">{errorMessage(apply.error)}</p>}
            <PageItem id="apply">
              {(words) => (
                <Button type="button" disabled={!chosen || apply.isPending} onClick={() => setConfirming(true)}>
                  {apply.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
                  {words(t('storeTheme.preset.apply'))}
                </Button>
              )}
            </PageItem>
          </div>
        )}
      </CardContent>
      <ConfirmDialog
        open={confirming}
        onOpenChange={(open) => !apply.isPending && setConfirming(open)}
        title={t('storeTheme.preset.confirmTitle', { name: chosenName })}
        description={t('storeTheme.preset.confirmText')}
        confirmLabel={t('storeTheme.preset.apply')}
        destructive={false}
        pending={apply.isPending}
        onConfirm={onConfirm}
      />
    </FoldCard>
  )
}

function CustomCssCard({ draft }: { draft: ThemeDraft }) {
  const t = useT()
  const save = useSaveCustomCssMutation()
  const [css, setCss] = useState(draft.custom_css ?? '')
  const [error, setError] = useState<string | undefined>()

  return (
    <FoldCard id="theme-css">
      <CardHeader>
        <FoldHead title={t('storeTheme.css.title')} description={t('storeTheme.css.description')} />
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <FormField name="custom_css" label="CSS" error={error} hint={t('storeTheme.css.size', { used: new TextEncoder().encode(css).length.toLocaleString() })}>
          <Textarea rows={8} spellCheck={false} className="font-mono text-xs" value={css} onChange={(e) => setCss(e.target.value)} />
        </FormField>
        <PageItem id="save_css">
          {(words) => (
            <Button
              type="button"
              className="self-start"
              disabled={save.isPending || css === (draft.custom_css ?? '')}
              onClick={() => {
                setError(undefined)
                save.mutate(css.trim() ? css : null, {
                  onSuccess: () => toast.success(t('storeTheme.css.saved')),
                  onError: (e) => setError(errorMessage(e)),
                })
              }}
            >
              {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
              {words(t('storeTheme.css.save'))}
            </Button>
          )}
        </PageItem>
      </CardContent>
    </FoldCard>
  )
}

export function ThemePage() {
  const t = useT()
  const can = useCan()
  const draft = useThemeDraftQuery()
  const shows = usePartShows()
  const sections = [
    { id: 'theme-preset', part: 'preset', label: t('storeTheme.preset.title') },
    { id: 'theme-palettes', part: 'palettes', label: t('storeTheme.palettes.title') },
    { id: 'theme-colours', part: 'colours', label: t('storeTheme.colours.title') },
    { id: 'theme-fonts', part: 'fonts', label: t('storeTheme.fonts.title') },
    { id: 'theme-buttons', part: 'buttons', label: t('storeTheme.buttons.title') },
    { id: 'theme-logo', part: 'logo', label: t('storeTheme.branding.title') },
    { id: 'theme-width', part: 'width', label: t('storeTheme.width.title') },
    { id: 'theme-layout', part: 'layout', label: t('storeTheme.layout.title') },
    { id: 'theme-dark', part: 'dark_mode', label: t('storeTheme.darkMode.title') },
    { id: 'theme-cart', part: 'effects', label: t('storeTheme.cart.title') },
    ...(hasProductLayout(draft.data?.settings) ? [{ id: 'theme-product', part: 'product', label: t('storeTheme.product.title') }] : []),
    { id: 'theme-announcement', part: 'announcement', label: t('storeTheme.announcement.title') },
    { id: 'theme-footer', part: 'footer', label: t('storeTheme.footer.title') },
    ...(can('storefront.custom_css') ? [{ id: 'theme-css', part: 'css', label: t('storeTheme.css.title') }] : []),
  ].filter((section) => shows(section.part))

  return (
    <div className="flex flex-col gap-6">
      <StorefrontHeader />
      {draft.isPending ? (
        <PagePart id="preset"><LoadingState rows={6} label={t('storeTheme.loading')} /></PagePart>
      ) : draft.error ? (
        <PagePart id="preset"><ErrorState error={draft.error} onRetry={() => draft.refetch()} /></PagePart>
      ) : (
        <>
          {/* UX2: the page is long, so its menu stays in view. */}
          <PagePart id="sections">
            <div className="sticky top-topbar z-20 -my-2 border-b bg-background/95 py-2 backdrop-blur">
              <JumpNav label={t('storeTheme.sections')} sections={sections} />
            </div>
          </PagePart>
          <PagePart id="preset"><PresetCard draft={draft.data} canManage={can('storefront.manage')} /></PagePart>
          <ThemeEditor draft={draft.data} canManage={can('storefront.manage')} canPublish={can('storefront.publish')} />
          {can('storefront.custom_css') && <PagePart id="css"><CustomCssCard key={draft.data.custom_css ?? ''} draft={draft.data} /></PagePart>}
        </>
      )}
    </div>
  )
}
