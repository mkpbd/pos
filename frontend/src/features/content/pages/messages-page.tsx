import { useState } from 'react'
import { MailIcon, SearchIcon } from 'lucide-react'
import { toast } from 'sonner'
import { ExportMenu } from '@/components/common/export-menu'
import { PageItem, PageItems, PagePart } from '@/components/common/page-part'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useContactMessagesQuery, useMarkMessageMutation, type ContactMessage } from '@/features/content/api'
import { ContentHeader } from '@/features/content/components/content-header'
import { errorMessage } from '@/i18n/api-errors'
import { useI18n } from '@/i18n/use-i18n'
import { useDebouncedValue } from '@/lib/use-debounced-value'

type Filter = 'open' | 'handled' | 'all'

function MessageCard({ message }: { message: ContactMessage }) {
  const { t, dateTime } = useI18n()
  const mark = useMarkMessageMutation()

  return (
    <li className="flex flex-col gap-2 rounded-md border p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium">{message.subject ?? t('content.messages.noSubject')}</p>
          <p className="text-sm text-muted-foreground">
            {message.name} · <a className="underline" href={`mailto:${message.email}`}>{message.email}</a>
            {message.phone && <> · {message.phone}</>}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-sm whitespace-nowrap text-muted-foreground">{message.created_at ? dateTime(message.created_at) : ''}</span>
          {message.is_handled ? <Badge variant="success">{t('content.messages.handled')}</Badge> : <Badge variant="warning">{t('content.messages.open')}</Badge>}
        </div>
      </div>
      <p className="text-sm whitespace-pre-line">{message.message}</p>
      <div className="flex gap-2">
        <Button asChild variant="outline" size="sm">
          <a href={`mailto:${message.email}?subject=${encodeURIComponent(`Re: ${message.subject ?? 'Your message'}`)}`}>
            <MailIcon data-icon="inline-start" /> {t('content.replyByEmail')}
          </a>
        </Button>
        <Button
          variant="ghost"
          size="sm"
          disabled={mark.isPending}
          onClick={() =>
            mark.mutate(
              { id: message.id, handled: !message.is_handled },
              { onSuccess: () => toast.success(message.is_handled ? t('content.messages.markedOpen') : t('content.messages.markedHandled')), onError: (e) => toast.error(errorMessage(e)) },
            )
          }
        >
          {message.is_handled ? t('content.messages.markOpen') : t('content.messages.markHandled')}
        </Button>
      </div>
    </li>
  )
}

export function MessagesPage() {
  const { t } = useI18n()
  const [filter, setFilter] = useState<Filter>('open')
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const debounced = useDebouncedValue(search, 300)
  const filters = { search: debounced || undefined, status: filter === 'all' ? undefined : filter }
  const messages = useContactMessagesQuery({ page, ...filters })

  return (
    <div className="flex flex-col gap-6">
      <ContentHeader actions={<PageItem id="export"><ExportMenu list="contactMessages" query={filters} disabled={!messages.data?.items.length} /></PageItem>} />
      <PagePart id="table">
        <Card>
          <CardContent className="flex flex-col gap-4">
            <PagePart id="filters">
              <PageItems className="flex flex-wrap items-center gap-3">
                <PageItem id="status">
                  <Tabs
                    value={filter}
                    onValueChange={(v) => {
                      setFilter(v as Filter)
                      setPage(1)
                    }}
                  >
                    <TabsList aria-label={t('content.messages.statusTabs')}>
                      <TabsTrigger value="open">{t('content.messages.open')}{messages.data ? ` (${messages.data.open})` : ''}</TabsTrigger>
                      <TabsTrigger value="handled">{t('content.messages.handled')}</TabsTrigger>
                      <TabsTrigger value="all">{t('content.all')}</TabsTrigger>
                    </TabsList>
                  </Tabs>
                </PageItem>
                <PageItem id="search">
                  {(words) => (
                    <div className="relative min-w-56 flex-1">
                      <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        className="pl-8"
                        placeholder={words(t('content.messages.searchPlaceholder'))}
                        aria-label={words(t('content.messages.search'))}
                        value={search}
                        onChange={(e) => {
                          setSearch(e.target.value)
                          setPage(1)
                        }}
                      />
                    </div>
                  )}
                </PageItem>
              </PageItems>
            </PagePart>

            {messages.isPending ? (
              <LoadingState label={t('content.messages.loading')} />
            ) : messages.error ? (
              <ErrorState error={messages.error} onRetry={() => messages.refetch()} />
            ) : messages.data.items.length === 0 ? (
              // UX-CM-04: a search that finds nothing is not "no messages yet".
              debounced ? (
                <EmptyState title={t('content.messages.noMatch')} />
              ) : (
                <EmptyState title={filter === 'open' ? t('content.messages.noneOpen') : t('content.messages.none')} description={t('content.messages.emptyHint')} />
              )
            ) : (
              <>
                <ul className="flex flex-col gap-3" aria-label={t('content.messages.list')}>
                  {messages.data.items.map((m) => <MessageCard key={m.id} message={m} />)}
                </ul>
                <PagePart id="pagination"><PaginationBar pagination={messages.data.pagination} onPageChange={setPage} /></PagePart>
              </>
            )}
          </CardContent>
        </Card>
      </PagePart>
    </div>
  )
}
