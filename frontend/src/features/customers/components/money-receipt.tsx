import { useCallback, useState } from 'react'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useCustomerPaymentQuery, type CustomerPayment } from '@/features/customers/api'
import { moneyReceiptSlip } from '@/features/customers/money-receipt'
import { SlipPrinter, StoredValueSlip } from '@/features/pos/components/stored-value-slip'
import { slipDocument } from '@/features/pos/printing/receipt-document'
import { TillPrintButton } from '@/features/pos/printing/till-print-button'
import { tillReceiptFormat } from '@/features/pos/stored-value-api'
import { useI18n } from '@/i18n/use-i18n'

/**
 * CT2: a due payment's money receipt inside a dialog. `fresh` = just taken: it prints by itself on
 * the till's own printer and opens the drawer for cash, like a sale; otherwise it is a copy.
 */
export function MoneyReceiptContent({ payment, fresh = false, onClose }: { payment: CustomerPayment; fresh?: boolean; onClose: () => void }) {
  const { t, money } = useI18n()
  const [printing, setPrinting] = useState(false)
  const donePrinting = useCallback(() => setPrinting(false), [])
  const slip = moneyReceiptSlip(payment, !fresh)
  const format = tillReceiptFormat()

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('customers.receipt.title', { number: payment.number })}</DialogTitle>
        <DialogDescription>
          {t('customers.receipt.description', { name: payment.customer?.name ?? '', amount: money(payment.amount, payment.currency) })}
        </DialogDescription>
      </DialogHeader>
      <div className="flex justify-center overflow-x-auto rounded-md border bg-muted/40 p-3">
        <div className="shadow-sm"><StoredValueSlip slip={slip} format={format} /></div>
      </div>
      <DialogFooter>
        <TillPrintButton
          job={{ key: `slip:${payment.number}`, build: () => slipDocument(slip), cash: payment.method === 'cash' }}
          auto={fresh}
          onBrowserPrint={() => setPrinting(true)}
          disabled={printing}
        />
        <Button autoFocus onClick={onClose}>{t('common.done')}</Button>
      </DialogFooter>
      {printing && <SlipPrinter slip={slip} format={format} onDone={donePrinting} />}
    </>
  )
}

/** The receipt of an earlier payment, for a reprint. */
export function MoneyReceiptDialog({ paymentId, onClose }: { paymentId: string | null; onClose: () => void }) {
  const { t } = useI18n()
  const { data, error, refetch } = useCustomerPaymentQuery(paymentId)

  return (
    <Dialog open={paymentId !== null} onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-md">
        {data ? <MoneyReceiptContent payment={data} onClose={onClose} /> : (
          <>
            <DialogHeader>
              <DialogTitle>{t('customers.receipt.titleShort')}</DialogTitle>
              <DialogDescription className="sr-only">{t('customers.receipt.loading')}</DialogDescription>
            </DialogHeader>
            {error ? <ErrorState error={error} onRetry={() => refetch()} /> : <LoadingState rows={4} label={t('customers.receipt.loading')} />}
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
