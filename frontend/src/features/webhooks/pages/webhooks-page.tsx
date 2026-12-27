import { useState } from 'react'
import { CopyIcon, PlusIcon, SendIcon } from 'lucide-react'
import { toast } from 'sonner'
import { CardHead } from '@/components/common/card-head'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { PageHeader } from '@/components/common/page-header'
import { PageItem, PagePart } from '@/components/common/page-part'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import {
  DELIVERY_VARIANT,
  useDeleteWebhookMutation,
  useRotateWebhookSecretMutation,
  useTestWebhookMutation,
  useWebhooksQuery,
  type WebhookEndpoint,
} from '@/features/webhooks/api'
import { DeliveriesCard, DeliveryOutcome } from '@/features/webhooks/components/deliveries-card'
import { EndpointDialog } from '@/features/webhooks/components/endpoint-dialog'
import { errorMessage } from '@/i18n/api-errors'
import { enumLabel } from '@/i18n/labels'
import { useI18n } from '@/i18n/use-i18n'

/** The signing secret, shown once after an add or a new secret. */
function SecretDialog({ secret, onClose }: { secret: string | null; onClose: () => void }) {
  const { t } = useI18n()
  const copy = () => {
    if (!secret) return
    navigator.clipboard?.writeText(secret).then(() => toast.success(t('webhooks.copied')), () => toast.error(t('webhooks.copyFailed')))
  }
  return (
    <Dialog open={secret !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('webhooks.secretTitle')}</DialogTitle>
          <DialogDescription>{t('webhooks.secretHelp')}</DialogDescription>
        </DialogHeader>
        <code className="block rounded-md border bg-muted/40 p-3 font-mono text-sm break-all" data-testid="webhook-secret">{secret}</code>
        <DialogFooter>
          <Button variant="outline" onClick={copy}><CopyIcon data-icon="inline-start" aria-hidden /> {t('webhooks.copy')}</Button>
          <Button onClick={onClose}>{t('webhooks.secretSaved')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** How a receiver checks a delivery came from this shop. */
function SignatureHelp() {
  const { t } = useI18n()
  return (
    <Card>
      <CardHead h2 title={t('webhooks.verifyTitle')} description={t('webhooks.verifyHelp')} />
      <CardContent>
        <pre className="overflow-x-auto rounded-md border bg-muted/40 p-3 text-xs">{`X-Webhook-Signature: t=<unix time>,v1=<hex>
v1 = HMAC-SHA256(secret, "<t>.<raw request body>")`}</pre>
      </CardContent>
    </Card>
  )
}

/** /settings/webhooks (WH1, webhooks.manage): endpoints that get sales, orders and stock alerts as signed JSON. */
export function WebhooksPage() {
  const { t, dateTime } = useI18n()
  const { data, error, isPending, refetch } = useWebhooksQuery()
  const remove = useDeleteWebhookMutation()
  const rotate = useRotateWebhookSecretMutation()
  const test = useTestWebhookMutation()
  const [editing, setEditing] = useState<WebhookEndpoint | 'new' | null>(null)
  const [deleting, setDeleting] = useState<WebhookEndpoint | null>(null)
  const [rotating, setRotating] = useState<WebhookEndpoint | null>(null)
  const [secret, setSecret] = useState<string | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const endpoints = data?.endpoints ?? []
  const selected = endpoints.find((e) => e.id === selectedId) ?? endpoints[0]
  const full = data ? endpoints.length >= data.maxEndpoints : false

  const sendTest = (endpoint: WebhookEndpoint) =>
    test.mutate(endpoint.id, {
      onSuccess: (d) => {
        setSelectedId(endpoint.id)
        if (d.status === 'succeeded') toast.success(t('webhooks.testOk', { status: String(d.response_status ?? '') }))
        else toast.error(t('webhooks.testFailed', { reason: d.response_status !== null ? `HTTP ${d.response_status}` : enumLabel(t, 'webhooks.error', d.error ?? '') }))
      },
      onError: (e) => toast.error(errorMessage(e)),
    })

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <PageHeader
        title={t('webhooks.title')}
        description={t('webhooks.description')}
        actions={data && (
          <PageItem id="add">
            {(words) => (
              <Button onClick={() => setEditing('new')} disabled={full} title={full ? t('webhooks.full', { max: String(data.maxEndpoints) }) : undefined}>
                <PlusIcon data-icon="inline-start" aria-hidden /> {words(t('webhooks.add'))}
              </Button>
            )}
          </PageItem>
        )}
      />

      <PagePart id="endpoints">
        {isPending ? (
          <LoadingState rows={4} label={t('webhooks.loading')} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : endpoints.length === 0 ? (
          <EmptyState title={t('webhooks.empty')} description={t('webhooks.emptyHint')} />
        ) : (
            <Card>
              <CardHead h2 title={t('webhooks.endpoints')} description={t('webhooks.endpointsHelp')} />
              <CardContent>
                <div className="overflow-x-auto rounded-md border">
                  <Table aria-label={t('webhooks.endpoints')}>
                    <TableHeader>
                      <TableRow>
                        <TableHead column="url">{t('webhooks.url')}</TableHead>
                        <TableHead column="events">{t('webhooks.events')}</TableHead>
                        <TableHead column="last_delivery">{t('webhooks.lastDelivery')}</TableHead>
                        <TableHead column="actions" className="text-right">{t('webhooks.actions')}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {endpoints.map((e) => (
                        <TableRow key={e.id} data-state={selected?.id === e.id ? 'selected' : undefined}>
                          <TableCell column="url" className="max-w-xs">
                            <button type="button" className="text-left text-sm font-medium break-all hover:underline" onClick={() => setSelectedId(e.id)}>{e.url}</button>
                            {e.description && <span className="block text-xs text-muted-foreground">{e.description}</span>}
                            <span className="block font-mono text-xs text-muted-foreground">{e.secret_hint}</span>
                            {!e.is_active && <Badge variant="secondary" className="mt-1">{t('webhooks.off')}</Badge>}
                          </TableCell>
                          <TableCell column="events">
                            <div className="flex flex-wrap gap-1">{e.events.map((k) => <Badge key={k} variant="outline" className="font-mono">{k}</Badge>)}</div>
                          </TableCell>
                          <TableCell column="last_delivery" className="text-sm">
                            {e.last_delivery ? (
                              <>
                                <Badge variant={DELIVERY_VARIANT[e.last_delivery.status] ?? 'secondary'}>{enumLabel(t, 'webhooks.status', e.last_delivery.status)}</Badge>
                                <span className="block text-xs text-muted-foreground">{dateTime(e.last_delivery.at)}</span>
                              </>
                            ) : (
                              <span className="text-muted-foreground">{t('webhooks.never')}</span>
                            )}
                          </TableCell>
                          <TableCell column="actions" className="text-right whitespace-nowrap">
                            <PageItem id="test">
                              {(words) => (
                                <Button variant="outline" size="sm" disabled={test.isPending} onClick={() => sendTest(e)}>
                                  <SendIcon data-icon="inline-start" aria-hidden /> {words(t('webhooks.test'))}
                                </Button>
                              )}
                            </PageItem>
                            <PageItem id="edit">{(words) => <Button variant="ghost" size="sm" onClick={() => setEditing(e)}>{words(t('webhooks.editShort'))}</Button>}</PageItem>
                            <PageItem id="new_secret">{(words) => <Button variant="ghost" size="sm" onClick={() => setRotating(e)}>{words(t('webhooks.newSecret'))}</Button>}</PageItem>
                            <PageItem id="delete">{(words) => <Button variant="ghost" size="sm" className="text-destructive" onClick={() => setDeleting(e)}>{words(t('webhooks.delete'))}</Button>}</PageItem>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
                {test.data && (
                  <p className="mt-3 text-sm" role="status" data-testid="webhook-test-result">
                    {t('webhooks.lastTest')}{' '}
                    <Badge variant={DELIVERY_VARIANT[test.data.status] ?? 'secondary'}>{enumLabel(t, 'webhooks.status', test.data.status)}</Badge>{' '}
                    <DeliveryOutcome delivery={test.data} />
                  </p>
                )}
              </CardContent>
            </Card>
        )}
      </PagePart>
      {selected && <PagePart id="deliveries"><DeliveriesCard key={selected.id} endpoint={selected} /></PagePart>}

      {data && <PagePart id="signature"><SignatureHelp /></PagePart>}

      {editing !== null && data && (
        <EndpointDialog
          endpoint={editing === 'new' ? null : editing}
          events={data.events}
          open
          onOpenChange={(open) => !open && setEditing(null)}
          onCreated={(endpoint, s) => {
            setSelectedId(endpoint.id)
            setSecret(s)
          }}
        />
      )}
      <SecretDialog secret={secret} onClose={() => setSecret(null)} />
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={t('webhooks.deleteTitle')}
        description={t('webhooks.deleteHelp', { url: deleting?.url ?? '' })}
        confirmLabel={t('webhooks.delete')}
        pending={remove.isPending}
        onConfirm={() => deleting && remove.mutate(deleting.id, { onSuccess: () => { setDeleting(null); toast.success(t('webhooks.deleted')) }, onError: (e) => toast.error(errorMessage(e)) })}
      />
      <ConfirmDialog
        open={rotating !== null}
        onOpenChange={(open) => !open && setRotating(null)}
        title={t('webhooks.newSecretTitle')}
        description={t('webhooks.newSecretHelp')}
        confirmLabel={t('webhooks.newSecret')}
        pending={rotate.isPending}
        onConfirm={() => rotating && rotate.mutate(rotating.id, { onSuccess: (r) => { setRotating(null); setSecret(r.secret) }, onError: (e) => toast.error(errorMessage(e)) })}
      />
    </div>
  )
}
