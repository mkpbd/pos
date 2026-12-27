import { Link, useParams, useSearchParams } from 'react-router'
import { ArrowLeftIcon, ChevronRightIcon, MessagesSquareIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { AccountShell } from '../account/account-pages'
import { Spinner, primaryButtonClass, secondaryButtonClass } from '../account/form-controls'
import { useStorefront } from '../api'
import { Pagination } from '../catalog/listing-toolbar'
import { storeFormError } from '../form-errors'
import { useLocale } from '../i18n/locale'
import { privatePage, useDocumentMeta } from '../use-document-meta'
import { useAccountChatQuery, useAccountChatsQuery } from './api'
import { ChatMessage } from './messages'
import { openLiveChat } from './open'
import { cardName } from './words'

const hrefFor = (page: number) => (page > 1 ? `/account/chats?page=${page}` : '/account/chats')

function Failed({ error, onRetry }: { error: Error; onRetry: () => void }) {
  const { t } = useLocale()
  return (
    <div className="mt-6 rounded-sf-card bg-sf-surface p-6">
      <p role="alert">{storeFormError(error, t)}</p>
      <button type="button" className={`${primaryButtonClass} mt-3`} onClick={onRetry}>{t('common.tryAgain')}</button>
    </div>
  )
}

/** Opens the chat panel; not there while live chat is off. */
function ChatButton({ className }: { className: string }) {
  const { t } = useLocale()
  if (!useStorefront().live_chat?.enabled) return null
  return <button type="button" className={className} onClick={openLiveChat}>{t('livechat.launcher')}</button>
}

/** /account/chats — LC1b: the shopper's chats with the shop's staff, the last written in first (?page=). */
export function AccountChatsPage() {
  const { t, formatDateTime } = useLocale()
  useDocumentMeta(privatePage(t('livechat.account.title')))
  const [params] = useSearchParams()
  const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1)
  const chats = useAccountChatsQuery(page)
  const data = chats.data

  return (
    <AccountShell title={t('livechat.account.title')}>
      <p className="text-sm">{t('livechat.account.intro')}</p>
      {chats.error && !data ? (
        <Failed error={chats.error} onRetry={() => void chats.refetch()} />
      ) : !data ? (
        <Spinner label={t('livechat.account.loading')} />
      ) : data.items.length === 0 ? (
        <div className="mt-6 flex flex-col items-center gap-4 rounded-sf-card bg-sf-surface p-10 text-center">
          <MessagesSquareIcon aria-hidden className="size-12 text-sf-border" />
          <p className="font-semibold text-sf-heading">{t('livechat.account.empty')}</p>
          <ChatButton className={primaryButtonClass} />
        </div>
      ) : (
        <>
          <ul className={cn('mt-6 flex flex-col gap-3 transition-opacity', chats.isPlaceholderData && 'opacity-60')} aria-label={t('livechat.account.list')} aria-busy={chats.isPlaceholderData}>
            {data.items.map((chat) => (
              <li key={chat.id}>
                <Link to={`/account/chats/${chat.id}`} className="flex items-center gap-4 rounded-sf-card bg-sf-surface p-4 transition hover:shadow-md focus-visible:shadow-md">
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                      <span className="font-semibold text-sf-heading">{formatDateTime(chat.last_message_at)}</span>
                      <span className="text-xs">{t(chat.status === 'open' ? 'livechat.account.open' : 'livechat.account.closed')}</span>
                    </span>
                    <span className="block truncate text-sm">
                      {t(chat.last_role === 'staff' ? 'livechat.staff' : 'livechat.you')} {chat.preview ?? (chat.last_card && cardName(t, chat.last_card))}
                    </span>
                  </span>
                  <ChevronRightIcon aria-hidden className="size-5 shrink-0 text-sf-border" />
                </Link>
              </li>
            ))}
          </ul>
          <Pagination pagination={data.pagination} hrefFor={hrefFor} />
        </>
      )}
    </AccountShell>
  )
}

/** /account/chats/:chatId — LC1b: one of them, to read; the answer goes in the chat panel. */
export function AccountChatPage() {
  const { t, formatDateTime } = useLocale()
  useDocumentMeta(privatePage(t('livechat.account.title')))
  const { chatId = '' } = useParams()
  const chat = useAccountChatQuery(chatId)
  const first = chat.data?.pages[0]
  const messages = chat.data?.pages.toReversed().flatMap((page) => page.messages) ?? []

  return (
    <AccountShell title={t('livechat.account.title')}>
      <Link to="/account/chats" className="inline-flex items-center gap-2 text-sm font-semibold text-sf-heading hover:text-sf-accent">
        <ArrowLeftIcon aria-hidden className="size-4" /> {t('livechat.account.back')}
      </Link>
      {first ? (
        <section aria-label={t('livechat.messages')} className="mt-4 flex flex-col gap-4 rounded-sf-card bg-sf-canvas p-4 text-sm ring-1 ring-sf-border">
          <p className="text-center text-xs">{t('livechat.account.started', { when: formatDateTime(first.started_at) })}</p>
          {chat.hasNextPage && (
            <button type="button" className={`${secondaryButtonClass} self-center`} disabled={chat.isFetchingNextPage} onClick={() => void chat.fetchNextPage()}>{t('livechat.account.older')}</button>
          )}
          <ol className="flex flex-col gap-3">{messages.map((message) => <ChatMessage key={message.id} message={message} />)}</ol>
          <ChatButton className={`${primaryButtonClass} self-center`} />
        </section>
      ) : chat.error ? (
        <Failed error={chat.error} onRetry={() => void chat.refetch()} />
      ) : (
        <Spinner label={t('livechat.loading')} />
      )}
    </AccountShell>
  )
}
