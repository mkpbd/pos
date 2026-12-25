import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { CalendarXIcon, ExternalLinkIcon, ImageIcon, Loader2Icon, PencilIcon, RotateCwIcon, SendIcon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { PageItem, PagePart } from '@/components/common/page-part'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { NetworkIcon } from '@/features/marketing/components/network-icon'
import { POST_FILTERS, POST_STATUS, postErrorText, resultErrorText, resultLabel, TARGET_LABELS, targetList } from '@/features/marketing/social'
import {
  SOCIAL_POST_STATUSES,
  useDeleteSocialPostMutation,
  useSocialPostActionMutation,
  useSocialPostsQuery,
  type SocialPost,
  type SocialPostResult,
  type SocialPostStatus,
} from '@/features/marketing/social-api'
import { formatDateTime } from '@/features/web-orders/orders'
import { translate, useT } from '@/i18n/use-i18n'
import { useDebouncedValue } from '@/lib/use-debounced-value'
import { cn } from '@/lib/utils'

const ALL = '__all__'

function whenText(post: SocialPost, timeZone: string | undefined): string {
  switch (post.status) {
    case 'draft':
      return translate('marketing.posts.whenDraft')
    case 'scheduled':
      return translate('marketing.posts.whenScheduled', { date: formatDateTime(post.scheduled_at, timeZone) })
    case 'publishing':
      return translate('marketing.posts.whenPosting')
    case 'published':
    case 'partially_published':
      return translate('marketing.posts.whenPosted', { date: formatDateTime(post.published_at ?? post.updated_at, timeZone) })
    case 'failed':
      return translate('marketing.posts.whenTried', { date: formatDateTime(post.updated_at, timeZone) })
  }
}

function ResultLine({ result, post }: { result: SocialPostResult; post: SocialPost }) {
  const t = useT()
  const label = resultLabel(result, post.status)
  const network = TARGET_LABELS[result.target]
  return (
    <li className="flex flex-wrap items-start gap-x-2 gap-y-1 text-sm" data-testid={`result-${result.target}`}>
      <span className="inline-flex items-center gap-1.5 font-medium">
        <NetworkIcon target={result.target} /> {network}:
      </span>
      <span className={cn(result.status === 'published' && 'text-success-soft-foreground', result.status === 'failed' && 'text-destructive')}>
        {result.status === 'publishing' && <Loader2Icon className="mr-1 inline size-3.5 animate-spin" aria-hidden />}
        {label}
        {result.status === 'failed' && ` — ${resultErrorText(result.error)}`}
      </span>
      {result.permalink &&
        (result.sandbox ? (
          // Practice permalinks (https://sandbox.invalid/…) never open: text, not a link.
          <span className="text-muted-foreground" data-testid={`practice-${result.target}`}>
            {t('marketing.posts.practicePost', { network })} <span className="font-mono text-xs break-all">({result.permalink})</span>
          </span>
        ) : (
          <a href={result.permalink} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary underline-offset-4 hover:underline">
            {t('marketing.posts.viewOn', { network })} <ExternalLinkIcon className="size-3.5" aria-hidden />
            <span className="sr-only">{t('marketing.opensNewTab')}</span>
          </a>
        ))}
      {result.short_link && (
        <span className="font-mono text-xs text-muted-foreground" title={result.short_link.url ?? undefined}>
          /go/{result.short_link.code}
        </span>
      )}
    </li>
  )
}

type Confirm = { kind: 'publish' | 'delete'; post: SocialPost }

type Props = {
  canManage: boolean
  timeZone: string | undefined
  onEdit: (post: SocialPost) => void
  /** A post was sent off (publish / retry): the page announces or watches it. */
  onTrack: (post: SocialPost) => void
}

/** The post list with its status filter and search; actions follow each post's `allowed_actions`. */
export function SocialPostsList({ canManage, timeZone, onEdit, onTrack }: Props) {
  const t = useT()
  const [searchParams, setSearchParams] = useSearchParams()
  const statusParam = searchParams.get('status') ?? ''
  const status = (SOCIAL_POST_STATUSES as readonly string[]).includes(statusParam) ? (statusParam as SocialPostStatus) : undefined
  const page = Math.max(1, Number(searchParams.get('page')) || 1)
  const [search, setSearch] = useState('')
  const term = useDebouncedValue(search.trim())
  const posts = useSocialPostsQuery({ page, ...(status ? { status } : {}), ...(term ? { search: term } : {}) })
  const action = useSocialPostActionMutation()
  const remove = useDeleteSocialPostMutation()
  const [confirm, setConfirm] = useState<Confirm | null>(null)

  const update = (changes: Record<string, string | null>) => {
    const next = new URLSearchParams(searchParams)
    for (const [k, v] of Object.entries(changes)) {
      if (v === null) next.delete(k)
      else next.set(k, v)
    }
    setSearchParams(next, { replace: true })
  }

  const run = (post: SocialPost, kind: 'publish' | 'cancel' | 'retry') =>
    action.mutate(
      { id: post.id, action: kind },
      {
        onSuccess: (saved) => {
          if (kind === 'cancel') toast.success(t('marketing.posts.cancelled'))
          else onTrack(saved)
        },
        onError: (e) => toast.error(postErrorText(e)),
        onSettled: () => setConfirm(null),
      },
    )

  const rows = posts.data?.items ?? []
  const filtered = !!status || !!term

  return (
    <section aria-labelledby="social-posts-title" className="flex flex-col gap-4">
      <PageItem id="heading">{(words) => <h2 id="social-posts-title" className="font-heading text-lg font-semibold">{words(t('marketing.posts.title'))}</h2>}</PageItem>
      <div className="flex flex-wrap items-end gap-3">
        <PageItem id="status">
          {(words) => (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="social-post-filter">{words(t('marketing.posts.show'))}</Label>
              <Select value={status ?? ALL} onValueChange={(v) => update({ status: v === ALL ? null : v, page: null })}>
                <SelectTrigger id="social-post-filter" className="w-48"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {POST_FILTERS.map((f) => <SelectItem key={f.value || ALL} value={f.value || ALL}>{t(f.label)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}
        </PageItem>
        <PageItem id="search">
          {(words) => (
            <Input
              aria-label={words(t('marketing.posts.search'))}
              placeholder={words(t('marketing.posts.searchPlaceholder'))}
              className="w-full sm:max-w-xs"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                if (page !== 1) update({ page: null })
              }}
            />
          )}
        </PageItem>
      </div>

      {posts.isPending ? (
        <LoadingState rows={3} label={t('marketing.posts.loading')} />
      ) : posts.error ? (
        <ErrorState error={posts.error} onRetry={() => void posts.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState
          title={filtered ? t('marketing.posts.noMatch') : t('marketing.posts.none')}
          description={filtered ? undefined : t('marketing.posts.emptyHint')}
        />
      ) : (
        <>
          <ul aria-label={t('marketing.posts.title')} className="flex flex-col gap-3">
            {rows.map((post) => {
              const status = POST_STATUS[post.status] as (typeof POST_STATUS)[keyof typeof POST_STATUS] | undefined
              const badge = status ? { label: t(status.label), variant: status.variant } : { label: post.status, variant: 'outline' as const }
              const allowed = canManage ? post.allowed_actions : []
              const cover = post.media[0]
              const practice = post.results.some((r) => r.sandbox)
              return (
                <li key={post.id} data-testid={`social-post-${post.id}`} className="flex gap-3 rounded-lg border bg-card p-3 sm:p-4">
                  <span className="relative flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-muted sm:size-20">
                    {cover ? <img src={cover.url} alt="" className="size-full object-cover" /> : <ImageIcon className="size-5 text-muted-foreground" aria-hidden />}
                    {post.media.length > 1 && (
                      <span className="absolute right-1 bottom-1 rounded bg-black/70 px-1 text-xs text-white">
                        {post.media.length}
                        <span className="sr-only">{t('marketing.posts.photos')}</span>
                      </span>
                    )}
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant={badge.variant}>{badge.label}</Badge>
                      {practice && <Badge variant="outline">{t('marketing.posts.practice')}</Badge>}
                      <span className="text-xs text-muted-foreground">{whenText(post, timeZone)}</span>
                    </div>
                    <p className="line-clamp-3 text-sm break-words whitespace-pre-line">{post.caption}</p>
                    <p className="text-xs text-muted-foreground">
                      {targetList(post.targets)}
                      {post.product && ` · ${t('marketing.posts.product', { name: post.product.name })}`}
                      {post.campaign && ` · ${t('marketing.posts.campaign', { name: post.campaign.name })}`}
                      {post.link_url ? ` · ${t('marketing.posts.linksTo', { url: post.link_url })}` : post.product ? ` · ${t('marketing.posts.linksToProduct')}` : ''}
                    </p>
                    {post.status !== 'draft' && (
                      <ul aria-label={t('marketing.posts.results')} className="flex flex-col gap-1">
                        {post.results.map((r) => <ResultLine key={r.target} result={r} post={post} />)}
                      </ul>
                    )}
                    {allowed.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {allowed.includes('publish') && (
                          <Button size="sm" variant="outline" disabled={action.isPending} onClick={() => setConfirm({ kind: 'publish', post })}>
                            <SendIcon data-icon="inline-start" /> {t('marketing.composer.postNow')}
                          </Button>
                        )}
                        {allowed.includes('retry') && (
                          <Button size="sm" variant="outline" disabled={action.isPending} onClick={() => run(post, 'retry')}>
                            <RotateCwIcon data-icon="inline-start" /> {t('marketing.posts.retry', { targets: targetList(post.results.filter((r) => r.status === 'failed').map((r) => r.target)) || t('marketing.posts.failedWord') })}
                          </Button>
                        )}
                        {allowed.includes('edit') && (
                          <Button size="sm" variant="ghost" onClick={() => onEdit(post)}>
                            <PencilIcon data-icon="inline-start" /> {t('marketing.edit')}
                          </Button>
                        )}
                        {allowed.includes('cancel') && (
                          <Button size="sm" variant="ghost" disabled={action.isPending} onClick={() => run(post, 'cancel')}>
                            <CalendarXIcon data-icon="inline-start" /> {t('marketing.posts.cancelSchedule')}
                          </Button>
                        )}
                        {allowed.includes('delete') && (
                          <Button size="sm" variant="ghost" onClick={() => setConfirm({ kind: 'delete', post })}>
                            <Trash2Icon data-icon="inline-start" /> {t('marketing.delete')}
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
          <PagePart id="pagination"><PaginationBar pagination={posts.data.pagination} onPageChange={(p) => update({ page: p === 1 ? null : String(p) })} /></PagePart>
        </>
      )}

      <ConfirmDialog
        open={confirm?.kind === 'publish'}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={t('marketing.posts.publish.title')}
        description={confirm ? t(confirm.post.status === 'scheduled' ? 'marketing.posts.publish.descriptionScheduled' : 'marketing.posts.publish.description', { targets: targetList(confirm.post.targets) }) : ''}
        confirmLabel={t('marketing.composer.postNow')}
        destructive={false}
        pending={action.isPending}
        onConfirm={() => confirm && run(confirm.post, 'publish')}
      />
      <ConfirmDialog
        open={confirm?.kind === 'delete'}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={t('marketing.posts.delete.title')}
        description={confirm?.post.status === 'scheduled' ? t('marketing.posts.delete.scheduled') : t('marketing.posts.delete.other')}
        confirmLabel={t('marketing.delete')}
        pending={remove.isPending}
        onConfirm={() =>
          confirm &&
          remove.mutate(confirm.post.id, {
            onSuccess: () => toast.success(t('marketing.posts.deleted')),
            onError: (e) => toast.error(postErrorText(e)),
            onSettled: () => setConfirm(null),
          })
        }
      />
    </section>
  )
}
