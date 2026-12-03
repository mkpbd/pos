import { useId, useState } from 'react'
import { PaginationBar } from '@/components/common/pagination-bar'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useBackInStockQuery } from '@/features/products/api'
import { useI18n } from '@/i18n/use-i18n'

type Status = 'open' | 'notified'

const DATE_FORMAT: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' }

/**
 * Shoppers who asked to hear when a sold-out variant is back (P1a §3). They get one e-mail as soon
 * as the variant can be sold again; the "Waiting" count also shows per row in the variant grid.
 */
export function BackInStockCard({ productId }: { productId: string }) {
  const ids = useId()
  const { t, dateTime } = useI18n()
  const formatDate = (iso: string) => dateTime(iso, DATE_FORMAT)
  const [status, setStatus] = useState<Status>('open')
  const [page, setPage] = useState(1)
  const query = useBackInStockQuery(productId, { page, status })

  return (
    <Card id="back-in-stock" role="region" aria-labelledby={`${ids}-title`}>
      <CardHeader>
        <CardTitle id={`${ids}-title`}>{t('products.backInStock.title')}</CardTitle>
        <CardDescription>{t('products.backInStock.description')}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <Tabs value={status} onValueChange={(v) => { setStatus(v as Status); setPage(1) }}>
          <TabsList aria-label={t('products.backInStock.status')}>
            <TabsTrigger value="open">{t('products.backInStock.waiting')}</TabsTrigger>
            <TabsTrigger value="notified">{t('products.backInStock.notified')}</TabsTrigger>
          </TabsList>
        </Tabs>
        {query.isPending ? (
          <LoadingState rows={3} label={t('products.backInStock.loading')} />
        ) : query.error ? (
          <ErrorState error={query.error} onRetry={() => query.refetch()} />
        ) : query.data.items.length === 0 ? (
          <p className="rounded-md border border-dashed p-4 text-center text-sm text-muted-foreground">
            {status === 'open' ? t('products.backInStock.emptyWaiting') : t('products.backInStock.emptyNotified')}
          </p>
        ) : (
          <>
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('products.backInStock.email')}</TableHead>
                    <TableHead>{t('products.backInStock.variant')}</TableHead>
                    <TableHead>{t('products.backInStock.askedOn')}</TableHead>
                    <TableHead>{t('products.backInStock.statusColumn')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {query.data.items.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="break-all">{r.email}</TableCell>
                      <TableCell>{r.variant_label}</TableCell>
                      <TableCell className="whitespace-nowrap text-sm text-muted-foreground">{formatDate(r.created_at)}</TableCell>
                      <TableCell>
                        {r.notified_at ? <Badge variant="success">{t('products.backInStock.emailed', { date: formatDate(r.notified_at) })}</Badge> : <Badge variant="warning">{t('products.backInStock.waiting')}</Badge>}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <PaginationBar pagination={query.data.pagination} onPageChange={setPage} />
          </>
        )}
      </CardContent>
    </Card>
  )
}
