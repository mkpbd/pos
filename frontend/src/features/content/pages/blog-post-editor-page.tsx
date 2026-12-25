import { useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { ArrowLeftIcon, ExternalLinkIcon, EyeIcon, Loader2Icon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { CardHead } from '@/components/common/card-head'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { FormField } from '@/components/common/form-field'
import { PageHeader } from '@/components/common/page-header'
import { PageFields, PageForm, PageItem, PageLayout, PagePart } from '@/components/common/page-part'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { UnsavedGuard } from '@/components/common/unsaved-guard'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { useAuth } from '@/features/auth/use-auth'
import { useBlogCategoriesQuery, useBlogPostQuery, useDeleteBlogPostMutation, useSaveBlogPostMutation, type BlogPost } from '@/features/content/api'
import { BLOG_LIMITS, blogDeleteError, blogPostPath, toBlogDraft, toBlogInput, validateBlogDraft, type BlogDraft, type PublishMode } from '@/features/content/blog'
import { BlogStateBadge } from '@/features/content/components/blog-state-badge'
import { RichTextEditor } from '@/features/content/components/rich-text-editor'
import { slugify } from '@/features/content/slug'
import { MediaField } from '@/features/media/components/media-picker'
import { BanglaTranslations } from '@/features/translations/components/bangla-translations'
import { ContentAiTranslate } from '@/features/content/components/content-ai-translate'
import { bnErrors, type TranslationField } from '@/features/translations/translations'
import type { AdminMessageKey } from '@/i18n/types'
import { useI18n } from '@/i18n/use-i18n'
import { fieldErrorMap } from '@/lib/forms'
import { useBackTo } from '@/lib/use-url-filters'

const NONE = 'none'

const MODES: { value: PublishMode; label: AdminMessageKey; hint: AdminMessageKey }[] = [
  { value: 'draft', label: 'content.blog.mode.draft', hint: 'content.blog.mode.draft.hint' },
  { value: 'now', label: 'content.blog.mode.now', hint: 'content.blog.mode.now.hint' },
  { value: 'schedule', label: 'content.blog.mode.schedule', hint: 'content.blog.mode.schedule.hint' },
]

function Counter({ value, max }: { value: string; max: number }) {
  return <>{value.length}/{max}</>
}

function Editor({ post }: { post?: BlogPost }) {
  const { t, dateTime } = useI18n()
  const navigate = useNavigate()
  // CM-02: back to the filtered list the post was opened from.
  const back = useBackTo('/content/blog')
  const me = useAuth()
  const timeZone = me.organization?.timezone
  const save = useSaveBlogPostMutation()
  const remove = useDeleteBlogPostMutation()
  const categories = useBlogCategoriesQuery()
  const [draft, setDraft] = useState<BlogDraft>(() => toBlogDraft(post, timeZone))
  // UX-CM-01: the saved post, to tell unsaved edits (guarded on leaving) from what is stored.
  const [savedKey, setSavedKey] = useState(() => JSON.stringify(draft))
  const dirty = JSON.stringify(draft) !== savedKey
  const leavingRef = useRef(false)
  const [slugTouched, setSlugTouched] = useState(post !== undefined)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [deleting, setDeleting] = useState(false)
  const set = (patch: Partial<BlogDraft>) => setDraft((d) => ({ ...d, ...patch }))
  const categoryMissing = draft.categoryId !== null && !!categories.data && !categories.data.some((c) => c.id === draft.categoryId)

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const local = validateBlogDraft(draft, timeZone)
    if (Object.keys(local).length > 0) return setErrors(local)
    setErrors({})

    save.mutate(
      { id: post?.id, input: toBlogInput(draft, post, timeZone) },
      {
        onSuccess: (saved) => {
          toast.success(t(saved.state === 'scheduled' ? 'content.blog.toast.scheduled' : saved.state === 'published' ? 'content.blog.toast.published' : 'content.blog.toast.draft'))
          const next = toBlogDraft(saved, timeZone)
          setDraft(next)
          setSavedKey(JSON.stringify(next))
          // A new post moves to its own address: that is not leaving with unsaved edits.
          if (!post) leavingRef.current = true
          if (!post) void navigate(`/content/blog/${saved.id}`, { replace: true, state: { back } })
        },
        onError: (error) => {
          const map = fieldErrorMap(error)
          setErrors(map)
          if (map.form) toast.error(map.form)
        },
      },
    )
  }

  const submitLabel = t(draft.mode === 'draft' ? 'content.blog.saveDraft' : draft.mode === 'schedule' ? 'content.blog.schedulePost' : post?.state === 'published' ? 'content.blog.savePost' : 'content.blog.publishPost')

  const bnFields: TranslationField[] = [
    { name: 'title', label: t('content.titleLabel'), base: draft.title, max: BLOG_LIMITS.title },
    { name: 'excerpt', label: t('content.blog.excerpt'), base: draft.excerpt, kind: 'textarea', rows: 3, max: BLOG_LIMITS.excerpt },
    { name: 'body_html', label: t('content.blog.bodyLabel'), base: draft.body, kind: 'rich', blocks: true },
    { name: 'seo_title', label: t('content.seoTitle'), base: draft.seoTitle, max: BLOG_LIMITS.seoTitle },
    { name: 'seo_description', label: t('content.metaDescription'), base: draft.seoDescription, kind: 'textarea', rows: 3, max: BLOG_LIMITS.seoDescription },
  ]

  return (
    <PageForm errors={errors} noValidate onSubmit={submit} className="flex flex-col gap-6">
      <UnsavedGuard when={dirty} leavingRef={leavingRef} />
      <PageHeader
        title={post ? post.title : t('content.blog.newTitle')}
        description={post ? blogPostPath(post.slug) : t('content.blog.newDescription')}
        actions={
          <>
            <PageItem id="back">
              {(words) => (
                <Button asChild variant="ghost">
                  <Link to={back}><ArrowLeftIcon data-icon="inline-start" /> {words(t('content.blog.allPosts'))}</Link>
                </Button>
              )}
            </PageItem>
            {post &&
              (post.state === 'published' ? (
                <PageItem id="view">
                  {(words) => (
                    <Button asChild variant="outline">
                      <a href={blogPostPath(post.slug)} target="_blank" rel="noreferrer"><ExternalLinkIcon data-icon="inline-start" /> {words(t('content.viewInStore'))}</a>
                    </Button>
                  )}
                </PageItem>
              ) : (
                <PageItem id="preview">
                  {(words) => (
                    <Button asChild variant="outline">
                      <a href={blogPostPath(post.slug, true)} target="_blank" rel="noreferrer"><EyeIcon data-icon="inline-start" /> {words(t('content.preview'))}</a>
                    </Button>
                  )}
                </PageItem>
              ))}
            <PageItem id="save">
              <Button type="submit" disabled={save.isPending}>
                {save.isPending && <Loader2Icon className="animate-spin" data-icon="inline-start" />} {submitLabel}
              </Button>
            </PageItem>
          </>
        }
      />

      <PageLayout className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <PagePart id="text">
          <Card>
            <PageFields as={CardContent} className="flex flex-col gap-4">
              <PageItem id="required_note">{(words) => <p className="-mb-2 text-sm text-muted-foreground">{words(t('common.requiredNote'))}</p>}</PageItem>
              <FormField name="title" label={t('content.titleLabel')} error={errors.title} hint={<Counter value={draft.title} max={BLOG_LIMITS.title} />} required>
                <Input
                  maxLength={BLOG_LIMITS.title}
                  value={draft.title}
                  onChange={(e) => set(slugTouched ? { title: e.target.value } : { title: e.target.value, slug: slugify(e.target.value) })}
                />
              </FormField>
              <FormField name="slug" label={t('content.address')} error={errors.slug} hint={t('content.addressShownAt', { path: blogPostPath(draft.slug || 'your-address') })} required>
                <Input
                  maxLength={BLOG_LIMITS.slug}
                  spellCheck={false}
                  value={draft.slug}
                  onChange={(e) => {
                    setSlugTouched(true)
                    set({ slug: e.target.value.toLowerCase() })
                  }}
                />
              </FormField>
              <FormField name="excerpt" label={t('content.blog.excerpt')} error={errors.excerpt} hint={<>{t('content.blog.excerptHint')} <Counter value={draft.excerpt} max={BLOG_LIMITS.excerpt} /></>}>
                <Textarea rows={3} maxLength={BLOG_LIMITS.excerpt} value={draft.excerpt} onChange={(e) => set({ excerpt: e.target.value })} />
              </FormField>
              <PageItem id="body_html">
                {(words) => (
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="post-body">{words(t('content.text'))}</Label>
                    <RichTextEditor id="post-body" blocks ai={{ title: draft.title }} label={words(t('content.blog.bodyLabel'))} value={draft.body} onChange={(body) => set({ body })} invalid={!!errors.body_html} />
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
                  {post && <BlogStateBadge state={post.state} />}
                </CardTitle>
              </CardHeader>
              <PageFields as={CardContent} className="flex flex-col gap-4">
                <PageItem id="status">
                  <fieldset className="flex flex-col gap-3">
                    <legend className="sr-only">{t('content.publishing')}</legend>
                    {MODES.map((m) => (
                      <div key={m.value} className="flex items-start gap-2">
                        <input
                          type="radio"
                          name="publish-mode"
                          id={`publish-${m.value}`}
                          value={m.value}
                          checked={draft.mode === m.value}
                          onChange={() => set({ mode: m.value })}
                          aria-describedby={`publish-${m.value}-hint`}
                          className="mt-0.5 size-4 accent-primary"
                        />
                        <div className="flex flex-col">
                          <Label htmlFor={`publish-${m.value}`}>{t(m.label)}</Label>
                          <span id={`publish-${m.value}-hint`} className="text-xs text-muted-foreground">{t(m.hint)}</span>
                        </div>
                      </div>
                    ))}
                  </fieldset>
                </PageItem>
                {draft.mode === 'schedule' && (
                  <FormField name="published_at" label={t('content.publishAt')} error={errors.published_at} hint={timeZone ? t('content.blog.timeIn', { zone: timeZone }) : undefined}>
                    <Input type="datetime-local" value={draft.publishAt} onChange={(e) => set({ publishAt: e.target.value })} />
                  </FormField>
                )}
                {draft.mode === 'now' && post?.state === 'published' && post.published_at && (
                  <p className="text-xs text-muted-foreground">{t('content.blog.keepsDate', { date: dateTime(post.published_at, { timeZone, dateStyle: 'medium', timeStyle: 'short' }) })}</p>
                )}
                <PageItem id="category_id">
                  {(words) => (
                    <div className="flex flex-col gap-1.5">
                      <Label htmlFor="post-category">{words(t('content.blog.category'))}</Label>
                      <Select value={draft.categoryId ?? NONE} onValueChange={(v) => set({ categoryId: v === NONE ? null : v })}>
                        <SelectTrigger id="post-category" aria-invalid={errors.category_id ? true : undefined}><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NONE}>{t('content.blog.uncategorised')}</SelectItem>
                          {(categories.data ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                          {categoryMissing && draft.categoryId && <SelectItem value={draft.categoryId}>{post?.category?.name ?? t('content.blog.currentCategory')}</SelectItem>}
                        </SelectContent>
                      </Select>
                      {errors.category_id ? (
                        <p className="text-sm text-destructive">{errors.category_id}</p>
                      ) : (
                        categories.data?.length === 0 && <p className="text-sm text-muted-foreground">{t('content.blog.noCategories')}</p>
                      )}
                    </div>
                  )}
                </PageItem>
                <PageItem id="cover_media_id">
                  {(words) => (
                    <div className="flex flex-col gap-1.5">
                      <Label>{words(t('content.blog.cover'))}</Label>
                      <MediaField value={draft.coverId} onChange={(coverId) => set({ coverId })} title={words(t('content.blog.cover'))} />
                      {errors.cover_media_id && <p className="text-sm text-destructive">{errors.cover_media_id}</p>}
                    </div>
                  )}
                </PageItem>
              </PageFields>
            </Card>
          </PagePart>

          <PagePart id="seo">
            <Card>
              <CardHead title={t('content.searchEngines')} description={t('content.blog.seoHint')} />
              <PageFields as={CardContent} className="flex flex-col gap-4">
                <FormField name="seo_title" label={t('content.seoTitle')} error={errors.seo_title} hint={<Counter value={draft.seoTitle} max={BLOG_LIMITS.seoTitle} />}>
                  <Input maxLength={BLOG_LIMITS.seoTitle} value={draft.seoTitle} onChange={(e) => set({ seoTitle: e.target.value })} />
                </FormField>
                <FormField name="seo_description" label={t('content.metaDescription')} error={errors.seo_description} hint={<Counter value={draft.seoDescription} max={BLOG_LIMITS.seoDescription} />}>
                  <Textarea maxLength={BLOG_LIMITS.seoDescription} rows={3} value={draft.seoDescription} onChange={(e) => set({ seoDescription: e.target.value })} />
                </FormField>
              </PageFields>
            </Card>
          </PagePart>

          {post && (
            <PagePart id="delete">
              <PageItem id="delete">
                {(words) => (
                  <Button type="button" variant="ghost" className="self-start text-destructive" onClick={() => setDeleting(true)}>
                    <Trash2Icon data-icon="inline-start" /> {words(t('content.blog.delete'))}
                  </Button>
                )}
              </PageItem>
            </PagePart>
          )}
        </PageLayout>
      </PageLayout>

      {post && (
        <ConfirmDialog
          open={deleting}
          onOpenChange={setDeleting}
          title={t('content.blog.delete.title')}
          description={t('content.blog.delete.description')}
          confirmLabel={t('content.blog.delete')}
          pending={remove.isPending}
          onConfirm={() =>
            remove.mutate(post.id, {
              onSuccess: () => {
                toast.success(t('content.blog.deleted'))
                leavingRef.current = true
                void navigate(back)
              },
              onError: (error) => {
                setDeleting(false)
                toast.error(blogDeleteError(error, 'post'))
              },
            })
          }
        />
      )}
    </PageForm>
  )
}

/** /content/blog/new and /content/blog/:postId */
export function BlogPostEditorPage() {
  const { postId } = useParams()
  const query = useBlogPostQuery(postId)
  const { t } = useI18n()

  if (!postId) return <Editor />
  if (query.isPending) return <PagePart id="text"><LoadingState label={t('content.blog.loadingOne')} /></PagePart>
  if (query.error) return <PagePart id="text"><ErrorState error={query.error} onRetry={() => query.refetch()} /></PagePart>
  return <Editor key={query.data.id} post={query.data} />
}
