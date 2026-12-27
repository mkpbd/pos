import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { PaginationBar } from '@/components/common/pagination-bar'
import { useLiveChatsQuery, type LiveChatFilters } from '@/features/live-chat/api'
import { cardLabel } from '@/features/live-chat/card-label'
import { useI18n } from '@/i18n/use-i18n'
import { cn } from '@/lib/utils'

const isToday = (value: string) => new Date(value).toDateString() === new Date().toDateString()

/** The chats: who wrote, their last words, who has it. A dot and bold words: something new from the shopper. */
export function InboxList({ selected }: { selected: string | null }) {
  const { t, dateTime } = useI18n()
  const [filters, setFilters] = useState<LiveChatFilters>({ status: 'open', assigned: 'all', search: '', page: 1 })
  const [search, setSearch] = useState('')
  const { data, error, isPending, refetch } = useLiveChatsQuery(filters)

  useEffect(() => {
    const timer = window.setTimeout(() => setFilters((now) => (now.search === search.trim() ? now : { ...now, search: search.trim(), page: 1 })), 300)
    return () => window.clearTimeout(timer)
  }, [search])

  const choice = (key: 'status' | 'assigned', label: string, options: [string, string][]) => (
    <Select value={filters[key]} onValueChange={(value) => setFilters((now) => ({ ...now, [key]: value, page: 1 }))}>
      <SelectTrigger aria-label={label} className="min-w-0 flex-1"><SelectValue /></SelectTrigger>
      <SelectContent>{options.map(([value, text]) => <SelectItem key={value} value={value}>{text}</SelectItem>)}</SelectContent>
    </Select>
  )
  const when = (value: string) => dateTime(value, isToday(value) ? { hour: 'numeric', minute: '2-digit' } : { day: 'numeric', month: 'short' })

  return (
    <section aria-label={t('liveChats.list')} className="flex min-h-0 flex-col rounded-lg border bg-card">
      <div className="flex flex-col gap-2 border-b p-3">
        <Input type="search" value={search} onChange={(e) => setSearch(e.target.value)} aria-label={t('liveChats.search')} placeholder={t('liveChats.search')} />
        <div className="flex gap-2">
          {choice('status', t('liveChats.status'), [['open', t('liveChats.status.open')], ['closed', t('liveChats.status.closed')]])}
          {choice('assigned', t('liveChats.assigned'), [['all', t('liveChats.assigned.all')], ['mine', t('liveChats.assigned.mine')], ['none', t('liveChats.assigned.none')]])}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {isPending ? (
          <div className="p-3"><LoadingState rows={4} label={t('liveChats.loading')} /></div>
        ) : error && !data ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : data.items.length === 0 ? (
          <EmptyState title={t(filters.search ? 'liveChats.empty.search' : 'liveChats.empty')} description={filters.search ? undefined : t('liveChats.empty.help')} />
        ) : (
          <ul>
            {data.items.map((chat) => (
              <li key={chat.id}>
                <Link
                  to={`/live-chats/${chat.id}`}
                  aria-current={chat.id === selected ? 'true' : undefined}
                  className={cn('flex flex-col gap-0.5 border-b px-3 py-2.5 text-sm hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2', chat.id === selected && 'bg-primary/10 hover:bg-primary/10')}
                >
                  <span className="flex items-center gap-2">
                    {chat.unread && <span className="size-2 shrink-0 rounded-full bg-destructive"><span className="sr-only">{t('liveChats.unread')}</span></span>}
                    <span className={cn('min-w-0 flex-1 truncate', chat.unread ? 'font-semibold' : 'font-medium')}>{chat.name}</span>
                    <time dateTime={chat.last_message_at} className="shrink-0 text-xs text-muted-foreground">{when(chat.last_message_at)}</time>
                  </span>
                  <span className={cn('truncate', chat.unread ? 'text-foreground' : 'text-muted-foreground')}>
                    {chat.last_role === 'staff' && `${t('liveChats.answered')} `}
                    {chat.preview ?? (chat.last_card && cardLabel(t, chat.last_card))}
                  </span>
                  <span className="flex items-center gap-2 text-xs text-muted-foreground">
                    {chat.assignee ? <span className="truncate">{chat.assignee.name}</span> : chat.status === 'open' && <Badge variant="outline">{t('liveChats.nobody')}</Badge>}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
      {data && data.pagination.last_page > 1 && (
        <div className="border-t p-2">
          <PaginationBar pagination={data.pagination} onPageChange={(page) => setFilters((now) => ({ ...now, page }))} />
        </div>
      )}
    </section>
  )
}
