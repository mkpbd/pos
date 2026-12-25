import { useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { ArrowLeftIcon, CodeIcon, ExternalLinkIcon, LayoutTemplateIcon, Loader2Icon, PenLineIcon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { CardHead } from '@/components/common/card-head'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { FormField } from '@/components/common/form-field'
import { PageHeader } from '@/components/common/page-header'
import { InDesignOrder, PageFields, PageForm, PageItem, PageLayout, PagePart } from '@/components/common/page-part'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { UnsavedGuard } from '@/components/common/unsaved-guard'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import {
  PAGE_TEMPLATE_LABELS,
  PAGE_TEMPLATES,
  useDeletePageMutation,
  usePageQuery,
  useSavePageMutation,
  type CmsPage,
  type CmsPageInput,
  type PageStatus,
  type PageTemplate,
} from '@/features/content/api'
import { RichTextEditor } from '@/features/content/components/rich-text-editor'
import { DesignedBadge, PageDesignAction } from '@/features/content/components/page-design'
import { usePageDesigns } from '@/features/content/page-designs'
import { PageStatusBadge } from '@/features/content/components/page-status-badge'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { fillStarter, PAGE_STARTERS, type PageStarterKey } from '@/features/content/page-starters'
import { useStartDocument } from '@/features/store-builder/pages/use-start-document'
import { slugify, SLUG_PATTERN } from '@/features/content/slug'
import { fromLocalInput, toLocalInput } from '@/features/storefront/schedule'
import { BanglaTranslations } from '@/features/translations/components/bangla-translations'
import { ContentAiTranslate } from '@/features/content/components/content-ai-translate'
import { bnErrors, plainText, readBn, toTranslationsInput, validateBn, type BnValues, type TranslationField } from '@/features/translations/translations'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'
import { ApiError } from '@/lib/api/client'
import { useBackTo } from '@/lib/use-url-filters'
import { fieldErrorMap } from '@/lib/forms'

/** Translatable page fields (E12b) with the base fields' limits. */
const PAGE_TRANSLATIONS = [
  { name: 'title', max: 160 },
  { name: 'body_html' },
  { name: 'seo_title', max: 160 },
  { name: 'seo_description', max: 300 },
] as const
const PAGE_TRANSLATION_NAMES = PAGE_TRANSLATIONS.map((f) => f.name)

type Draft = { title: string; slug: string; template: PageTemplate; status: PageStatus; publishAt: string; body: string; htmlMode: boolean; css: string; seoTitle: string; seoDescription: string; bn: BnValues }

/** CE1: words and minutes to read (about 200 words a minute) of the page text. */
function textStats(html: string): { words: number; minutes: number } {
  const text = plainText(html, Number.MAX_SAFE_INTEGER).trim()
  const words = text ? text.split(/\s+/).length : 0
  return { words, minutes: Math.max(1, Math.ceil(words / 200)) }
}

const toDraft = (p?: CmsPage): Draft => ({
  title: p?.title ?? '',
  slug: p?.slug ?? '',
  template: p?.template ?? 'default',
  status: p?.status ?? 'draft',
  publishAt: toLocalInput(p?.published_at ?? null),
  body: p?.body_html ?? '',
  htmlMode: p?.html_mode ?? false,
  css: p?.custom_css ?? '',
  seoTitle: p?.seo_title ?? '',
  seoDescription: p?.seo_description ?? '',
  bn: readBn(p?.translations, PAGE_TRANSLATION_NAMES),
})

function Editor({ page }: { page?: CmsPage }) {
  const t = useT()
  const navigate = useNavigate()
  // CM-02: back to the filtered list the page was opened from.
  const back = useBackTo('/content/pages')
  const save = useSavePageMutation()
  const remove = useDeletePageMutation()
  const [draft, setDraft] = useState<Draft>(() => toDraft(page))
  // UX-CM-01: the saved page, to tell unsaved edits (guarded on leaving) from what is stored.
  const [savedKey, setSavedKey] = useState(() => JSON.stringify(draft))
  const dirty = JSON.stringify(draft) !== savedKey
  const leavingRef = useRef(false)
  const [slugTouched, setSlugTouched] = useState(page !== undefined)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [deleting, setDeleting] = useState(false)
  const [toVisual, setToVisual] = useState(false)
  const [starting, setStarting] = useState<PageStarterKey | null>(null)
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }))
  const shopName = useAuth().organization?.name
  const stats = textStats(draft.body)
  /** CE1: fill the page from a ready-made one (asks first when something is written already). */
  const applyStarter = (key: PageStarterKey) => {
    const s = fillStarter(key, shopName)
    setSlugTouched(true)
    setErrors({})
    set({ title: s.title, slug: s.slug, body: s.body, htmlMode: false, seoTitle: s.seoTitle, seoDescription: s.seoDescription, bn: { ...draft.bn, ...s.bn } })
    setStarting(null)
    toast.success(t('content.pages.starter.filled'))
  }
  const hasText = !!(draft.title.trim() || draft.body || Object.values(draft.bn).some((v) => v.trim()))
  const can = useCan()
  // RP CP1 / CP2: HTML code needs storefront.custom_html, the page CSS storefront.custom_css (the server checks too).
  const canCode = can('storefront.custom_html')
  const canCss = can('storefront.custom_css')
  const codeLocked = draft.htmlMode && !canCode

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const local: Record<string, string> = {}
    if (!draft.title.trim()) local.title = t('content.titleRequired')
    if (!SLUG_PATTERN.test(draft.slug)) local.slug = t('content.pages.slugInvalid')
    Object.assign(local, validateBn(draft.bn, PAGE_TRANSLATIONS))
    if (Object.keys(local).length > 0) return setErrors(local)
    setErrors({})

    const input: CmsPageInput = {
      title: draft.title.trim(),
      slug: draft.slug,
      template: draft.template,
      status: draft.status,
      published_at: draft.status === 'published' ? fromLocalInput(draft.publishAt) : null,
      body_html: draft.body || null,
      seo_title: draft.seoTitle.trim() || null,
      seo_description: draft.seoDescription.trim() || null,
      translations: toTranslationsInput(draft.bn, PAGE_TRANSLATION_NAMES, page?.translations),
      ...(canCode ? { html_mode: draft.htmlMode } : {}),
      ...(canCss ? { custom_css: draft.css.trim() ? draft.css : null } : {}),
    }
    save.mutate(
      { id: page?.id, input },
      {
        onSuccess: (saved) => {
          toast.success(page ? t('content.pages.saved') : t('content.pages.created'))
          const next = toDraft(saved)
          setDraft(next)
          setSavedKey(JSON.stringify(next))
          // A new page moves to its own address: that is not leaving with unsaved edits.
          if (!page) leavingRef.current = true
          if (!page) void navigate(`/content/pages/${saved.id}`, { replace: true, state: { back } })
        },
        onError: (error) => {
          const code = error instanceof ApiError ? error.code : null
          if (code === 'CUSTOM_CSS_REJECTED') return setErrors({ custom_css: errorMessage(error) })
          const map = code === 'CUSTOM_HTML_FORBIDDEN' ? { form: t('content.pages.code.forbidden') } : code === 'CUSTOM_CSS_FORBIDDEN' ? { form: t('content.pages.css.forbidden') } : fieldErrorMap(error)
          setErrors(map)
          if (map.form) toast.error(map.form)
        },
      },
    )
  }

  const bnFields: TranslationField[] = [
    { name: 'title', label: t('content.titleLabel'), base: draft.title, max: 160 },
    // HTML code: a plain code box; left out while the code is locked (it is sent back unchanged).
    ...(codeLocked
      ? []
      : [draft.htmlMode ? { name: 'body_html', label: t('content.pages.bodyLabel'), base: draft.body, kind: 'textarea' as const, rows: 12 } : { name: 'body_html', label: t('content.pages.bodyLabel'), base: draft.body, kind: 'rich' as const, blocks: true }]),
    { name: 'seo_title', label: t('content.seoTitle'), base: draft.seoTitle, max: 160 },
    { name: 'seo_description', label: t('content.metaDescription'), base: draft.seoDescription, kind: 'textarea', rows: 3, max: 300 },
  ]

  return (
    <PageForm errors={errors} noValidate onSubmit={submit} className="flex flex-col gap-6">
      <UnsavedGuard when={dirty} leavingRef={leavingRef} />
      <PageHeader
        title={page ? page.title : t('content.pages.new')}
        description={page ? `/pages/${page.slug}` : t('content.pages.newDescription')}
        actions={
          <>
            <PageItem id="back">
              {(words) => (
                <Button asChild variant="ghost">
                  <Link to={back}><ArrowLeftIcon data-icon="inline-start" /> {words(t('content.pages.all'))}</Link>
                </Button>
              )}
            </PageItem>
            {page?.is_visible && (
              <PageItem id="view">
                {(words) => (
                  <Button asChild variant="outline">
                    <a href={`/pages/${page.slug}`} target="_blank" rel="noreferrer">
                      <ExternalLinkIcon data-icon="inline-start" /> {words(t('content.viewInStore'))}
                    </a>
                  </Button>
                )}
              </PageItem>
            )}
            <PageItem id="save">
              {(words) => (
                <Button type="submit" disabled={save.isPending}>
                  {save.isPending && <Loader2Icon className="animate-spin" data-icon="inline-start" />} {words(page ? t('content.pages.save') : t('content.pages.create'))}
                </Button>
              )}
            </PageItem>
          </>
        }
      />

      {!page && (
        <PagePart id="starters">
          <Card data-testid="page-starters">
            <CardHeader>
              <PageItem id="heading">
                {(words) => <CardTitle className="flex items-center gap-2"><LayoutTemplateIcon className="size-4" aria-hidden /> {words(t('content.pages.starter.title'))}</CardTitle>}
              </PageItem>
              <PageItem id="intro">{(words) => <CardDescription>{words(t('content.pages.starter.hint'))}</CardDescription>}</PageItem>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              <InDesignOrder>
                {PAGE_STARTERS.map((key) => (
                  <PageItem key={key} id={key}>
                    {(words) => (
                      <Button type="button" variant="outline" size="sm" onClick={() => (hasText ? setStarting(key) : applyStarter(key))}>
                        {words(t(`content.pages.starter.${key}`))}
                      </Button>
                    )}
                  </PageItem>
                ))}
              </InDesignOrder>
            </CardContent>
          </Card>
        </PagePart>
      )}

      <PageLayout className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <PagePart id="text">
          <Card>
            <PageFields as={CardContent} className="flex flex-col gap-4">
              <PageItem id="required_note">{(words) => <p className="-mb-2 text-sm text-muted-foreground">{words(t('common.requiredNote'))}</p>}</PageItem>
              <FormField name="title" label={t('content.titleLabel')} error={errors.title} required>
                <Input
                  maxLength={160}
                  value={draft.title}
                  onChange={(e) => set(slugTouched ? { title: e.target.value } : { title: e.target.value, slug: slugify(e.target.value) })}
                />
              </FormField>
              <FormField name="slug" label={t('content.address')} error={errors.slug} hint={t('content.addressShownAt', { path: `/pages/${draft.slug || 'your-address'}` })} required>
                <Input
                  maxLength={100}
                  spellCheck={false}
                  value={draft.slug}
                  onChange={(e) => {
                    setSlugTouched(true)
                    set({ slug: e.target.value.toLowerCase() })
                  }}
                />
              </FormField>
              <PageItem id="body_html">
                {(words) => (
                  <div className="flex flex-col gap-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Label htmlFor="page-body">{words(t('content.text'))}</Label>
                      {canCode && (
                        <div role="group" aria-label={t('content.pages.mode.label')} className="inline-flex rounded-md border p-0.5">
                          <Button type="button" size="sm" variant={draft.htmlMode ? 'ghost' : 'secondary'} aria-pressed={!draft.htmlMode} onClick={() => draft.htmlMode && setToVisual(true)}>
                            <PenLineIcon data-icon="inline-start" /> {t('content.pages.mode.visual')}
                          </Button>
                          <Button type="button" size="sm" variant={draft.htmlMode ? 'secondary' : 'ghost'} aria-pressed={draft.htmlMode} onClick={() => set({ htmlMode: true })}>
                            <CodeIcon data-icon="inline-start" /> {t('content.pages.mode.code')}
                          </Button>
                        </div>
                      )}
                    </div>
                    {draft.htmlMode ? (
                      <>
                        <Textarea
                          id="page-body"
                          aria-label={words(t('content.pages.bodyLabel'))}
                          aria-describedby="page-body-hint"
                          aria-invalid={!!errors.body_html}
                          className="min-h-80 font-mono text-sm"
                          spellCheck={false}
                          readOnly={codeLocked}
                          value={draft.body}
                          onChange={(e) => set({ body: e.target.value })}
                        />
                        <p id="page-body-hint" className="text-sm text-muted-foreground">{codeLocked ? t('content.pages.code.locked') : t('content.pages.code.hint')}</p>
                      </>
                    ) : (
                      <RichTextEditor id="page-body" tall blocks ai={{ title: draft.title }} label={words(t('content.pages.bodyLabel'))} value={draft.body} onChange={(body) => set({ body })} invalid={!!errors.body_html} />
                    )}
                    {stats.words > 0 && (
                      <p className="text-xs text-muted-foreground" data-testid="page-text-stats">{t('content.pages.textStats', { words: stats.words, minutes: stats.minutes })}</p>
                    )}
                    {errors.body_html && <p className="text-sm text-destructive">{errors.body_html}</p>}
                  </div>
                )}
              </PageItem>
              <PageItem id="translations">
                <BanglaTranslations
                  fields={bnFields}
                  value={draft.bn}
                  onChange={(bn) => set({ bn })}
                  actions={<ContentAiTranslate fields={bnFields} value={draft.bn} onChange={(bn) => set({ bn })} />}
                  errors={bnErrors(errors)}
                  copyFromEnglish
                />
              </PageItem>
            </PageFields>
          </Card>
        </PagePart>

        <PageLayout className="flex flex-col gap-6">
          <PagePart id="publishing">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center justify-between gap-2">
                  <PageItem id="heading">{(words) => `${words(t('content.publishing'))} `}</PageItem>
                  {page && <PageStatusBadge page={page} />}
                </CardTitle>
              </CardHeader>
              <PageFields as={CardContent} className="flex flex-col gap-4">
                <FormField name="status" label={t('content.status')}>
                  <Select value={draft.status} onValueChange={(v) => set({ status: v as PageStatus })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="draft">{t('content.pages.draftHidden')}</SelectItem>
                      <SelectItem value="published">{t('content.status.published')}</SelectItem>
                    </SelectContent>
                  </Select>
                </FormField>
                {draft.status === 'published' && (
                  <FormField name="published_at" label={t('content.publishAt')} error={errors.published_at} hint={t('content.pages.publishAtHint')}>
                    <Input type="datetime-local" value={draft.publishAt} onChange={(e) => set({ publishAt: e.target.value })} />
                  </FormField>
                )}
                <FormField name="template" label={t('content.pages.layout')}>
                  <Select value={draft.template} onValueChange={(v) => set({ template: v as PageTemplate })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {PAGE_TEMPLATES.map((key) => <SelectItem key={key} value={key}>{t(PAGE_TEMPLATE_LABELS[key])}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </FormField>
              </PageFields>
            </Card>
          </PagePart>

          <PagePart id="seo">
            <Card>
              <CardHead title={t('content.searchEngines')} description={t('content.pages.seoHint')} />
              <PageFields as={CardContent} className="flex flex-col gap-4">
                <FormField name="seo_title" label={t('content.seoTitle')} error={errors.seo_title}>
                  <Input maxLength={160} value={draft.seoTitle} onChange={(e) => set({ seoTitle: e.target.value })} />
                </FormField>
                <FormField name="seo_description" label={t('content.metaDescription')} error={errors.seo_description} hint={`${draft.seoDescription.length}/300`}>
                  <Textarea maxLength={300} rows={3} value={draft.seoDescription} onChange={(e) => set({ seoDescription: e.target.value })} />
                </FormField>
              </PageFields>
            </Card>
          </PagePart>

          {canCss && (
            <PagePart id="css">
              <Card>
                <CardHead title={t('content.pages.css.title')} description={t('content.pages.css.hint')} />
                <PageFields as={CardContent}>
                  <FormField name="custom_css" label={t('content.pages.css.label')} error={errors.custom_css}>
                    <Textarea className="min-h-40 font-mono text-sm" spellCheck={false} placeholder=".my-box { padding: 2rem; }" value={draft.css} onChange={(e) => set({ css: e.target.value })} />
                  </FormField>
                </PageFields>
              </Card>
            </PagePart>
          )}

          <PagePart id="design">
            <PageDesignCard page={page} />
          </PagePart>

          {page && (
            <PagePart id="delete">
              <PageItem id="delete">
                {(words) => (
                  <Button type="button" variant="ghost" className="self-start text-destructive" onClick={() => setDeleting(true)}>
                    <Trash2Icon data-icon="inline-start" /> {words(t('content.pages.delete'))}
                  </Button>
                )}
              </PageItem>
            </PagePart>
          )}
        </PageLayout>
      </PageLayout>

      <ConfirmDialog
        open={starting !== null}
        onOpenChange={(open) => !open && setStarting(null)}
        title={t('content.pages.starter.replaceTitle')}
        description={t('content.pages.starter.replaceDescription')}
        confirmLabel={t('content.pages.starter.replace')}
        destructive={false}
        onConfirm={() => starting && applyStarter(starting)}
      />

      <ConfirmDialog
        open={toVisual}
        onOpenChange={setToVisual}
        title={t('content.pages.code.toVisual.title')}
        description={t('content.pages.code.toVisual.description')}
        confirmLabel={t('content.pages.code.toVisual.confirm')}
        destructive={false}
        onConfirm={() => {
          set({ htmlMode: false })
          setToVisual(false)
        }}
      />

      {page && (
        <ConfirmDialog
          open={deleting}
          onOpenChange={setDeleting}
          title={t('content.pages.delete.title')}
          description={t('content.pages.delete.description')}
          confirmLabel={t('content.pages.delete')}
          pending={remove.isPending}
          onConfirm={() =>
            remove.mutate(page.id, {
              onSuccess: ({ designRemoved }) => {
                toast.success(designRemoved ? t('content.pages.deletedWithDesign') : t('content.pages.deleted'))
                leavingRef.current = true
                void navigate(back)
              },
              onError: (error) => {
                setDeleting(false)
                toast.error(errorMessage(error))
              },
            })
          }
        />
      )}
    </PageForm>
  )
}

/** RP CP3: the page's page-builder design (storefront.manage only). */
function PageDesignCard({ page }: { page?: CmsPage }) {
  const t = useT()
  const designs = usePageDesigns()
  const starter = useStartDocument()
  if (!designs.canDesign) return null
  const design = page ? designs.designOf(page.id) : undefined
  return (
    <Card data-testid="page-design">
      <CardHeader>
        <PageItem id="heading">
          {(words) => <CardTitle className="flex flex-wrap items-center justify-between gap-2">{words(t('content.pages.design.title'))} {design && <DesignedBadge />}</CardTitle>}
        </PageItem>
        <CardDescription>
          {!page ? t('content.pages.design.saveFirst') : !design ? t('content.pages.design.none') : design.published ? t('content.pages.design.shown') : t('content.pages.design.unpublished')}
        </CardDescription>
      </CardHeader>
      {page && designs.ready && (
        <CardContent>
          <PageDesignAction page={page} design={design} starter={starter} />
        </CardContent>
      )}
    </Card>
  )
}

export function PageEditorPage() {
  const { pageId } = useParams()
  const query = usePageQuery(pageId)
  const t = useT()

  if (!pageId) return <Editor />
  if (query.isPending) return <PagePart id="text"><LoadingState label={t('content.pages.loadingOne')} /></PagePart>
  if (query.error) return <PagePart id="text"><ErrorState error={query.error} onRetry={() => query.refetch()} /></PagePart>
  return <Editor key={query.data.id} page={query.data} />
}
