import { useState } from 'react'
import { BanIcon, PlusIcon } from 'lucide-react'
import { ExportMenu } from '@/components/common/export-menu'
import { PageHeader } from '@/components/common/page-header'
import { PageItem, PagePart } from '@/components/common/page-part'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useCan } from '@/features/auth/use-auth'
import { SectionTabs } from '@/features/inventory/components/inventory-tabs'
import { PURCHASING_TABS } from '@/features/inventory/sections'
import { supplierMethodLabel, useSupplierRefundsQuery } from '@/features/purchasing/api'
import { RecordRefundDialog, VoidNote, VoidSupplierMoneyDialog, type VoidTarget } from '@/features/purchasing/pages/payment-pages'
import { useI18n } from '@/i18n/use-i18n'

/** /purchasing/supplier-refunds — money suppliers gave back (ST1), with voids. */
export function SupplierRefundsPage() {
  const can = useCan()
  const { t, money: formatMoney } = useI18n()
  const [page, setPage] = useState(1)
  const [recording, setRecording] = useState(false)
  const [voiding, setVoiding] = useState<VoidTarget | null>(null)
  const { data, error, isPending, refetch } = useSupplierRefundsQuery({ page })
  const canPay = can('purchases.pay')

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('purchasing.title')}
        description={t('purchasing.refunds.description')}
        actions={
          <>
            <PageItem id="export"><ExportMenu list="supplierRefunds" title={t('purchasing.export.supplierRefunds')} disabled={!data?.items.length} /></PageItem>
            {canPay && <PageItem id="create">{(words) => <Button onClick={() => setRecording(true)}><PlusIcon data-icon="inline-start" /> {words(t('purchasing.money.recordRefund'))}</Button>}</PageItem>}
          </>
        }
      />
      <SectionTabs tabs={PURCHASING_TABS} label={t('purchasing.sections')} />
      <PagePart id="table">
        {isPending ? (
          <LoadingState rows={4} label={t('purchasing.refunds.loading')} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : data.items.length === 0 ? (
          <EmptyState title={t('purchasing.refunds.empty')} description={t('purchasing.refunds.emptyDescription')} />
        ) : (
          <>
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead column="number">{t('purchasing.col.number')}</TableHead>
                    <TableHead column="supplier">{t('purchasing.col.supplier')}</TableHead>
                    <TableHead column="received_on">{t('purchasing.col.receivedOn')}</TableHead>
                    <TableHead column="method" className="hidden sm:table-cell">{t('purchasing.col.method')}</TableHead>
                    <TableHead column="reference" className="hidden md:table-cell">{t('purchasing.col.reference')}</TableHead>
                    <TableHead column="amount" className="text-right">{t('purchasing.col.amount')}</TableHead>
                    {canPay && <TableHead column="actions"><span className="sr-only">{t('purchasing.col.actions')}</span></TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((r) => (
                    <TableRow key={r.id} className={r.voided_at ? 'text-muted-foreground' : undefined}>
                      <TableCell column="number" className="font-mono text-sm">
                        {r.number}
                        {r.voided_at && <Badge variant="destructive" className="ml-2">{t('purchasing.void.badge')}</Badge>}
                      </TableCell>
                      <TableCell column="supplier" className="text-sm">{r.supplier?.name}<VoidNote doc={r} /></TableCell>
                      <TableCell column="received_on" className="text-sm">{r.received_on}</TableCell>
                      <TableCell column="method" className="hidden sm:table-cell"><Badge variant="outline">{supplierMethodLabel(r.method)}</Badge></TableCell>
                      <TableCell column="reference" className="hidden font-mono text-sm md:table-cell">{r.reference ?? '—'}</TableCell>
                      <TableCell column="amount" className={r.voided_at ? 'text-right font-mono line-through' : 'text-right font-mono'}>{formatMoney(r.amount, r.currency)}</TableCell>
                      {canPay && (
                        <TableCell column="actions" className="text-right">
                          {!r.voided_at && <Button variant="ghost" size="icon-sm" aria-label={t('purchasing.void.aria', { number: r.number })} onClick={() => setVoiding({ kind: 'refund', doc: r })}><BanIcon /></Button>}
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <PagePart id="pagination"><PaginationBar pagination={data.pagination} onPageChange={setPage} /></PagePart>
          </>
        )}
      </PagePart>
      {canPay && <RecordRefundDialog open={recording} onOpenChange={setRecording} />}
      {canPay && <VoidSupplierMoneyDialog target={voiding} onOpenChange={(o) => { if (!o) setVoiding(null) }} />}
    </div>
  )
}
