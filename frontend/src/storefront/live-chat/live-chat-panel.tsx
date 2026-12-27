import { useId, useLayoutEffect, useRef, useState, type ChangeEvent, type FormEvent, type KeyboardEvent, type RefObject } from 'react'
import { Dialog } from 'radix-ui'
import { ClockIcon, ImagePlusIcon, MessagesSquareIcon, RotateCwIcon, SendHorizontalIcon, Trash2Icon, XIcon } from 'lucide-react'
import { LocalPicture } from '@/components/common/local-picture'
import { PICTURE_TYPES, shrinkPicture } from '@/lib/shrink-picture'
import { cn } from '@/lib/utils'
import { useCustomer } from '../account/api'
import { useStorefront } from '../api'
import { useMediaQuery } from '../components/use-media-query'
import type { MessageKey } from '../i18n/en'
import { useLocale } from '../i18n/locale'
import type { StoreLiveChatBootstrap } from '../types'
import { MAX_MESSAGE_LENGTH } from './api'
import { Bubble, ChatMessage } from './messages'
import type { LiveChat, Outgoing } from './use-live-chat'
import { messageInWords } from './words'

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
  const [picture, setPicture] = useState<File | null>(null)
  const [unreadable, setUnreadable] = useState(false)
  const content = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const file = useRef<HTMLInputElement>(null)

  const needsGuest = !chat.loading && chat.chat === null && (askGuest || customer === null) && chat.outgoing.length === 0

  // The newest message in view (no smooth scrolling: nothing moves on its own).
  useLayoutEffect(() => {
    const element = list.current
    if (element) element.scrollTop = element.scrollHeight
  }, [chat.messages, chat.outgoing, open])

  async function submit(event?: FormEvent) {
    event?.preventDefault()
    const text = draft.trim()
    if ((!text && !picture) || chat.loading || chat.outgoing.some((o) => o.state === 'sending')) return
    if (needsGuest) {
      const missing: typeof errors = {}
      if (!guest.name.trim()) missing.name = t('livechat.name.required')
      if (!guest.phone.trim()) missing.phone = t('livechat.phone.required')
      setErrors(missing)
      const first = missing.name ? 'name' : missing.phone ? 'phone' : null
      if (first) return document.getElementById(`${id}-${first}`)?.focus()
    }
    setDraft('')
    setPicture(null)
    const result = await chat.send(text, needsGuest ? { name: guest.name.trim(), phone: guest.phone.trim() } : undefined, picture ?? undefined)
    if (result.kind === 'guest') {
      setDraft(text)
      setPicture(picture)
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

  async function choosePicture(event: ChangeEvent<HTMLInputElement>) {
    const chosen = event.target.files?.[0]
    // The same file can be chosen again.
    event.target.value = ''
    if (!chosen) return
    const small = await shrinkPicture(chosen)
    setPicture(small)
    setUnreadable(small === null)
    input.current?.focus()
  }

  // On a phone the chat covers the page a link leads to.
  const leave = side ? undefined : () => onOpenChange(false)
  const { open: staffHere = true, opens_at: opensAt = null } = chat.opening ?? liveChat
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
              {chat.messages.map((message) => <ChatMessage key={message.id} message={message} onLeave={leave} />)}
              {chat.outgoing.map((message) => (
                <li key={message.clientId} className="flex flex-col items-end gap-1">
                  {message.image && <LocalPicture file={message.image} alt={t('livechat.picture')} className="max-h-72 w-56 max-w-full rounded-sf-card border border-sf-border object-contain opacity-70" />}
                  {message.text && (
                    <Bubble mine faded={message.state === 'sending'}>
                      <span className="sr-only">{t('livechat.you')} </span>
                      {message.text}
                    </Bubble>
                  )}
                  {message.state === 'sending' ? <span className="px-1 text-[0.6875rem]">{t('livechat.sending')}</span> : <Failed message={message} onRetry={() => void chat.retry(message.clientId)} onDiscard={() => chat.discard(message.clientId)} />}
                </li>
              ))}
            </ol>
            {chat.chat?.status === 'closed' && <p className="text-center text-xs text-sf-text">{t('livechat.closed')}</p>}
          </div>

          {/* An answer is read out once. */}
          <div aria-live="polite" aria-atomic="true" className="sr-only" data-testid="live-chat-announcer">
            {answer && t('livechat.answered', { text: messageInWords(t, answer) })}
          </div>

          {!staffHere && (
            <p role="note" className="flex items-start gap-2 border-t border-sf-border bg-sf-surface px-4 pt-3 text-xs text-sf-heading" data-testid="live-chat-away">
              <ClockIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-sf-accent" />
              <span>{liveChat.away_message?.trim() || t('livechat.away')}{opensAt && ` ${t('livechat.opensAt', { when: formatDateTime(opensAt) })}`}</span>
            </p>
          )}

          <form onSubmit={(event) => void submit(event)} noValidate aria-label={t('livechat.form')} className={cn('flex flex-col gap-3 bg-sf-surface px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))]', staffHere && 'border-t border-sf-border')}>
            {needsGuest && (
              <div className="grid gap-3 sm:grid-cols-2" data-testid="live-chat-guest">
                {guestField('name', { type: 'text', autoComplete: 'name', maxLength: 120 })}
                {guestField('phone', { type: 'tel', inputMode: 'tel', autoComplete: 'tel-national', placeholder: '01XXXXXXXXX', maxLength: 32 })}
              </div>
            )}
            {picture && <Attached picture={picture} onRemove={() => setPicture(null)} />}
            {unreadable && <p role="alert" className="text-xs font-semibold text-sf-sale">{t('livechat.attached.unreadable')}</p>}
            <div className="flex items-end gap-2">
              <input ref={file} type="file" accept={PICTURE_TYPES} hidden onChange={(event) => void choosePicture(event)} data-testid="live-chat-file" />
              <button
                type="button"
                disabled={chat.loading}
                onClick={() => file.current?.click()}
                className="grid size-11 shrink-0 place-items-center rounded-full text-sf-heading hover:bg-sf-canvas focus-visible:outline-2 focus-visible:outline-sf-accent disabled:opacity-60"
              >
                <ImagePlusIcon aria-hidden className="size-5" />
                <span className="sr-only">{t('livechat.attach')}</span>
              </button>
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
                disabled={(draft.trim() === '' && !picture) || chat.loading}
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

/** The picture that goes with the next message. */
function Attached({ picture, onRemove }: { picture: File; onRemove: () => void }) {
  const { t } = useLocale()
  return (
    <div className="relative self-start">
      <LocalPicture file={picture} alt={t('livechat.attached')} className="h-20 max-w-40 rounded-sf-card border border-sf-border object-contain" />
      <button type="button" onClick={onRemove} className="absolute -top-2 -right-2 grid size-8 place-items-center rounded-full border border-sf-border bg-sf-surface text-sf-heading shadow focus-visible:outline-2 focus-visible:outline-sf-accent">
        <XIcon aria-hidden className="size-4" />
        <span className="sr-only">{t('livechat.attached.remove')}</span>
      </button>
    </div>
  )
}

const FAILED: Record<NonNullable<Outgoing['reason']>, MessageKey> = {
  off: 'livechat.error.off',
  busy: 'livechat.error.busy',
  picture: 'livechat.error.picture',
  failed: 'livechat.error.failed',
}
const FAILED_BUTTON = 'inline-flex min-h-8 items-center gap-1 underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-sf-accent'

function Failed({ message, onRetry, onDiscard }: { message: Outgoing; onRetry: () => void; onDiscard: () => void }) {
  const { t } = useLocale()
  return (
    <span role="alert" className="flex flex-wrap items-center justify-end gap-x-2 px-1 text-xs font-semibold text-sf-sale">
      {t(FAILED[message.reason ?? 'failed'])}
      {message.reason !== 'picture' && (
        <button type="button" onClick={onRetry} className={FAILED_BUTTON}>
          <RotateCwIcon aria-hidden className="size-3.5" />
          {t('livechat.retry')}
        </button>
      )}
      <button type="button" onClick={onDiscard} className={FAILED_BUTTON}>
        <Trash2Icon aria-hidden className="size-3.5" />
        {t('livechat.remove')}
      </button>
    </span>
  )
}
