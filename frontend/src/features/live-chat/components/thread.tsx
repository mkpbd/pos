import { useEffect, useLayoutEffect, useRef } from 'react'
import { Link } from 'react-router'
import { ArrowLeftIcon, CheckIcon, PhoneIcon, RotateCcwIcon } from 'lucide-react'
import { toast } from 'sonner'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useAuth } from '@/features/auth/use-auth'
import { useChatActionMutation, useChatStaffQuery, useLiveChatQuery, useOlderMessagesMutation, type LiveChatThread } from '@/features/live-chat/api'
import { cardLabel } from '@/features/live-chat/card-label'
import { ChatCardView } from '@/features/live-chat/components/chat-card'
import { Reply } from '@/features/live-chat/components/reply'
import { errorMessage } from '@/i18n/api-errors'
import { useI18n } from '@/i18n/use-i18n'
import { cn } from '@/lib/utils'

const NOBODY = 'nobody'

/** One chat: its messages, the answer box, who has it, closing it. Render with `key` = the chat's id. */
export function Thread({ id }: { id: string }) {
  const { t } = useI18n()
  const { data, error, isPending, refetch } = useLiveChatQuery(id)
  return (
    <section aria-label={t('liveChats.chat')} className="flex min-h-0 flex-col rounded-lg border bg-card">
      {data ? (
        <Conversation chat={data} />
      ) : (
        <div className="flex flex-col gap-3 p-4">
          <Back />
          {isPending ? <LoadingState rows={5} label={t('liveChats.loadingChat')} /> : <ErrorState error={error} onRetry={() => refetch()} />}
        </div>
      )}
    </section>
  )
}

function Back() {
  const { t } = useI18n()
  return (
    <Button asChild variant="ghost" size="icon" className="shrink-0 self-start lg:hidden">
      <Link to="/live-chats" aria-label={t('liveChats.back')}><ArrowLeftIcon /></Link>
    </Button>
  )
}

function Conversation({ chat }: { chat: LiveChatThread }) {
  const { t, dateTime } = useI18n()
  const action = useChatActionMutation(chat.id)
  const older = useOlderMessagesMutation(chat.id)
  const list = useRef<HTMLDivElement>(null)
  const newest = chat.messages.at(-1)?.position ?? 0

  // The newest message in view; showing older ones leaves the list where it is.
  useLayoutEffect(() => {
    const element = list.current
    if (element) element.scrollTop = element.scrollHeight
  }, [newest])

  // On screen = read. Not in a hidden tab: there nobody saw it.
  const { mutate } = action
  const marked = useRef(0)
  useEffect(() => {
    const mark = () => {
      if (!chat.unread || newest === 0 || marked.current >= newest || document.visibilityState === 'hidden') return
      marked.current = newest
      mutate({ action: 'read', position: newest }, { onError: () => { marked.current = 0 } })
    }
    mark()
    document.addEventListener('visibilitychange', mark)
    return () => document.removeEventListener('visibilitychange', mark)
  }, [chat.unread, newest, mutate])

  const run = (input: Parameters<typeof mutate>[0]) => mutate(input, { onError: (err) => toast.error(errorMessage(err)) })
  const lastShopper = chat.messages.findLast((message) => message.role === 'shopper')

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b p-3">
        <Back />
        <div className="min-w-0 flex-1 basis-40">
          <h2 className="flex flex-wrap items-center gap-2 font-semibold">
            <span className="truncate">{chat.name}</span>
            {chat.status === 'closed' && <Badge variant="outline">{t('liveChats.status.closed')}</Badge>}
          </h2>
          <div className="flex flex-wrap items-center gap-x-3 text-sm text-muted-foreground">
            {chat.phone && <a href={`tel:${chat.phone}`} className="inline-flex items-center gap-1 underline-offset-2 hover:underline"><PhoneIcon className="size-3.5" aria-hidden /> {chat.phone}</a>}
            {chat.customer && (
              <span>
                <Link to={`/customers/${chat.customer.id}`} className="text-primary underline-offset-2 hover:underline">{chat.customer.name}</Link>
                {!chat.signed_in && ` ${t('liveChats.byPhone')}`}
              </span>
            )}
          </div>
        </div>
        <Assignee chat={chat} busy={action.isPending} onAssign={(user_id) => run({ action: 'assign', user_id })} />
        {chat.status === 'open' ? (
          <Button variant="outline" disabled={action.isPending} onClick={() => run({ action: 'close' })}><CheckIcon data-icon="inline-start" /> {t('liveChats.close')}</Button>
        ) : (
          <Button variant="outline" disabled={action.isPending} onClick={() => run({ action: 'reopen' })}><RotateCcwIcon data-icon="inline-start" /> {t('liveChats.reopen')}</Button>
        )}
      </div>

      <div ref={list} tabIndex={0} role="region" aria-label={t('liveChats.messages')} className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto bg-muted/30 p-3">
        {chat.has_older && (
          <Button variant="ghost" size="sm" className="self-center" disabled={older.isPending} onClick={() => older.mutate(chat.messages[0]!.position, { onError: (err) => toast.error(errorMessage(err)) })}>
            {t('liveChats.older')}
          </Button>
        )}
        <ol className="flex flex-col gap-3">
          {chat.messages.map((message) => {
            const mine = message.role === 'staff'
            return (
              <li key={message.id} className={cn('flex flex-col gap-1', mine ? 'items-end' : 'items-start')}>
                {message.card && <ChatCardView card={message.card} />}
                {message.text && <p className={cn('max-w-[85%] rounded-2xl px-3.5 py-2 text-sm break-words whitespace-pre-wrap', mine ? 'rounded-br-sm bg-primary text-primary-foreground' : 'rounded-bl-sm border bg-card')}>{message.text}</p>}
                <span className="px-1 text-xs text-muted-foreground">
                  {mine ? (message.author ?? t('liveChats.staff')) : chat.name} · <time dateTime={message.created_at}>{dateTime(message.created_at, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</time>
                </span>
              </li>
            )
          })}
        </ol>
      </div>
      <div aria-live="polite" aria-atomic="true" className="sr-only">{lastShopper && t('liveChats.said', { name: chat.name, text: [lastShopper.card && cardLabel(t, lastShopper.card.type), lastShopper.text].filter(Boolean).join('. ') })}</div>
      <Reply chat={chat} />
    </>
  )
}

function Assignee({ chat, busy, onAssign }: { chat: LiveChatThread; busy: boolean; onAssign: (userId: string | null) => void }) {
  const { t } = useI18n()
  const { user } = useAuth()
  const staff = useChatStaffQuery().data ?? []
  // Always there: the person who has it, and yourself.
  const people = [...staff, ...(chat.assignee ? [{ id: chat.assignee.id, name: chat.assignee.name ?? '—' }] : []), { id: user.id, name: user.name }].filter((person, i, all) => all.findIndex((p) => p.id === person.id) === i)
  return (
    <Select value={chat.assignee?.id ?? NOBODY} disabled={busy} onValueChange={(value) => onAssign(value === NOBODY ? null : value)}>
      <SelectTrigger aria-label={t('liveChats.assignee')} className="w-44"><SelectValue /></SelectTrigger>
      <SelectContent>
        <SelectItem value={NOBODY}>{t('liveChats.nobody')}</SelectItem>
        {people.map((person) => <SelectItem key={person.id} value={person.id}>{person.id === user.id ? t('liveChats.me', { name: person.name }) : person.name}</SelectItem>)}
      </SelectContent>
    </Select>
  )
}
