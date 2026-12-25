import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { PlusIcon } from 'lucide-react'
import { PageItem, PagePart } from '@/components/common/page-part'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useCan } from '@/features/auth/use-auth'
import { useShortLinksQuery } from '@/features/marketing/api'
import { MarketingHeader } from '@/features/marketing/components/marketing-header'
import { ShortLinkDialog } from '@/features/marketing/components/short-link-dialog'
import { ShortLinksTable } from '@/features/marketing/components/short-links-table'
import { useT } from '@/i18n/use-i18n'
import { useDebouncedValue } from '@/lib/use-debounced-value'

/** /marketing/short-links — every short link with its clicks; copy, QR code, edit and delete. */
export function ShortLinksPage() {
  const t = useT()
  const canManage = useCan()('marketing.manage')
  const [searchParams, setSearchParams] = useSearchParams()
  const page = Math.max(1, Number(searchParams.get('page')) || 1)
  const [search, setSearch] = useState('')
  const term = useDebouncedValue(search.trim())
  const links = useShortLinksQuery({ page, ...(term ? { search: term } : {}) })
  const [creating, setCreating] = useState(false)

  const setPage = (p: number) => {
    const next = new URLSearchParams(searchParams)
    if (p === 1) next.delete('page')
    else next.set('page', String(p))
    setSearchParams(next, { replace: true })
  }
  const rows = links.data?.items ?? []

  return (
    <div className="flex flex-col gap-6">
      <MarketingHeader actions={canManage && <PageItem id="create">{(words) => <Button onClick={() => setCreating(true)}><PlusIcon data-icon="inline-start" /> {words(t('marketing.newShortLink'))}</Button>}</PageItem>} />
      <PagePart id="note">
        <p className="-mt-2 text-sm text-muted-foreground">
          {t('marketing.links.introBefore')} <span className="font-mono">yourshop.com/go/eid</span> {t('marketing.links.introAfter')}
        </p>
      </PagePart>

      <PagePart id="filters">
        <PageItem id="search">
          {(words) => (
            <Input
              aria-label={words(t('marketing.links.search'))}
              placeholder={words(t('marketing.links.searchPlaceholder'))}
              className="w-full sm:max-w-xs"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                if (page !== 1) setPage(1)
              }}
            />
          )}
        </PageItem>
      </PagePart>

      <PagePart id="table">
        {links.isPending ? (
          <LoadingState rows={4} label={t('marketing.loadingShortLinks')} />
        ) : links.error ? (
          <ErrorState error={links.error} onRetry={() => void links.refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState
            title={term ? t('marketing.links.noMatch') : t('marketing.links.none')}
            description={term ? undefined : t('marketing.links.emptyHint')}
            action={!term && canManage ? <Button onClick={() => setCreating(true)}><PlusIcon data-icon="inline-start" /> {t('marketing.newShortLink')}</Button> : undefined}
          />
        ) : (
          <>
            <ShortLinksTable links={rows} />
            <PagePart id="pagination"><PaginationBar pagination={links.data.pagination} onPageChange={setPage} /></PagePart>
          </>
        )}
      </PagePart>

      {creating && <ShortLinkDialog link={null} onClose={() => setCreating(false)} />}
    </div>
  )
}
