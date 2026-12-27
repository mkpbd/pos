import { useId, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { Dialog } from 'radix-ui'
import { MessagesSquareIcon, RotateCwIcon, SendHorizontalIcon, XIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useCustomer } from '../account/api'
import { useStorefront } from '../api'
import { useMediaQuery } from '../components/use-media-query'
import { useLocale } from '../i18n/locale'
import type { StoreLiveChatBootstrap } from '../types'
import { MAX_MESSAGE_LENGTH } from './api'
import type { LiveChat, Outgoing } from './use-live-chat'

/** From here (Tailwind `sm`) the chat is a side panel beside the page; below it a full-screen dialog. */
const SIDE_PANEL_QUERY = '(min-width: 40rem)'

type Props = {
  liveChat: StoreLiveChatBootstrap
  chat: LiveChat
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The chat button: focus goes back to it when the chat closes. */
  returnFocus: RefObject<HTMLElement | null>
}

const FIELD = 'w-full rounded-sf-card border border-sf-border bg-sf-surface px-3 py-2 text-base text-sf-heading placeholder:text-sf-text/70 focus-visible:border-sf-accent focus-visible:outline-2 focus-visible:outline-sf-accent aria-invalid:border-sf-sale sm:text-sm'

/** LC1a: the shopper's chat with the shop's staff (lazy chunk). A guest gives a name and a mobile number with the first message. */
export default function LiveChatPanel({ liveChat, chat, open, onOpenChange, returnFocus }: Props) {
  const { t, formatDateTime } = useLocale()
  const { store } = useStorefront()
  const customer = useCustomer()
  const side = useMediaQuery(SIDE_PANEL_QUERY)
  const id = useId()
  const [draft, setDraft] = useState('')
  const [guest, setGuest] = useState({ name: '', phone: '' })
  const [errors, setErrors] = useState<Partial<Record<'name' | 'phone', string>>>({})
  const [askGuest, setAskGuest] = useState(false)
  const content = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)

  const needsGuest = !chat.loading && chat.chat === null && (askGuest || customer === null) && chat.outgoing.length === 0

  // The newest message in view (no smooth scrolling: nothing moves on its own).
  useLayoutEffect(() => {
    const element = list.current
    if (element) element.scrollTop = element.scrollHeight
  }, [chat.messages, chat.outgoing, open])

  async function submit(event?: FormEvent) {
    event?.preventDefault()
    const text = draft.trim()
    if (!text || chat.loading || chat.outgoing.some((o) => o.state === 'sending')) return
    if (needsGuest) {
      const missing: typeof errors = {}
      if (!guest.name.trim()) missing.name = t('livechat.name.required')
      if (!guest.phone.trim()) missing.phone = t('livechat.phone.required')
      setErrors(missing)
      const first = missing.name ? 'name' : missing.phone ? 'phone' : null
      if (first) return document.getElementById(`${id}-${first}`)?.focus()
    }
    setDraft('')
    const result = await chat.send(text, needsGuest ? { name: guest.name.trim(), phone: guest.phone.trim() } : undefined)
    if (result.kind === 'guest') {
      setDraft(text)
      setAskGuest(true)
      setErrors({
        ...(result.errors.name !== undefined && { name: t('livechat.name.required') }),
        ...(result.errors.phone !== undefined && { phone: t('livechat.phone.invalid') }),
      })
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    // Enter sends; Shift+Enter is a new line; an IME (Bangla keyboards) composing a word keeps Enter for itself.
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
    event.preventDefault()
    void submit()
  }

  const answer = chat.messages.findLast((message) => message.role === 'staff')
  const guestField = (name: 'name' | 'phone', props: { type: string; autoComplete: string; inputMode?: 'tel'; placeholder?: string; maxLength: number }) => (
    <div className="flex flex-col gap-1">
      <label htmlFor={`${id}-${name}`} className="text-xs font-semibold text-sf-heading">{t(`livechat.${name}`)}</label>
      <input
        id={`${id}-${name}`}
        {...props}
        value={guest[name]}
        aria-invalid={errors[name] ? true : undefined}
        aria-describedby={errors[name] ? `${id}-${name}-error` : undefined}
        onChange={(event) => {
          setGuest((now) => ({ ...now, [name]: event.target.value }))
          setErrors((now) => ({ ...now, [name]: undefined }))
        }}
        className={FIELD}
      />
      {errors[name] && <p id={`${id}-${name}-error`} className="text-xs font-semibold text-sf-sale">{errors[name]}</p>}
    </div>
  )

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange} modal={!side}>
      <Dialog.Portal>
        <Dialog.Content
          ref={content}
          tabIndex={-1}
          aria-describedby={undefined}
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            // The side panel is ready to type in; on a phone the keyboard waits until the shopper taps the box.
            if (side && input.current) input.current.focus()
            else content.current?.focus()
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            returnFocus.current?.focus()
          }}
          // The side panel stays open while the shopper uses the page beside it.
          onInteractOutside={(event) => {
            if (side) event.preventDefault()
          }}
          className={cn(
            'sf-assistant-panel fixed z-50 flex flex-col overflow-hidden bg-sf-surface text-sm text-sf-text shadow-2xl focus:outline-none',
            side ? 'right-4 bottom-4 h-[min(42rem,calc(100dvh-2rem))] w-[25rem] max-w-[calc(100vw-2rem)] rounded-sf-card border border-sf-border' : 'inset-0',
          )}
          data-testid="live-chat-panel"
        >
          <header className="flex items-start gap-3 border-b border-sf-border px-4 py-3">
            <span aria-hidden className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-full bg-sf-accent text-sf-accent-foreground">
              <MessagesSquareIcon className="size-5" />
            </span>
            <div className="min-w-0 flex-1">
              <Dialog.Title className="truncate font-heading text-base font-bold text-sf-heading">{t('livechat.title', { store: store.name })}</Dialog.Title>
              <p className="text-xs text-sf-text">{t('livechat.notice')}</p>
            </div>
            <Dialog.Close className="grid size-10 shrink-0 place-items-center rounded-full text-sf-heading hover:bg-sf-canvas focus-visible:outline-2 focus-visible:outline-sf-accent">
              <XIcon aria-hidden className="size-5" />
              <span className="sr-only">{t('livechat.close')}</span>
            </Dialog.Close>
          </header>

          <div ref={list} className="flex flex-1 flex-col gap-3 overflow-y-auto overscroll-contain bg-sf-canvas px-4 py-4" data-testid="live-chat-messages">
            <Bubble mine={false}>{liveChat.greeting?.trim() || t('livechat.greeting')}</Bubble>
            {chat.loading && <p role="status" className="text-center text-xs text-sf-text">{t('livechat.loading')}</p>}
            <ol aria-label={t('livechat.messages')} className="flex flex-col gap-3">
              {chat.messages.map((message) => (
                <li key={message.id} className={cn('flex flex-col gap-1', message.role === 'shopper' ? 'items-end' : 'items-start')}>
                  <Bubble mine={message.role === 'shopper'}>
                    <span className="sr-only">{t(message.role === 'shopper' ? 'livechat.you' : 'livechat.staff')} </span>
                    {message.text}
                  </Bubble>
                  <time dateTime={message.created_at} className="px-1 text-[0.6875rem] text-sf-text">{formatDateTime(message.created_at)}</time>
                </li>
              ))}
              {chat.outgoing.map((message) => (
                <li key={message.clientId} className="flex flex-col items-end gap-1">
                  <Bubble mine faded={message.state === 'sending'}>
                    <span className="sr-only">{t('livechat.you')} </span>
                    {message.text}
                  </Bubble>
                  {message.state === 'sending' ? <span className="px-1 text-[0.6875rem]">{t('livechat.sending')}</span> : <Failed message={message} onRetry={() => void chat.retry(message.clientId)} />}
                </li>
              ))}
            </ol>
            {chat.chat?.status === 'closed' && <p className="text-center text-xs text-sf-text">{t('livechat.closed')}</p>}
          </div>

          {/* An answer is read out once. */}
          <div aria-live="polite" aria-atomic="true" className="sr-only" data-testid="live-chat-announcer">
            {answer && t('livechat.answered', { text: answer.text })}
          </div>

          <form onSubmit={(event) => void submit(event)} noValidate aria-label={t('livechat.form')} className="flex flex-col gap-3 border-t border-sf-border bg-sf-surface px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))]">
            {needsGuest && (
              <div className="grid gap-3 sm:grid-cols-2" data-testid="live-chat-guest">
                {guestField('name', { type: 'text', autoComplete: 'name', maxLength: 120 })}
                {guestField('phone', { type: 'tel', inputMode: 'tel', autoComplete: 'tel-national', placeholder: '01XXXXXXXXX', maxLength: 32 })}
              </div>
            )}
            <div className="flex items-end gap-2">
              <label htmlFor={`${id}-input`} className="sr-only">{t('livechat.input')}</label>
              <textarea
                ref={input}
                id={`${id}-input`}
                rows={2}
                value={draft}
                maxLength={MAX_MESSAGE_LENGTH}
                placeholder={t('livechat.placeholder')}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={onKeyDown}
                className={cn(FIELD, 'max-h-32 min-h-11 flex-1 resize-none')}
              />
              <button
                type="submit"
                disabled={draft.trim() === '' || chat.loading}
                className="grid size-11 shrink-0 place-items-center rounded-full bg-sf-accent text-sf-accent-foreground hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sf-accent disabled:cursor-not-allowed disabled:opacity-60"
              >
                <SendHorizontalIcon aria-hidden className="size-5" />
                <span className="sr-only">{t('livechat.send')}</span>
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

function Failed({ message, onRetry }: { message: Outgoing; onRetry: () => void }) {
  const { t } = useLocale()
  return (
    <span role="alert" className="flex flex-wrap items-center justify-end gap-x-2 px-1 text-xs font-semibold text-sf-sale">
      {t(message.reason === 'off' ? 'livechat.error.off' : message.reason === 'busy' ? 'livechat.error.busy' : 'livechat.error.failed')}
      <button type="button" onClick={onRetry} className="inline-flex min-h-8 items-center gap-1 underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-sf-accent">
        <RotateCwIcon aria-hidden className="size-3.5" />
        {t('livechat.retry')}
      </button>
    </span>
  )
}

function Bubble({ mine, faded, children }: { mine: boolean; faded?: boolean; children: ReactNode }) {
  return (
    <p
      className={cn(
        'max-w-[88%] rounded-2xl px-4 py-2.5 leading-relaxed break-words whitespace-pre-wrap',
        mine ? 'rounded-br-sm bg-sf-accent text-sf-accent-foreground' : 'self-start rounded-bl-sm bg-sf-surface text-sf-heading',
        faded && 'opacity-70',
      )}
    >
      {children}
    </p>
  )
}
