import { useState } from 'react'
import { FlaskConicalIcon, PlugZapIcon, UnplugIcon, XIcon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { NetworkIcon } from '@/features/marketing/components/network-icon'
import { connectErrorText } from '@/features/marketing/social'
import {
  SOCIAL_CONNECT_URL,
  useDisconnectSocialMutation,
  useSelectSocialPageMutation,
  type SocialAccounts,
  type SocialMode,
} from '@/features/marketing/social-api'
import { formatDateTime } from '@/features/web-orders/orders'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'
import { fieldErrorMap } from '@/lib/forms'

export function ModeBadge({ mode }: { mode: SocialMode }) {
  const t = useT()
  return mode === 'sandbox' ? (
    <Badge variant="warning" data-testid="social-mode">
      <FlaskConicalIcon aria-hidden /> {t('marketing.connection.practiceBadge')}
    </Badge>
  ) : (
    <Badge variant="success" data-testid="social-mode">
      {t('marketing.connection.live')}
    </Badge>
  )
}

type Props = {
  accounts: SocialAccounts
  /** Live mode needs the app id and secret first (settings `live_ready`). */
  liveReady: boolean
  canManage: boolean
  timeZone: string | undefined
  /** `?error=` from the Facebook connection, until dismissed. */
  connectError: string | null
  onDismissError: () => void
}

/** The connected Facebook Page and Instagram account: connect, switch Page, disconnect. */
export function SocialConnectionCard({ accounts, liveReady, canManage, timeZone, connectError, onDismissError }: Props) {
  const t = useT()
  const select = useSelectSocialPageMutation()
  const disconnect = useDisconnectSocialMutation()
  const [confirming, setConfirming] = useState(false)
  const sandbox = accounts.mode === 'sandbox'
  const canConnect = sandbox || liveReady

  const pickPage = (pageId: string) =>
    select.mutate(pageId, {
      onSuccess: (saved) => toast.success(t('marketing.connection.postsGoTo', { page: saved.page?.name ?? t('marketing.connection.chosenPage') })),
      onError: (e) => toast.error(fieldErrorMap(e).page_id ?? errorMessage(e)),
    })

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>Facebook & Instagram</h2>
        </CardTitle>
        <CardDescription>{t('marketing.connection.description')}</CardDescription>
        <CardAction>
          <ModeBadge mode={accounts.mode} />
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {connectError && (
          <div role="alert" className="flex items-start justify-between gap-3 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm">
            <p>
              <span className="font-medium">{t('marketing.connection.notConnected')} </span>
              {connectErrorText(connectError)}
            </p>
            <Button variant="ghost" size="icon-sm" aria-label={t('marketing.connection.dismiss')} onClick={onDismissError}>
              <XIcon />
            </Button>
          </div>
        )}

        {sandbox && (
          <p role="note" className="rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">
            {t('marketing.connection.practiceNote')}
          </p>
        )}

        {accounts.connected && accounts.page ? (
          <>
            <dl className="grid gap-3 sm:grid-cols-2">
              <div className="flex items-start gap-3 rounded-md border p-3">
                <NetworkIcon target="facebook" className="mt-0.5" />
                <div className="min-w-0">
                  <dt className="text-xs text-muted-foreground">{t('marketing.connection.page')}</dt>
                  <dd className="truncate font-medium" data-testid="social-page-name">{accounts.page.name}</dd>
                </div>
              </div>
              <div className="flex items-start gap-3 rounded-md border p-3">
                <NetworkIcon target="instagram" className="mt-0.5" />
                <div className="min-w-0">
                  <dt className="text-xs text-muted-foreground">Instagram</dt>
                  <dd className="font-medium" data-testid="social-instagram">
                    {accounts.instagram ? (
                      <span className="truncate">@{accounts.instagram.username}</span>
                    ) : (
                      <span className="text-sm font-normal text-muted-foreground">
                        {t('marketing.connection.noInstagram')}
                      </span>
                    )}
                  </dd>
                </div>
              </div>
            </dl>
            {accounts.connected_at && (
              <p className="text-xs text-muted-foreground">
                {accounts.connected_by
                  ? t('marketing.connection.connectedBy', { date: formatDateTime(accounts.connected_at, timeZone), name: accounts.connected_by.name })
                  : t('marketing.connection.connectedAt', { date: formatDateTime(accounts.connected_at, timeZone) })}
              </p>
            )}
            {canManage && (
              <div className="flex flex-wrap items-end gap-3">
                {accounts.pages.length > 1 && (
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="social-page">{t('marketing.connection.postToPage')}</Label>
                    <Select value={accounts.page.id} disabled={select.isPending} onValueChange={pickPage}>
                      <SelectTrigger id="social-page" className="w-full sm:w-72">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {accounts.pages.map((p) => (
                          <SelectItem key={p.id} value={p.id}>
                            {p.instagram ? t('marketing.connection.pageWithInstagram', { name: p.name, username: p.instagram.username }) : t('marketing.connection.pageNoInstagram', { name: p.name })}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
                <Button variant="outline" onClick={() => setConfirming(true)}>
                  <UnplugIcon data-icon="inline-start" /> {t('marketing.connection.disconnect')}
                </Button>
              </div>
            )}
          </>
        ) : (
          <div className="flex flex-col gap-3">
            <p className="text-sm">
              {sandbox ? t('marketing.connection.nothingSandbox') : t('marketing.connection.nothingLive')}
            </p>
            {canManage &&
              (canConnect ? (
                <Button asChild className="self-start">
                  <a href={SOCIAL_CONNECT_URL}>
                    <PlugZapIcon data-icon="inline-start" /> {sandbox ? t('marketing.connection.connectDemo') : t('marketing.connection.connect')}
                  </a>
                </Button>
              ) : (
                <div className="flex flex-col gap-1">
                  <Button className="self-start" disabled aria-describedby="social-connect-help">
                    <PlugZapIcon data-icon="inline-start" /> {t('marketing.connection.connect')}
                  </Button>
                  <p id="social-connect-help" className="text-sm text-muted-foreground">
                    {t('marketing.connection.needsApp')}
                  </p>
                </div>
              ))}
            {!canManage && <p className="text-sm text-muted-foreground">{t('marketing.connection.askManager')}</p>}
          </div>
        )}
      </CardContent>

      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t('marketing.connection.disconnect.title')}
        description={t('marketing.connection.disconnect.description')}
        confirmLabel={t('marketing.connection.disconnect')}
        pending={disconnect.isPending}
        onConfirm={() =>
          disconnect.mutate(undefined, {
            onSuccess: () => toast.success(t('marketing.connection.disconnected')),
            onError: (e) => toast.error(errorMessage(e)),
            onSettled: () => setConfirming(false),
          })
        }
      />
    </Card>
  )
}
