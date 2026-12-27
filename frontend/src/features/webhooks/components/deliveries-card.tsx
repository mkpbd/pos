import { useState } from 'react'
import { RotateCwIcon } from 'lucide-react'
import { toast } from 'sonner'
import { PageItem } from '@/components/common/page-part'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import {
  DELIVERY_STATUSES,
  DELIVERY_VARIANT,
  useRetryDeliveryMutation,
  useWebhookDeliveriesQuery,
  useWebhookDeliveryQuery,
  type DeliveryStatus,
  type WebhookDelivery,
  type WebhookEndpoint,
} from '@/features/webhooks/api'
import { errorMessage } from '@/i18n/api-errors'
import { enumLabel } from '@/i18n/labels'
import { useI18n } from '@/i18n/use-i18n'

const ALL = 'all'

/** The receiver's answer in short: "HTTP 200 · 120 ms", or why it failed. */
export function DeliveryOutcome({ delivery }: { delivery: WebhookDelivery }) {
  const { t } = useI18n()
  return (
    <span className="text-xs text-muted-foreground">
      {delivery.response_status !== null && `HTTP ${delivery.response_status}`}
      {delivery.response_status !== null && delivery.duration_ms !== null && ' · '}
      {delivery.duration_ms !== null && t('webhooks.ms', { ms: String(delivery.duration_ms) })}
      {delivery.error && !delivery.error.startsWith('http_') && <span className="block text-destructive">{enumLabel(t, 'webhooks.error', delivery.error)}</span>}
    </span>
  )
}

function DeliveryDialog({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { t, dateTime } = useI18n()
  const { data, error, isPending, refetch } = useWebhookDeliveryQuery(id)
  return (
    <Dialog open={id !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t('webhooks.deliveryTitle')}</DialogTitle>
          <DialogDescription>{data ? `${data.event} · ${dateTime(data.created_at)}` : t('webhooks.deliveryLoading')}</DialogDescription>
        </DialogHeader>
        {isPending ? (
          <LoadingState rows={4} label={t('webhooks.deliveryLoading')} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : (
          <div className="flex min-w-0 flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={DELIVERY_VARIANT[data.status] ?? 'secondary'}>{enumLabel(t, 'webhooks.status', data.status)}</Badge>
              <DeliveryOutcome delivery={data} />
              <span className="text-xs text-muted-foreground">{t('webhooks.tries', { count: String(data.attempts) })}</span>
            </div>
            <p className="text-xs text-muted-foreground">{t('webhooks.eventId', { id: data.event_id })}</p>
            <div>
              <h3 className="mb-1 text-sm font-medium">{t('webhooks.payload')}</h3>
              <pre className="max-h-72 overflow-auto rounded-md border bg-muted/40 p-3 text-xs" data-testid="webhook-payload">{JSON.stringify(data.payload, null, 2)}</pre>
            </div>
            <div>
              <h3 className="mb-1 text-sm font-medium">{t('webhooks.response')}</h3>
              <pre className="max-h-40 overflow-auto rounded-md border bg-muted/40 p-3 text-xs whitespace-pre-wrap break-words">{data.response_body || t('webhooks.noResponse')}</pre>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

/** One endpoint's deliveries, newest first: status, answer, view the payload, send a failed one again (WH1). */
export function DeliveriesCard({ endpoint }: { endpoint: WebhookEndpoint }) {
  const { t, dateTime } = useI18n()
  const [page, setPage] = useState(1)
  const [status, setStatus] = useState<DeliveryStatus | typeof ALL>(ALL)
  const [viewing, setViewing] = useState<string | null>(null)
  const retry = useRetryDeliveryMutation()
  const { data, error, isPending, refetch } = useWebhookDeliveriesQuery(endpoint.id, page, status === ALL ? undefined : status)

  return (
    <Card>
      <CardHeader>
        <PageItem id="heading">{(words) => <CardTitle><h2>{words(t('webhooks.deliveries'))}</h2></CardTitle>}</PageItem>
        <CardDescription className="break-all">{endpoint.url}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <PageItem id="status_filter">
          {(words) => (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="webhook-delivery-status">{words(t('webhooks.status'))}</Label>
              <Select value={status} onValueChange={(v) => { setStatus(v as DeliveryStatus | typeof ALL); setPage(1) }}>
                <SelectTrigger id="webhook-delivery-status" className="w-40"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>{t('webhooks.allStatuses')}</SelectItem>
                  {DELIVERY_STATUSES.map((s) => <SelectItem key={s} value={s}>{t(`webhooks.status.${s}`)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}
        </PageItem>
        {isPending ? (
          <LoadingState rows={4} label={t('webhooks.deliveriesLoading')} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : data.items.length === 0 ? (
          <EmptyState title={t('webhooks.noDeliveries')} description={t('webhooks.noDeliveriesHint')} />
        ) : (
          <>
            <div className="overflow-x-auto rounded-md border">
              <Table aria-label={t('webhooks.deliveries')}>
                <TableHeader>
                  <TableRow>
                    <TableHead column="when">{t('webhooks.when')}</TableHead>
                    <TableHead column="event">{t('webhooks.event')}</TableHead>
                    <TableHead column="status">{t('webhooks.status')}</TableHead>
                    <TableHead column="actions" className="text-right">{t('webhooks.actions')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((d) => (
                    <TableRow key={d.id}>
                      <TableCell column="when" className="text-sm whitespace-nowrap">{dateTime(d.created_at)}</TableCell>
                      <TableCell column="event" className="font-mono text-sm">{d.event}</TableCell>
                      <TableCell column="status">
                        <Badge variant={DELIVERY_VARIANT[d.status] ?? 'secondary'}>{enumLabel(t, 'webhooks.status', d.status)}</Badge>
                        <span className="block"><DeliveryOutcome delivery={d} /></span>
                        {d.status === 'pending' && d.next_attempt_at && <span className="block text-xs text-muted-foreground">{t('webhooks.nextTry', { at: dateTime(d.next_attempt_at) })}</span>}
                        {d.attempts > 1 && <span className="block text-xs text-muted-foreground">{t('webhooks.tries', { count: String(d.attempts) })}</span>}
                      </TableCell>
                      <TableCell column="actions" className="text-right whitespace-nowrap">
                        <PageItem id="view">{(words) => <Button variant="ghost" size="sm" onClick={() => setViewing(d.id)}>{words(t('webhooks.view'))}</Button>}</PageItem>
                        {d.status === 'failed' && (
                          <PageItem id="retry">
                            {(words) => (
                              <Button
                                variant="outline"
                                size="sm"
                                disabled={retry.isPending}
                                onClick={() => retry.mutate(d.id, { onSuccess: () => toast.success(t('webhooks.retryQueued')), onError: (e) => toast.error(errorMessage(e)) })}
                              >
                                <RotateCwIcon data-icon="inline-start" aria-hidden /> {words(t('webhooks.retry'))}
                              </Button>
                            )}
                          </PageItem>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <PaginationBar pagination={data.pagination} onPageChange={setPage} />
          </>
        )}
      </CardContent>
      <DeliveryDialog id={viewing} onClose={() => setViewing(null)} />
    </Card>
  )
}
