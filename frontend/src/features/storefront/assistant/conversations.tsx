import { useId, useState } from 'react'
import { ArrowRightLeftIcon, BotIcon, SearchIcon, UserIcon, WrenchIcon } from 'lucide-react'
import { PageItem, PageItems } from '@/components/common/page-part'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import type { AdminTranslate } from '@/i18n/types'
import { useI18n } from '@/i18n/use-i18n'
import { useDebouncedValue } from '@/lib/use-debounced-value'
import { useAssistantConversationQuery, useAssistantConversationsQuery, type ConversationFilters, type SummaryRange } from './api'
import { LANGUAGE_WORDS, makeDateTime, REPLY_STATUS_WORDS, toolLabel, type ConversationRow, type TranscriptMessage } from './model'

type HandedOff = ConversationFilters['handedOff']

const shopperWords = (t: AdminTranslate, c: Pick<ConversationRow, 'signed_in' | 'customer_name'>) =>
  c.customer_name ?? t(c.signed_in ? 'storeAssistant.shopper.signedIn' : 'storeAssistant.shopper.guest')

/** AI2b conversations list: search, hand-off filter (dates come from the page), transcript drawer. */
export function AssistantConversations({ range, timeZone }: { range: SummaryRange; timeZone: string | undefined }) {
  const { t, locale } = useI18n()
  const id = useId()
  const [search, setSearch] = useState('')
  const [handedOff, setHandedOff] = useState<HandedOff>('all')
  const [page, setPage] = useState(1)
  const [rangeSeen, setRangeSeen] = useState(range)
  const [open, setOpen] = useState<ConversationRow | null>(null)
  const term = useDebouncedValue(search.trim())
  // New dates start again at page 1.
  if (rangeSeen.from !== range.from || rangeSeen.to !== range.to) {
    setRangeSeen(range)
    setPage(1)
  }
  const filters: ConversationFilters = { ...range, search: term, handedOff, page }
  const conversations = useAssistantConversationsQuery(filters)
  const when = makeDateTime(timeZone, locale)
  const rows = conversations.data?.items ?? []
  const filtered = term !== '' || handedOff !== 'all'

  return (
    <section aria-labelledby={`${id}-title`} className="flex flex-col gap-4">
      <PageItem id="title">{(words) => <h2 id={`${id}-title`} className="text-base font-semibold">{words(t('storeAssistant.chats.title'))}</h2>}</PageItem>
      <PageItems className="flex flex-wrap items-end gap-3">
        <PageItem id="search">
          {(words) => (
            <div className="relative w-full max-w-xs">
              <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input
                type="search"
                aria-label={words(t('storeAssistant.chats.search'))}
                placeholder={words(t('storeAssistant.chats.searchPlaceholder'))}
                className="pl-8"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value)
                  setPage(1)
                }}
              />
            </div>
          )}
        </PageItem>
        <PageItem id="filter">
        <Select
          value={handedOff}
          onValueChange={(v) => {
            setHandedOff(v as HandedOff)
            setPage(1)
          }}
        >
          <SelectTrigger aria-label={t('storeAssistant.chats.filter')} className="w-52"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t('storeAssistant.chats.all')}</SelectItem>
            <SelectItem value="yes">{t('storeAssistant.chats.handedOff')}</SelectItem>
            <SelectItem value="no">{t('storeAssistant.chats.notHandedOff')}</SelectItem>
          </SelectContent>
        </Select>
        </PageItem>
      </PageItems>

      {conversations.isPending ? (
        <LoadingState rows={4} label={t('storeAssistant.chats.loading')} />
      ) : conversations.isError ? (
        <ErrorState error={conversations.error} onRetry={() => conversations.refetch()} title={t('storeAssistant.chats.loadFailed')} />
      ) : rows.length === 0 ? (
        <EmptyState
          title={t(filtered ? 'storeAssistant.chats.noMatch' : 'storeAssistant.chats.none')}
          description={t(filtered ? 'storeAssistant.chats.noMatchHint' : 'storeAssistant.chats.noneHint')}
        />
      ) : (
        <>
          <div className="overflow-x-auto rounded-md border">
            <Table aria-label={t('storeAssistant.chats.table')}>
              <TableHeader>
                <TableRow>
                  <TableHead column="started">{t('storeAssistant.chats.started')}</TableHead>
                  <TableHead column="first_message">{t('storeAssistant.chats.firstMessage')}</TableHead>
                  <TableHead column="shopper" className="hidden md:table-cell">{t('storeAssistant.chats.shopper')}</TableHead>
                  <TableHead column="language" className="hidden sm:table-cell">{t('storeAssistant.chats.language')}</TableHead>
                  <TableHead column="messages" className="hidden sm:table-cell text-right">{t('storeAssistant.chats.messages')}</TableHead>
                  <TableHead column="handed_off">{t('storeAssistant.chats.handedOff')}</TableHead>
                  <TableHead column="actions" className="text-right"><span className="sr-only">{t('storeAssistant.chats.actions')}</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((c) => (
                  <TableRow key={c.id} data-testid={`chat-${c.id}`}>
                    <TableCell column="started" className="whitespace-nowrap">{when(c.started_at)}</TableCell>
                    <TableCell column="first_message" className="max-w-72">
                      <span className="line-clamp-2" lang={c.language}>{c.preview || <span className="text-muted-foreground">{t('storeAssistant.chats.noMessage')}</span>}</span>
                      <span className="block text-xs text-muted-foreground md:hidden">{shopperWords(t, c)}<span className="sm:hidden"> · {t(LANGUAGE_WORDS[c.language])} · {t('storeAssistant.summary.messages', { count: c.message_count })}</span></span>
                    </TableCell>
                    <TableCell column="shopper" className="hidden md:table-cell">{shopperWords(t, c)}</TableCell>
                    <TableCell column="language" className="hidden sm:table-cell">{t(LANGUAGE_WORDS[c.language])}</TableCell>
                    <TableCell column="messages" className="hidden sm:table-cell text-right tabular-nums">{c.message_count}</TableCell>
                    <TableCell column="handed_off">{c.handed_off ? <Badge variant="info"><ArrowRightLeftIcon aria-hidden data-icon="inline-start" />{t('storeAssistant.chats.yes')}</Badge> : <span className="text-muted-foreground">{t('storeAssistant.chats.no')}</span>}</TableCell>
                    <TableCell column="actions" className="text-right">
                      <Button size="sm" variant="outline" aria-label={t('storeAssistant.chats.readLabel', { when: when(c.started_at) })} onClick={() => setOpen(c)}>{t('storeAssistant.chats.read')}</Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <PaginationBar pagination={conversations.data.pagination} onPageChange={setPage} />
        </>
      )}

      {open && <TranscriptSheet key={open.id} row={open} timeZone={timeZone} onClose={() => setOpen(null)} />}
    </section>
  )
}

