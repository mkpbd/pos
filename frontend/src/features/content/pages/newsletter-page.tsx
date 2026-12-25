import { useState } from 'react'
import { Link } from 'react-router'
import { DownloadIcon, MailIcon, SearchIcon } from 'lucide-react'
import { ExportMenu } from '@/components/common/export-menu'
import { PageItem, PagePart } from '@/components/common/page-part'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { NEWSLETTER_EXPORT_URL, useSubscribersQuery, type SubscriberStatus } from '@/features/content/api'
import { ContentHeader } from '@/features/content/components/content-header'
import type { AdminMessageKey } from '@/i18n/types'
import { useI18n } from '@/i18n/use-i18n'
import { useDebouncedValue } from '@/lib/use-debounced-value'

const ALL = 'all'
const STATUS: Record<SubscriberStatus, { label: AdminMessageKey; variant: 'success' | 'warning' | 'soft' }> = {
  subscribed: { label: 'content.newsletter.subscribed', variant: 'success' },
  pending: { label: 'content.newsletter.pending', variant: 'warning' },
  unsubscribed: { label: 'content.newsletter.unsubscribed', variant: 'soft' },
}

export function NewsletterPage() {
  const { t, date } = useI18n()
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<SubscriberStatus | typeof ALL>(ALL)
  const debounced = useDebouncedValue(search, 300)
  const filters = { search: debounced || undefined, status: status === ALL ? undefined : status }
  const subscribers = useSubscribersQuery({ page, ...filters })

  return (
    <div className="flex flex-col gap-6">
      <ContentHeader
        actions={
          <>
            {/* BD2b: write and send newsletter e-mails to the confirmed subscribers. */}
            <PageItem id="campaigns">
              {(words) => (
                <Button asChild variant="outline">
                  <Link to="/marketing/newsletter"><MailIcon data-icon="inline-start" /> {words(t('content.newsletter.campaigns'))}</Link>
                </Button>
              )}
            </PageItem>
            <PageItem id="export"><ExportMenu list="newsletterSubscribers" query={filters} disabled={!subscribers.data?.items.length} /></PageItem>
            <PageItem id="export_csv">
              {(words) => (
                <Button asChild variant="outline">
                  <a href={NEWSLETTER_EXPORT_URL} download>
                    <DownloadIcon data-icon="inline-start" /> {words(t('content.newsletter.exportCsv'))}
                  </a>
                </Button>
              )}
            </PageItem>
          </>
        }
      />

      <PagePart id="table">
        <Card>
          <CardHeader>
            <PageItem id="heading">{(words) => <CardTitle>{words(t('content.newsletter.title'))}</CardTitle>}</PageItem>
            <PageItem id="note">
              {(words) => (
                <CardDescription>
                  {words(t('content.newsletter.description'))}
                  {subscribers.data && ` ${t('content.newsletter.counts', { subscribed: String(subscribers.data.counts.subscribed), pending: String(subscribers.data.counts.pending) })}`}
                </CardDescription>
              )}
            </PageItem>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="flex flex-wrap gap-3">
              <PageItem id="search">
                {(words) => (
                  <div className="relative min-w-56 flex-1">
                    <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      className="pl-8"
                      placeholder={words(t('content.newsletter.searchPlaceholder'))}
                      aria-label={words(t('content.newsletter.search'))}
                      value={search}
                      onChange={(e) => {
                        setSearch(e.target.value)
                        setPage(1)
                      }}
                    />
                  </div>
                )}
              </PageItem>
              <PageItem id="status_filter">
                <Select
                  value={status}
                  onValueChange={(v) => {
                    setStatus(v as SubscriberStatus | typeof ALL)
                    setPage(1)
                  }}
                >
                  <SelectTrigger aria-label={t('content.status')} className="w-52"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL}>{t('content.all')}</SelectItem>
                    {(Object.keys(STATUS) as SubscriberStatus[]).map((s) => <SelectItem key={s} value={s}>{t(STATUS[s].label)}</SelectItem>)}
                  </SelectContent>
                </Select>
              </PageItem>
            </div>

            {subscribers.isPending ? (
              <LoadingState label={t('content.newsletter.loading')} />
            ) : subscribers.error ? (
              <ErrorState error={subscribers.error} onRetry={() => subscribers.refetch()} />
            ) : subscribers.data.items.length === 0 ? (
              // UX-CM-04: a search or status that finds nothing is not "no sign-ups yet".
              debounced || status !== ALL ? (
                <EmptyState title={t('content.newsletter.noMatch')} />
              ) : (
                <EmptyState title={t('content.newsletter.none')} description={t('content.newsletter.emptyHint')} />
              )
            ) : (
              <>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead column="email">{t('content.newsletter.email')}</TableHead>
                      <TableHead column="status">{t('content.status')}</TableHead>
                      <TableHead column="signed_up" className="hidden md:table-cell">{t('content.newsletter.signedUp')}</TableHead>
                      <TableHead column="confirmed" className="hidden md:table-cell">{t('content.newsletter.confirmed')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {subscribers.data.items.map((s) => (
                      <TableRow key={s.id}>
                        <TableCell column="email">{s.email}</TableCell>
                        <TableCell column="status"><Badge variant={STATUS[s.status].variant}>{t(STATUS[s.status].label)}</Badge></TableCell>
                        <TableCell column="signed_up" className="hidden text-sm whitespace-nowrap text-muted-foreground md:table-cell">{s.created_at ? date(s.created_at) : '—'}</TableCell>
                        <TableCell column="confirmed" className="hidden text-sm whitespace-nowrap text-muted-foreground md:table-cell">{s.confirmed_at ? date(s.confirmed_at) : '—'}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <PaginationBar pagination={subscribers.data.pagination} onPageChange={setPage} />
              </>
            )}
          </CardContent>
        </Card>
      </PagePart>
    </div>
  )
}
