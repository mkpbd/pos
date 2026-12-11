import { useCallback, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { PrinterIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { recordReceiptPrint, salesKeys, type Sale } from '@/features/sales/api'
import { Receipt, ReceiptPrinter } from '@/features/sales/components/receipt'
import { RECEIPT_FORMATS, type ReceiptFormat } from '@/features/sales/receipt-formats'
import { useT } from '@/i18n/use-i18n'

const FORMAT_KEY = 'pos-receipt-format'

function savedFormat(): ReceiptFormat {
  const saved = typeof localStorage === 'undefined' ? null : localStorage.getItem(FORMAT_KEY)
  return saved && saved in RECEIPT_FORMATS ? (saved as ReceiptFormat) : '80mm'
}

/**
 * Receipt preview with a format choice (remembered per device) and printing. BR1: every print is
 * counted on the server; from the second one on (here or anywhere) the receipt says "COPY".
 */
export function ReceiptDialog({
  sale,
  open,
  onOpenChange,
  title,
  description,
  closeLabel,
  printAction,
  actions,
}: {
  sale: Sale | null
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: React.ReactNode
  closeLabel?: string
  /** POS1d: replaces the Print button (the till prints on its receipt printer; `browser.print` is the fallback); BR1: `copy` marks the next print a reprint, `printed` records a print made elsewhere. */
  printAction?: (browser: { print: () => void; printing: boolean; copy: boolean; printed: () => void }) => React.ReactNode
  /** POS1d: more buttons before Print (e.g. "Send receipt"). */
  actions?: React.ReactNode
}) {
  const t = useT()
  const [format, setFormat] = useState<ReceiptFormat>(savedFormat)
  const [printing, setPrinting] = useState(false)
  const donePrinting = useCallback(() => setPrinting(false), [])
  const queryClient = useQueryClient()
  // BR1: prints made from this dialog, on top of what the server already counted for this sale.
  const [printed, setPrinted] = useState<{ saleId: string; count: number }>({ saleId: '', count: 0 })
  const copy = !!sale && (sale.receipt.prints ?? 0) + (printed.saleId === sale.id ? printed.count : 0) > 0
  const recordPrint = useCallback(() => {
    if (!sale) return
    setPrinted((p) => ({ saleId: sale.id, count: p.saleId === sale.id ? p.count + 1 : 1 }))
    void recordReceiptPrint(sale.id).then(() => queryClient.invalidateQueries({ queryKey: salesKeys.detail(sale.id) }))
  }, [sale, queryClient])
  const printInBrowser = () => {
    if (!sale) return
    setPrinting(true)
    recordPrint()
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription asChild><div>{description}</div></DialogDescription>}
        </DialogHeader>
        {sale && (
          <div className="flex justify-center overflow-x-auto rounded-md border bg-muted/40 p-3">
            <div className="shadow-sm">
              <Receipt sale={sale} format={format} copy={copy} />
            </div>
          </div>
        )}
        <DialogFooter className="gap-2 sm:justify-between">
          <Select
            value={format}
            onValueChange={(v) => {
              setFormat(v as ReceiptFormat)
              try { localStorage.setItem(FORMAT_KEY, v) } catch { /* storage unavailable */ }
            }}
          >
            <SelectTrigger className="w-44" aria-label={t('till.receipt.format')}><SelectValue /></SelectTrigger>
            <SelectContent>
              {(Object.keys(RECEIPT_FORMATS) as ReceiptFormat[]).map((f) => <SelectItem key={f} value={f}>{t(`common.receiptFormat.${f}`)}</SelectItem>)}
            </SelectContent>
          </Select>
          <div className="flex flex-wrap gap-2">
            {actions}
            {printAction ? printAction({ print: printInBrowser, printing, copy, printed: recordPrint }) : (
              <Button variant="outline" disabled={!sale || printing} onClick={printInBrowser}>
                <PrinterIcon data-icon="inline-start" /> {t('till.receipt.print')}
              </Button>
            )}
            <Button autoFocus onClick={() => onOpenChange(false)}>{closeLabel ?? t('common.close')}</Button>
          </div>
        </DialogFooter>
        {sale && printing && <ReceiptPrinter sale={sale} format={format} copy={copy} onDone={donePrinting} />}
      </DialogContent>
    </Dialog>
  )
}
