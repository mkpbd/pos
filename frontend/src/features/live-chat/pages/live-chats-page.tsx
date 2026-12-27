import { Link, useParams } from 'react-router'
import { SettingsIcon } from 'lucide-react'
import { PageHeader } from '@/components/common/page-header'
import { Button } from '@/components/ui/button'
import { useCan } from '@/features/auth/use-auth'
import { useLiveChatSettingsQuery } from '@/features/live-chat/api'
import { InboxList } from '@/features/live-chat/components/inbox-list'
import { Thread } from '@/features/live-chat/components/thread'
import { useT } from '@/i18n/use-i18n'
import { cn } from '@/lib/utils'

/** /live-chats/:chatId? (live_chat.answer): the chats of the online store, and the chosen one beside them; on a phone one at a time. */
export function LiveChatsPage() {
  const t = useT()
  const { chatId = null } = useParams()
  const canSet = useCan()('storefront.manage')
  const settings = useLiveChatSettingsQuery(canSet)

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={t('nav.liveChats')}
        description={t('liveChats.intro')}
        actions={canSet && <Button asChild variant="outline"><Link to="/live-chats/settings"><SettingsIcon data-icon="inline-start" /> {t('liveChats.settings')}</Link></Button>}
      />
      {settings.data && !settings.data.enabled && (
        <p role="note" className="rounded-lg border border-dashed p-3 text-sm">
          {t('liveChats.off')} <Link to="/live-chats/settings" className="text-primary underline underline-offset-2">{t('liveChats.off.link')}</Link>
        </p>
      )}
      <div className="grid h-[calc(100dvh-13rem)] min-h-[26rem] gap-4 lg:grid-cols-[22rem_minmax(0,1fr)]">
        <div className={cn('min-h-0 [&>section]:h-full', chatId && 'hidden lg:block')}><InboxList selected={chatId} /></div>
        <div className={cn('min-h-0 [&>section]:h-full', !chatId && 'hidden lg:block')}>
          {chatId ? (
            <Thread key={chatId} id={chatId} />
          ) : (
            <div className="grid h-full place-items-center rounded-lg border border-dashed text-sm text-muted-foreground">{t('liveChats.choose')}</div>
          )}
        </div>
      </div>
    </div>
  )
}
