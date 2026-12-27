import { useEffect, useId, useRef, useState, type ChangeEvent, type FormEvent, type KeyboardEvent } from 'react'
import { Link } from 'react-router'
import { ImagePlusIcon, Loader2Icon, SendHorizontalIcon, XIcon, ZapIcon } from 'lucide-react'
import { LocalPicture } from '@/components/common/local-picture'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useCan } from '@/features/auth/use-auth'
import { MAX_MESSAGE_LENGTH, useQuickRepliesQuery, useReplyMutation, type ChatOrderChoice, type ChatProductChoice, type LiveChatThread, type QuickReply, type ReplyInput } from '@/features/live-chat/api'
import { ChatCardView } from '@/features/live-chat/components/chat-card'
import { OrderPicker, ProductPicker } from '@/features/live-chat/components/pickers'
import { errorMessage } from '@/i18n/api-errors'
import { useI18n, useT } from '@/i18n/use-i18n'
import { fieldErrorMap } from '@/lib/forms'
import { randomId } from '@/lib/random-id'
import { PICTURE_TYPES, shrinkPicture } from '@/lib/shrink-picture'
import { cn } from '@/lib/utils'

/** LC1b: what goes with the words. */
type Attachment = { kind: 'product'; product: ChatProductChoice } | { kind: 'order'; order: ChatOrderChoice } | { kind: 'image'; file: File }

const fieldsOf = (attachment: Attachment | null): Partial<ReplyInput> => {
  if (attachment === null) return {}
  if (attachment.kind === 'product') return { product_id: attachment.product.id }
  return attachment.kind === 'order' ? { order_id: attachment.order.id } : { image: attachment.file }
}

/** The answer box: words, a quick reply (the button, or "/" in an empty box), a product, an order or a picture. */
export function Reply({ chat }: { chat: LiveChatThread }) {
  const { t } = useI18n()
  const can = useCan()
  const fieldId = useId()
  const reply = useReplyMutation(chat.id)
  const quick = useQuickRepliesQuery().data ?? []
  const box = useRef<HTMLTextAreaElement>(null)
  const file = useRef<HTMLInputElement>(null)
  const [draft, setDraft] = useState('')
  const [attachment, setAttachment] = useState<Attachment | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [asked, setAsked] = useState(false)
  const [dismissed, setDismissed] = useState(false)
  const [active, setActive] = useState(0)
  // The same answer sent again after a failure keeps its number, so it is never there twice.
  const pending = useRef<{ text: string; attachment: Attachment | null; id: string } | null>(null)

  const typed = /^\/(\S*)$/.exec(draft)?.[1]
  const wanted = (typed ?? '').toLowerCase()
  const found = quick.filter((q) => q.shortcut.toLowerCase().includes(wanted) || q.text.toLowerCase().includes(wanted))
  // "/" alone may also be meant as it is: no list when nothing fits.
  const listed = asked || (typed !== undefined && !dismissed && found.length > 0)
  const current = Math.min(active, found.length - 1)

  const write = (text: string) => {
    setDraft(text)
    setActive(0)
    setDismissed(false)
    if (!text.startsWith('/')) setAsked(false)
  }
  const closeList = () => {
    setAsked(false)
    setDismissed(true)
  }
  const choose = (choice: QuickReply) => {
    const text = chat.language === 'bn' ? (choice.text_bn ?? choice.text) : choice.text
    // Typed "/…" makes room; other words stay in front.
    setDraft((now) => (/^\/\S*$/.test(now) || !now.trim() ? text : `${now.trimEnd()} ${text}`).slice(0, MAX_MESSAGE_LENGTH))
    closeList()
    box.current?.focus()
  }
  const attach = (next: Attachment | null) => {
    setProblem(null)
    setAttachment(next)
    box.current?.focus()
  }

  const submit = (event?: FormEvent) => {
    event?.preventDefault()
    const text = draft.trim()
    if ((!text && !attachment) || reply.isPending) return
    if (pending.current?.text !== text || pending.current.attachment !== attachment) pending.current = { text, attachment, id: randomId() }
    setProblem(null)
    reply.mutate({ message: text, client_id: pending.current.id, ...fieldsOf(attachment) }, {
      onSuccess: () => {
        pending.current = null
        setDraft((now) => (now.trim() === text ? '' : now))
        setAttachment((now) => (now === attachment ? null : now))
      },
      onError: (err) => {
        const fields = fieldErrorMap(err)
        setProblem(fields.message ?? fields.product_id ?? fields.order_id ?? fields.image ?? errorMessage(err))
      },
    })
  }
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.nativeEvent.isComposing) return
    if (listed) {
      if (event.key === 'Escape') {
        event.preventDefault()
        return closeList()
      }
      if (found.length > 0 && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
        event.preventDefault()
        return setActive((current + (event.key === 'ArrowDown' ? 1 : found.length - 1)) % found.length)
      }
      if (found.length > 0 && event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault()
        return choose(found[current]!)
      }
    }
    if (event.key !== 'Enter' || event.shiftKey) return
    event.preventDefault()
    submit()
  }
  const choosePicture = async (event: ChangeEvent<HTMLInputElement>) => {
    const chosen = event.target.files?.[0]
    // The same file can be chosen again.
    event.target.value = ''
    if (!chosen) return
    const small = await shrinkPicture(chosen)
    if (small) attach({ kind: 'image', file: small })
    else setProblem(t('liveChats.picture.unreadable'))
  }

  return (
    <form onSubmit={submit} noValidate className="relative flex flex-col gap-1.5 border-t p-3">
      {listed && <QuickList id={`${fieldId}-quick`} found={found} active={current} language={chat.language} none={quick.length === 0} onChoose={choose} />}
      {attachment && <Attached attachment={attachment} onRemove={() => attach(null)} />}
      <Label htmlFor={fieldId} className="sr-only">{t('liveChats.reply')}</Label>
      <div className="flex items-end gap-2">
        <Textarea
          ref={box}
          id={fieldId}
          rows={2}
          maxLength={MAX_MESSAGE_LENGTH}
          value={draft}
          placeholder={t('liveChats.reply.placeholder')}
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? `${fieldId}-problem` : `${fieldId}-hint`}
          aria-autocomplete="list"
          aria-controls={listed ? `${fieldId}-quick` : undefined}
          aria-activedescendant={listed && found.length > 0 ? `${fieldId}-quick-${current}` : undefined}
          onChange={(e) => write(e.target.value)}
          onKeyDown={onKeyDown}
          onBlur={() => setAsked(false)}
          className="max-h-40 min-h-11 flex-1"
        />
        <Button type="submit" size="icon" aria-label={t('liveChats.send')} disabled={reply.isPending || (draft.trim() === '' && !attachment)}>
          {reply.isPending ? <Loader2Icon className="animate-spin" /> : <SendHorizontalIcon />}
        </Button>
      </div>
      {problem ? (
        <p id={`${fieldId}-problem`} role="alert" className="text-sm text-destructive">{problem}</p>
      ) : (
        <p id={`${fieldId}-hint`} className="text-xs text-muted-foreground">{t(chat.status === 'closed' ? 'liveChats.reply.closed' : 'liveChats.reply.hint')}</p>
      )}
      <div role="group" aria-label={t('liveChats.reply.add')} className="-ml-2 flex flex-wrap gap-1">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          // The box keeps the focus: the list belongs to it.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            box.current?.focus()
            setActive(0)
            setAsked(!listed)
            setDismissed(listed)
          }}
        >
          <ZapIcon data-icon="inline-start" /> {t('liveChats.quick')}
        </Button>
        <ProductPicker onPick={(product) => attach({ kind: 'product', product })} />
        {can('web_orders.view') && <OrderPicker chat={chat} onPick={(order) => attach({ kind: 'order', order })} />}
        <input ref={file} type="file" accept={PICTURE_TYPES} hidden onChange={(event) => void choosePicture(event)} data-testid="reply-file" />
        <Button type="button" variant="ghost" size="sm" onClick={() => file.current?.click()}><ImagePlusIcon data-icon="inline-start" /> {t('liveChats.card.image')}</Button>
      </div>
    </form>
  )
}

