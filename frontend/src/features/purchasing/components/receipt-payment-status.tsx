import { useState } from 'react'
import { WalletIcon } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useCan } from '@/features/auth/use-auth'
import type { GoodsReceipt } from '@/features/purchasing/api'
import { BILL_STATUS, billStatusLabel, creditTypeLabel, prefillFromBills } from '@/features/purchasing/bills'
import { RecordPaymentDialog } from '@/features/purchasing/pages/payment-pages'
import { useI18n } from '@/i18n/use-i18n'
import { compareDecimal } from '@/lib/money'

/** SC4a: the receipt as a bill — Unpaid / Partly paid / Paid, what is open, and what paid it. */
export function ReceiptPaymentStatus({ receipt }: { receipt: GoodsReceipt }) {
  const can = useCan()
  const { t, money: formatMoney } = useI18n()
  const [paying, setPaying] = useState(false)
  // Older API responses carry no payment fields: show nothing rather than a guess.
  if (!receipt.payment_status) return null
  const status = BILL_STATUS[receipt.payment_status]
  const open = receipt.open ?? '0.00'
  const allocations = receipt.allocations ?? []
  const canPay = can('purchases.pay') && !!receipt.supplier && compareDecimal(open, '0') > 0

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle className="flex items-center gap-2 text-base">
          {t('purchasing.paymentStatus.title')} <Badge variant={status.variant}>{billStatusLabel(receipt.payment_status)}</Badge>
        </CardTitle>
        {canPay && <Button size="sm" onClick={() => setPaying(true)}><WalletIcon data-icon="inline-start" /> {t('purchasing.paymentStatus.pay')}</Button>}
      </CardHeader>
      <CardContent className="flex flex-col gap-3 text-sm">
        <dl className="grid grid-cols-3 gap-2">
          <div><dt className="text-muted-foreground">{t('purchasing.paymentStatus.bill')}</dt><dd className="font-mono">{formatMoney(receipt.payable_total ?? receipt.total, receipt.currency)}</dd></div>
          <div><dt className="text-muted-foreground">{t('purchasing.paymentStatus.paid')}</dt><dd className="font-mono">{formatMoney(receipt.paid ?? '0.00', receipt.currency)}</dd></div>
          <div><dt className="text-muted-foreground">{t('purchasing.paymentStatus.open')}</dt><dd className="font-mono font-semibold">{formatMoney(open, receipt.currency)}</dd></div>
        </dl>
        {allocations.length > 0 && (
          <Table aria-label={t('purchasing.paymentStatus.table')}>
            <TableHeader>
              <TableRow>
                <TableHead>{t('purchasing.paymentStatus.applied')}</TableHead>
                <TableHead>{t('purchasing.col.date')}</TableHead>
                <TableHead className="text-right">{t('purchasing.col.amount')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {allocations.map((a, i) => (
                <TableRow key={`${a.credit_type}-${a.credit_id ?? ''}-${i}`}>
                  <TableCell>{creditTypeLabel(a.credit_type)} <span className="font-mono text-xs text-muted-foreground">{a.number}</span></TableCell>
                  <TableCell>{a.date ?? '—'}</TableCell>
                  <TableCell className="text-right font-mono">{formatMoney(a.amount)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
      {canPay && receipt.supplier && (
        <RecordPaymentDialog
          open={paying}
          onOpenChange={setPaying}
          supplierId={receipt.supplier.id}
          prefill={prefillFromBills([{ type: 'goods_receipt', id: receipt.id, open }])}
        />
      )}
    </Card>
  )
}
