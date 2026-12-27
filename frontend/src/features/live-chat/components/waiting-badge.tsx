import { useWaitingChatsQuery } from '@/features/live-chat/api'
import { useT } from '@/i18n/use-i18n'

/** LC1a: in the menu, how many chats wait for an answer. */
export function WaitingBadge() {
  const t = useT()
  const count = useWaitingChatsQuery(true).data ?? 0
  if (count === 0) return null
  return (
    <span className="ml-auto flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-destructive px-1.5 text-[11px] font-semibold text-white dark:bg-red-700" data-testid="live-chats-waiting">
      <span aria-hidden>{count > 99 ? '99+' : count}</span>
      <span className="sr-only">{t('liveChats.waiting', { count })}</span>
    </span>
  )
}
