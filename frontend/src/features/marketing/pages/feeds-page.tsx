import { PageItem, PagePart } from '@/components/common/page-part'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { useCan } from '@/features/auth/use-auth'
import { FeedCard } from '@/features/marketing/components/feed-card'
import { MarketingHeader } from '@/features/marketing/components/marketing-header'
import { useProductFeedsQuery, type FeedChannel } from '@/features/marketing/feeds-api'
import { SOCIAL_MANAGE } from '@/features/marketing/social-api'
import { useT } from '@/i18n/use-i18n'

/** /marketing/feeds — one product feed per shopping channel (Meta, TikTok, Pinterest). */
export function ProductFeedsPage() {
  const t = useT()
  const canManage = useCan()(SOCIAL_MANAGE)
  const feeds = useProductFeedsQuery()
  const card = (channel: FeedChannel) => {
    const feed = feeds.isSuccess && feeds.data.find((one) => one.channel === channel)
    return feed && <FeedCard feed={feed} canManage={canManage} />
  }

  return (
    <div className="flex flex-col gap-6">
      <MarketingHeader />
      <PagePart id="note">
        <p className="-mt-2 max-w-3xl text-sm text-muted-foreground">
          <PageItem id="text">{(words) => words(t('marketing.feeds.intro'))}</PageItem>
        </p>
      </PagePart>

      {/* The first card also says that the feeds load, or that they could not. */}
      <PagePart id="meta">
        {feeds.isPending ? (
          <LoadingState rows={4} label={t('marketing.feeds.loading')} />
        ) : feeds.error ? (
          <ErrorState error={feeds.error} onRetry={() => void feeds.refetch()} />
        ) : (
          card('meta')
        )}
      </PagePart>
      <PagePart id="tiktok">{card('tiktok')}</PagePart>
      <PagePart id="pinterest">{card('pinterest')}</PagePart>
    </div>
  )
}
