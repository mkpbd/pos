import { useId, useState } from 'react'
import { CopyIcon, ExternalLinkIcon, RefreshCwIcon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { PageItem, PageItems } from '@/components/common/page-part'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { useAuth } from '@/features/auth/use-auth'
import { copyText } from '@/features/marketing/clipboard'
import { useRotateFeedMutation, useToggleFeedMutation, type ProductFeed } from '@/features/marketing/feeds-api'
import { FEED_COPY, withQuery } from '@/features/marketing/feeds'
import { formatCount } from '@/features/marketing/marketing'
import { formatDateTime } from '@/features/web-orders/orders'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'

/** One shopping channel's feed: on / off, its secret address to copy, facts, a new address, and where to paste it. */
export function FeedCard({ feed, canManage }: { feed: ProductFeed; canManage: boolean }) {
  const id = useId()
  const t = useT()
  const me = useAuth()
  const copy = FEED_COPY[feed.channel]
  const where = t(copy.where)
  const toggle = useToggleFeedMutation()
  const rotate = useRotateFeedMutation()
  const [confirmRotate, setConfirmRotate] = useState(false)
  const timeZone = me.organization?.timezone

  const onToggle = (enabled: boolean) =>
    toggle.mutate(
      { channel: feed.channel, enabled },
      {
        onSuccess: (saved) =>
          toast.success(
            saved.enabled
              ? saved.item_count === null
                ? t('marketing.feed.on', { name: copy.short })
                : t('marketing.feed.onWith', { name: copy.short, count: saved.item_count })
              : t('marketing.feed.off', { name: copy.short }),
          ),
        onError: (e) => toast.error(errorMessage(e)),
      },
    )

  return (
    <Card data-testid={`feed-${feed.channel}`}>
      <CardHeader>
        <PageItem id="heading">
          {(words) => (
            <CardTitle>
              <h2 id={`${id}-title`}>{words(t(copy.title))}</h2>
            </CardTitle>
          )}
        </PageItem>
        <PageItem id="intro">{(words) => <CardDescription>{words(t(copy.description))}</CardDescription>}</PageItem>
        <PageItem id="status">
          <CardAction>
            <Badge variant={feed.enabled ? 'success' : 'outline'}>{feed.enabled ? t('marketing.feed.badgeOn') : t('marketing.feed.badgeOff')}</Badge>
          </CardAction>
        </PageItem>
      </CardHeader>
      <CardContent className="grid gap-6 lg:grid-cols-2">
        <PageItems className="flex min-w-0 flex-col gap-4 lg:only:col-span-2">
          <PageItem id="enabled">
            {(words) => (
              <div className="flex items-start gap-3">
                <Switch id={`${id}-on`} className="mt-0.5" checked={feed.enabled} disabled={!canManage || toggle.isPending} onCheckedChange={onToggle} aria-describedby={`${id}-on-help`} />
                <div className="flex flex-col gap-0.5">
                  <Label htmlFor={`${id}-on`}>{words(t('marketing.feed.send', { name: copy.short }))}</Label>
                  <p id={`${id}-on-help`} className="text-sm text-muted-foreground">
                    {feed.enabled ? t('marketing.feed.onHelp', { name: copy.short }) : t('marketing.feed.offHelp', { where })}
                  </p>
                </div>
              </div>
            )}
          </PageItem>

          <PageItem id="address">
            {(words, help) => (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${id}-url`}>{words(t('marketing.feed.address'))}</Label>
                <div className="flex gap-2">
                  <Input id={`${id}-url`} readOnly value={feed.xml_url} className="min-w-0 font-mono text-xs" onFocus={(e) => e.currentTarget.select()} aria-describedby={`${id}-url-help`} />
                  <Button type="button" variant="outline" aria-label={t('marketing.feed.copyAddress', { name: copy.short })} onClick={() => void copyText(feed.xml_url, t('marketing.feed.addressCopied'))}>
                    <CopyIcon data-icon="inline-start" /> {t('marketing.copy')}
                  </Button>
                </div>
                <p id={`${id}-url-help`} className="text-xs text-muted-foreground">{help(t('marketing.feed.private'))}</p>
              </div>
            )}
          </PageItem>

          <PageItem id="other_versions">
          {(words) => (
          <details className="group rounded-md border px-3 py-2 text-sm">
            <summary className="cursor-pointer font-medium">{words(t('marketing.feed.otherVersions'))}</summary>
            <ul className="mt-2 flex flex-col gap-2">
              <li className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-muted-foreground">{t('marketing.feed.csv')}</span>
                <Button type="button" variant="ghost" size="sm" onClick={() => void copyText(feed.csv_url, t('marketing.feed.csvCopied'))}>
                  <CopyIcon data-icon="inline-start" /> {t('marketing.feed.copyCsv')}
                </Button>
              </li>
              <li className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-muted-foreground">{t('marketing.feed.bangla')}</span>
                <Button type="button" variant="ghost" size="sm" onClick={() => void copyText(withQuery(feed.xml_url, 'lang', 'bn'), t('marketing.feed.banglaCopied'))}>
                  <CopyIcon data-icon="inline-start" /> {t('marketing.feed.copyBangla')}
                </Button>
              </li>
            </ul>
          </details>
          )}
          </PageItem>

          <PageItem id="facts">
          <dl className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-2">
            <div className="rounded-md border p-3">
              <dt className="text-xs text-muted-foreground">{t('marketing.feed.products')}</dt>
              <dd className="font-mono text-lg font-semibold" data-testid={`feed-${feed.channel}-count`}>{feed.item_count === null ? '—' : formatCount(feed.item_count)}</dd>
            </div>
            <div className="rounded-md border p-3">
              <dt className="text-xs text-muted-foreground">{t('marketing.feed.lastUpdated')}</dt>
              <dd className="text-sm font-medium">{feed.last_generated_at ? formatDateTime(feed.last_generated_at, timeZone) : t('marketing.feed.notMade')}</dd>
            </div>
          </dl>
          </PageItem>

          {canManage && (
            <PageItem id="new_address">
              {(words, help) => (
                <div className="flex flex-col gap-1">
                  <Button type="button" variant="outline" className="self-start" disabled={rotate.isPending} onClick={() => setConfirmRotate(true)}>
                    <RefreshCwIcon data-icon="inline-start" /> {words(t('marketing.feed.newAddress'))}
                  </Button>
                  <p className="text-xs text-muted-foreground">{help(t('marketing.feed.oldStops'))}</p>
                </div>
              )}
            </PageItem>
          )}
        </PageItems>

        <PageItem id="steps">
        {(words) => (
        <section aria-labelledby={`${id}-steps`} className="flex flex-col gap-3 rounded-lg bg-muted/50 p-4">
          <h3 id={`${id}-steps`} className="text-sm font-semibold">{words(t('marketing.feed.whereToPaste', { where }))}</h3>
          <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-sm">
            {copy.steps.map((step) => <li key={step}>{t(step)}</li>)}
          </ol>
          <p className="text-sm text-muted-foreground">{t(copy.after)}</p>
          <a href={copy.link.href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 self-start text-sm text-primary underline-offset-4 hover:underline">
            {t(copy.link.label)} <ExternalLinkIcon className="size-3.5" aria-hidden />
            <span className="sr-only">{t('marketing.opensNewTab')}</span>
          </a>
        </section>
        )}
        </PageItem>
      </CardContent>

      <ConfirmDialog
        open={confirmRotate}
        onOpenChange={setConfirmRotate}
        title={t('marketing.feed.rotate.title', { name: copy.short })}
        description={t('marketing.feed.rotate.description', { where })}
        confirmLabel={t('marketing.feed.rotate.confirm')}
        pending={rotate.isPending}
        onConfirm={() =>
          rotate.mutate(feed.channel, {
            onSuccess: () => toast.success(t('marketing.feed.rotated', { name: copy.short, where })),
            onError: (e) => toast.error(errorMessage(e)),
            onSettled: () => setConfirmRotate(false),
          })
        }
      />
    </Card>
  )
}
