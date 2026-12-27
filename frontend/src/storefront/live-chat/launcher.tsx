import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router'
import { MessagesSquareIcon } from 'lucide-react'
import { useStorefront } from '../api'
import { isPreviewContext } from '../assistant/visibility'
import { useLocale } from '../i18n/locale'
import type { StoreLiveChatBootstrap } from '../types'
import { onOpenLiveChat } from './open'
import { useLiveChat } from './use-live-chat'

/** Set on <html> while the live chat's button shows: other buttons, the footer and share rows make room (storefront.css). */
export const LIVE_CHAT_ATTRIBUTE = 'data-sf-live-chat'

const loadPanel = () => import('./live-chat-panel')
const LiveChatPanel = lazy(loadPanel)

/**
 * LC1a: the button that opens the chat with the shop's staff, on every store page while live chat is on;
 * never in previews or the builder canvas. The panel is its own chunk.
 */
export function LiveChatLauncher() {
  const bootstrap = useStorefront()
  const location = useLocation()
  const liveChat = bootstrap.live_chat
  if (!liveChat?.enabled || bootstrap.preview || isPreviewContext(location)) return null
  return <Launcher liveChat={liveChat} />
}

function Launcher({ liveChat }: { liveChat: StoreLiveChatBootstrap }) {
  const { t } = useLocale()
  const [open, setOpen] = useState(false)
  const [mounted, setMounted] = useState(false)
  const button = useRef<HTMLButtonElement>(null)
  const chat = useLiveChat(open)

  useLayoutEffect(() => {
    const root = document.documentElement
    root.setAttribute(LIVE_CHAT_ATTRIBUTE, '')
    return () => root.removeAttribute(LIVE_CHAT_ATTRIBUTE)
  }, [])

  const show = () => {
    setMounted(true)
    setOpen(true)
  }
  useEffect(() => onOpenLiveChat(show), [])

  const prefetch = () => void loadPanel().catch(() => {})
  return (
    <>
      <button
        ref={button}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onPointerEnter={prefetch}
        onFocus={prefetch}
        onClick={show}
        className="sf-live-chat-launcher fixed right-4 z-40 grid size-14 place-items-center rounded-full bg-sf-accent text-sf-accent-foreground shadow-lg ring-2 ring-white/80 hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sf-accent"
        data-testid="live-chat-launcher"
      >
        <MessagesSquareIcon aria-hidden className="size-7" />
        <span className="sr-only">{chat.unread > 0 ? t('livechat.launcherNew', { count: chat.unread }) : t('livechat.launcher')}</span>
        {chat.unread > 0 && (
          <span aria-hidden className="absolute -top-1 -right-1 grid h-6 min-w-6 place-items-center rounded-full bg-sf-sale px-1.5 text-xs font-bold text-white ring-2 ring-white" data-testid="live-chat-unread">
            {chat.unread > 9 ? '9+' : chat.unread}
          </span>
        )}
      </button>
      {mounted && (
        <Suspense fallback={<span role="status" className="sr-only">{t('livechat.loading')}</span>}>
          <LiveChatPanel liveChat={liveChat} chat={chat} open={open} onOpenChange={setOpen} returnFocus={button} />
        </Suspense>
      )}
    </>
  )
}