/** One chat as it happened: each message with its time; each reply with the lookups it used. */
export function TranscriptSheet({ row, timeZone, onClose }: { row: ConversationRow; timeZone: string | undefined; onClose: () => void }) {
  const { t, locale } = useI18n()
  const transcript = useAssistantConversationQuery(row.id)
  const when = makeDateTime(timeZone, locale)
  const chat = transcript.data ?? row
  const messages = transcript.data?.messages ?? []

  return (
    <Sheet open onOpenChange={(o) => { if (!o) onClose() }}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>{t('storeAssistant.transcript.title', { when: when(chat.started_at) })}</SheetTitle>
          <SheetDescription>
            {shopperWords(t, chat)} · {t(LANGUAGE_WORDS[chat.language])} · {t('storeAssistant.summary.messages', { count: chat.message_count })}
            {chat.handed_off ? ` · ${t('storeAssistant.chats.handedOff')}` : ''}
          </SheetDescription>
        </SheetHeader>
        <div className="flex flex-col gap-3 px-4 pb-6">
          {transcript.isPending ? (
            <LoadingState rows={4} label={t('storeAssistant.transcript.loading')} />
          ) : transcript.isError ? (
            <ErrorState error={transcript.error} onRetry={() => transcript.refetch()} title={t('storeAssistant.transcript.loadFailed')} />
          ) : messages.length === 0 ? (
            <EmptyState title={t('storeAssistant.transcript.empty')} description={t('storeAssistant.transcript.emptyHint')} />
          ) : (
            <ol aria-label={t('storeAssistant.transcript.list')} className="flex flex-col gap-3">
              {messages.map((m) => <MessageItem key={m.id} message={m} language={chat.language} when={when} />)}
            </ol>
          )}
        </div>
      </SheetContent>
    </Sheet>
  )
}

function MessageItem({ message, language, when }: { message: TranscriptMessage; language: string; when: (iso: string | null) => string }) {
  const { t } = useI18n()
  const fromShopper = message.role === 'user'
  const Icon = fromShopper ? UserIcon : BotIcon
  const status = message.status !== 'ok' ? REPLY_STATUS_WORDS[message.status] : null
  return (
    <li className={fromShopper ? 'flex flex-col gap-1 rounded-lg border bg-muted/40 p-3' : 'flex flex-col gap-1 rounded-lg border p-3'} data-testid={`message-${message.id}`}>
      <div className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
        <Icon className="size-3.5" aria-hidden />
        <span className="font-medium text-foreground">{t(fromShopper ? 'storeAssistant.transcript.shopper' : 'storeAssistant.transcript.assistant')}</span>
        <time dateTime={message.created_at ?? undefined}>{when(message.created_at)}</time>
      </div>
      <p className="text-sm break-words whitespace-pre-line" lang={language}>{message.text}</p>
      {status && (
        <p className="text-xs text-muted-foreground">
          <Badge variant="warning">{t(status.label)}</Badge> {t(status.hint)}
        </p>
      )}
      {!fromShopper && message.tools.length > 0 && (
        <div className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
          <WrenchIcon className="size-3.5" aria-hidden />
          <span>{t('storeAssistant.transcript.lookedUp')}</span>
          <ul className="flex flex-wrap gap-1" aria-label={t('storeAssistant.transcript.lookups')}>
            {[...new Set(message.tools)].map((t) => <li key={t}><Badge variant="outline">{toolLabel(t)}</Badge></li>)}
          </ul>
        </div>
      )}
    </li>
  )
}
