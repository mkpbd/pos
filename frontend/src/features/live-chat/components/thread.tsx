import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { Link } from 'react-router'
import { ArrowLeftIcon, CheckIcon, Loader2Icon, PhoneIcon, RotateCcwIcon, SendHorizontalIcon } from 'lucide-react'
import { toast } from 'sonner'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { useAuth } from '@/features/auth/use-auth'
import { MAX_MESSAGE_LENGTH, useChatActionMutation, useChatStaffQuery, useLiveChatQuery, useOlderMessagesMutation, useReplyMutation, type LiveChatThread } from '@/features/live-chat/api'
import { errorMessage } from '@/i18n/api-errors'
import { useI18n } from '@/i18n/use-i18n'
import { fieldErrorMap } from '@/lib/forms'
import { randomId } from '@/lib/random-id'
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
                <p className={cn('max-w-[85%] rounded-2xl px-3.5 py-2 text-sm break-words whitespace-pre-wrap', mine ? 'rounded-br-sm bg-primary text-primary-foreground' : 'rounded-bl-sm border bg-card')}>{message.text}</p>
                <span className="px-1 text-xs text-muted-foreground">
                  {mine ? (message.author ?? t('liveChats.staff')) : chat.name} · <time dateTime={message.created_at}>{dateTime(message.created_at, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</time>
                </span>
              </li>
            )
          })}
        </ol>
      </div>
      <div aria-live="polite" aria-atomic="true" className="sr-only">{lastShopper && t('liveChats.said', { name: chat.name, text: lastShopper.text })}</div>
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

function Reply({ chat }: { chat: LiveChatThread }) {
  const { t } = useI18n()
  const fieldId = useId()
  const reply = useReplyMutation(chat.id)
  const [draft, setDraft] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  // The same words sent again after a failure keep their number, so they are never there twice.
  const pending = useRef<{ text: string; id: string } | null>(null)

  const submit = (event?: FormEvent) => {
    event?.preventDefault()
    const text = draft.trim()
    if (!text || reply.isPending) return
    if (pending.current?.text !== text) pending.current = { text, id: randomId() }
    setProblem(null)
    reply.mutate({ message: text, client_id: pending.current.id }, {
      onSuccess: () => {
        pending.current = null
        setDraft((now) => (now.trim() === text ? '' : now))
      },
      onError: (err) => setProblem(fieldErrorMap(err).message ?? errorMessage(err)),
    })
  }
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
    event.preventDefault()
    submit()
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-1.5 border-t p-3">
      <Label htmlFor={fieldId} className="sr-only">{t('liveChats.reply')}</Label>
      <div className="flex items-end gap-2">
        <Textarea
          id={fieldId}
          rows={2}
          maxLength={MAX_MESSAGE_LENGTH}
          value={draft}
          placeholder={t('liveChats.reply.placeholder')}
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? `${fieldId}-problem` : `${fieldId}-hint`}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKeyDown}
          className="max-h-40 min-h-11 flex-1"
        />
        <Button type="submit" size="icon" aria-label={t('liveChats.send')} disabled={reply.isPending || draft.trim() === ''}>
          {reply.isPending ? <Loader2Icon className="animate-spin" /> : <SendHorizontalIcon />}
        </Button>
      </div>
      {problem ? (
        <p id={`${fieldId}-problem`} role="alert" className="text-sm text-destructive">{problem}</p>
      ) : (
        <p id={`${fieldId}-hint`} className="text-xs text-muted-foreground">{t(chat.status === 'closed' ? 'liveChats.reply.closed' : 'liveChats.reply.hint')}</p>
      )}
    </form>
  )
}
