import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { ArrowLeftIcon, ExternalLinkIcon, Loader2Icon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { FormField } from '@/components/common/form-field'
import { PageHeader } from '@/components/common/page-header'
import { ErrorState, LoadingState } from '@/components/common/state-views'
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
import { PageStatusBadge } from '@/features/content/components/page-status-badge'
import { slugify, SLUG_PATTERN } from '@/features/content/slug'
import { fromLocalInput, toLocalInput } from '@/features/storefront/schedule'
import { BanglaTranslations } from '@/features/translations/components/bangla-translations'
import { bnErrors, readBn, toTranslationsInput, validateBn, type BnValues } from '@/features/translations/translations'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'
import { fieldErrorMap } from '@/lib/forms'

/** Translatable page fields (E12b) with the base fields' limits. */
const PAGE_TRANSLATIONS = [
  { name: 'title', max: 160 },
  { name: 'body_html' },
  { name: 'seo_title', max: 160 },
  { name: 'seo_description', max: 300 },
] as const
const PAGE_TRANSLATION_NAMES = PAGE_TRANSLATIONS.map((f) => f.name)

type Draft = { title: string; slug: string; template: PageTemplate; status: PageStatus; publishAt: string; body: string; seoTitle: string; seoDescription: string; bn: BnValues }

const toDraft = (p?: CmsPage): Draft => ({
  title: p?.title ?? '',
  slug: p?.slug ?? '',
  template: p?.template ?? 'default',
  status: p?.status ?? 'draft',
  publishAt: toLocalInput(p?.published_at ?? null),
  body: p?.body_html ?? '',
  seoTitle: p?.seo_title ?? '',
  seoDescription: p?.seo_description ?? '',
  bn: readBn(p?.translations, PAGE_TRANSLATION_NAMES),
})

function Editor({ page }: { page?: CmsPage }) {
  const t = useT()
  const navigate = useNavigate()
  const save = useSavePageMutation()
  const remove = useDeletePageMutation()
  const [draft, setDraft] = useState<Draft>(() => toDraft(page))
  const [slugTouched, setSlugTouched] = useState(page !== undefined)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [deleting, setDeleting] = useState(false)
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }))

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
    }
    save.mutate(
      { id: page?.id, input },
      {
        onSuccess: (saved) => {
          toast.success(page ? t('content.pages.saved') : t('content.pages.created'))
          setDraft(toDraft(saved))
          if (!page) void navigate(`/content/pages/${saved.id}`, { replace: true })
        },
        onError: (error) => {
          const map = fieldErrorMap(error)
          setErrors(map)
          if (map.form) toast.error(map.form)
        },
      },
    )
  }

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-6">
      <PageHeader
        title={page ? page.title : t('content.pages.new')}
        description={page ? `/pages/${page.slug}` : t('content.pages.newDescription')}
        actions={
          <>
            <Button asChild variant="ghost">
              <Link to="/content/pages"><ArrowLeftIcon data-icon="inline-start" /> {t('content.pages.all')}</Link>
            </Button>
            {page?.is_visible && (
              <Button asChild variant="outline">
                <a href={`/pages/${page.slug}`} target="_blank" rel="noreferrer">
                  <ExternalLinkIcon data-icon="inline-start" /> {t('content.viewInStore')}
                </a>
              </Button>
            )}
            <Button type="submit" disabled={save.isPending}>
              {save.isPending && <Loader2Icon className="animate-spin" data-icon="inline-start" />} {page ? t('content.pages.save') : t('content.pages.create')}
            </Button>
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <Card>
          <CardContent className="flex flex-col gap-4">
            <FormField label={t('content.titleLabel')} error={errors.title}>
              <Input
                maxLength={160}
                value={draft.title}
                onChange={(e) => set(slugTouched ? { title: e.target.value } : { title: e.target.value, slug: slugify(e.target.value) })}
              />
            </FormField>
            <FormField label={t('content.address')} error={errors.slug} hint={t('content.addressShownAt', { path: `/pages/${draft.slug || 'your-address'}` })}>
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
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="page-body">{t('content.text')}</Label>
              <RichTextEditor id="page-body" label={t('content.pages.bodyLabel')} value={draft.body} onChange={(body) => set({ body })} invalid={!!errors.body_html} />
              {errors.body_html && <p className="text-sm text-destructive">{errors.body_html}</p>}
            </div>
            <BanglaTranslations
              fields={[
                { name: 'title', label: t('content.titleLabel'), base: draft.title, max: 160 },
                { name: 'body_html', label: t('content.pages.bodyLabel'), base: draft.body, kind: 'rich' },
                { name: 'seo_title', label: t('content.seoTitle'), base: draft.seoTitle, max: 160 },
                { name: 'seo_description', label: t('content.metaDescription'), base: draft.seoDescription, kind: 'textarea', rows: 3, max: 300 },
              ]}
              value={draft.bn}
              onChange={(bn) => set({ bn })}
              errors={bnErrors(errors)}
            />
          </CardContent>
        </Card>

        <div className="flex flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center justify-between gap-2">{t('content.publishing')} {page && <PageStatusBadge page={page} />}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <FormField label={t('content.status')}>
                <Select value={draft.status} onValueChange={(v) => set({ status: v as PageStatus })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="draft">{t('content.pages.draftHidden')}</SelectItem>
                    <SelectItem value="published">{t('content.status.published')}</SelectItem>
                  </SelectContent>
                </Select>
              </FormField>
              {draft.status === 'published' && (
                <FormField label={t('content.publishAt')} error={errors.published_at} hint={t('content.pages.publishAtHint')}>
                  <Input type="datetime-local" value={draft.publishAt} onChange={(e) => set({ publishAt: e.target.value })} />
                </FormField>
              )}
              <FormField label={t('content.pages.layout')}>
                <Select value={draft.template} onValueChange={(v) => set({ template: v as PageTemplate })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {PAGE_TEMPLATES.map((key) => <SelectItem key={key} value={key}>{t(PAGE_TEMPLATE_LABELS[key])}</SelectItem>)}
                  </SelectContent>
                </Select>
              </FormField>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{t('content.searchEngines')}</CardTitle>
              <CardDescription>{t('content.pages.seoHint')}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <FormField label={t('content.seoTitle')} error={errors.seo_title}>
                <Input maxLength={160} value={draft.seoTitle} onChange={(e) => set({ seoTitle: e.target.value })} />
              </FormField>
              <FormField label={t('content.metaDescription')} error={errors.seo_description} hint={`${draft.seoDescription.length}/300`}>
                <Textarea maxLength={300} rows={3} value={draft.seoDescription} onChange={(e) => set({ seoDescription: e.target.value })} />
              </FormField>
            </CardContent>
          </Card>

          {page && (
            <Button type="button" variant="ghost" className="self-start text-destructive" onClick={() => setDeleting(true)}>
              <Trash2Icon data-icon="inline-start" /> {t('content.pages.delete')}
            </Button>
          )}
        </div>
      </div>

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
                void navigate('/content/pages')
              },
              onError: (error) => {
                setDeleting(false)
                toast.error(errorMessage(error))
              },
            })
          }
        />
      )}
    </form>
  )
}

export function PageEditorPage() {
  const { pageId } = useParams()
  const query = usePageQuery(pageId)
  const t = useT()

  if (!pageId) return <Editor />
  if (query.isPending) return <LoadingState label={t('content.pages.loadingOne')} />
  if (query.error) return <ErrorState error={query.error} onRetry={() => query.refetch()} />
  return <Editor key={query.data.id} page={query.data} />
}