/** Above the box; the box keeps the focus and says which one is marked. */
function QuickList({ id, found, active, language, none, onChoose }: { id: string; found: QuickReply[]; active: number; language: 'en' | 'bn'; none: boolean; onChoose: (reply: QuickReply) => void }) {
  const t = useT()
  const canSet = useCan()('storefront.manage')
  const marked = useRef<HTMLLIElement>(null)
  useEffect(() => {
    marked.current?.scrollIntoView({ block: 'nearest' })
  }, [active])
  return (
    <div className="absolute inset-x-3 bottom-full z-10 mb-1 max-h-64 overflow-y-auto rounded-lg border bg-popover p-1 text-sm text-popover-foreground shadow-md" onMouseDown={(e) => e.preventDefault()}>
      {found.length === 0 ? (
        <p className="p-2 text-muted-foreground">
          {t(none ? 'liveChats.quick.none' : 'liveChats.quick.noMatch')}{' '}
          {none && canSet && <Link to="/live-chats/settings" className="text-primary underline underline-offset-2">{t('liveChats.quick.add')}</Link>}
        </p>
      ) : (
        <ul id={id} role="listbox" aria-label={t('liveChats.quick')}>
          {found.map((reply, i) => (
            <li
              key={reply.shortcut}
              ref={i === active ? marked : undefined}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === active}
              onClick={() => onChoose(reply)}
              className={cn('flex cursor-pointer flex-col gap-0.5 rounded-md px-2 py-1.5 hover:bg-accent', i === active && 'bg-accent')}
            >
              <span className="font-medium">/{reply.shortcut}</span>
              <span className="line-clamp-2 text-muted-foreground">{language === 'bn' ? (reply.text_bn ?? reply.text) : reply.text}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function Attached({ attachment, onRemove }: { attachment: Attachment; onRemove: () => void }) {
  const t = useT()
  return (
    <div className="flex items-start gap-2" data-testid="reply-attachment">
      {attachment.kind === 'image' ? <LocalPicture file={attachment.file} alt={t('liveChats.picture.toSend')} className="h-20 max-w-40 rounded-lg border object-contain" /> : <ChatCardView card={attachment.kind === 'product' ? { type: 'product', product: attachment.product } : { type: 'order', order: { ...attachment.order, own: true } }} />}
      <Button type="button" variant="ghost" size="icon" aria-label={t('liveChats.attached.remove')} onClick={onRemove}><XIcon /></Button>
    </div>
  )
}
