import { ErrorState, LoadingState } from '@/components/common/state-views'
import { useCan } from '@/features/auth/use-auth'
import { FeedCard } from '@/features/marketing/components/feed-card'
import { MarketingHeader } from '@/features/marketing/components/marketing-header'
import { useProductFeedsQuery, type ProductFeed } from '@/features/marketing/feeds-api'
import { FEED_CHANNELS } from '@/features/marketing/feeds'
import { SOCIAL_MANAGE } from '@/features/marketing/social-api'
import { useT } from '@/i18n/use-i18n'

/** /marketing/feeds — one product feed per shopping channel (Meta, TikTok, Pinterest). */
export function ProductFeedsPage() {
  const t = useT()
  const canManage = useCan()(SOCIAL_MANAGE)
  const feeds = useProductFeedsQuery()
  const ordered = FEED_CHANNELS.map((channel) => feeds.data?.find((f) => f.channel === channel)).filter((f): f is ProductFeed => !!f)

  return (
    <div className="flex flex-col gap-6">
      <MarketingHeader />
      <p className="-mt-2 max-w-3xl text-sm text-muted-foreground">
        {t('marketing.feeds.intro')}
      </p>

      {feeds.isPending ? (
        <LoadingState rows={4} label={t('marketing.feeds.loading')} />
      ) : feeds.error ? (
        <ErrorState error={feeds.error} onRetry={() => void feeds.refetch()} />
      ) : (
        ordered.map((feed) => <FeedCard key={feed.channel} feed={feed} canManage={canManage} />)
      )}
    </div>
  )
}
