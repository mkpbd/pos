import { useEffect, useRef } from 'react'
import { useNavigate, useParams } from 'react-router'
import { ArrowLeftIcon, PrinterIcon } from 'lucide-react'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/features/auth/use-auth'
import { useWebReturnQuery, type WebReturn } from '@/features/web-returns/api'
import { customerName, lineName, trimQuantity } from '@/features/web-returns/returns'
import { addressText } from '@/features/web-orders/order-shortcuts'
import { formatDateTime } from '@/features/web-orders/orders'
import { useT } from '@/i18n/use-i18n'
import { formatMoney, isZeroDecimal } from '@/lib/money'

// Same paper set-up as the order sheets: A4, no admin chrome when printed.
const PRINT_CSS = `
@page { size: A4; margin: 12mm; }
@media print {
  html, body { background: #fff !important; color: #000 !important; }
  .print-sheet { box-shadow: none !important; border: 0 !important; margin: 0 !important; padding: 0 !important; max-width: none !important; }
  .print-sheet tr { break-inside: avoid; page-break-inside: avoid; }
}
`

// The status words on paper, in English like the order sheets.
const STATUS: Record<string, string> = {
  requested: 'Requested',
  approved: 'Approved',
  rejected: 'Rejected',
  received: 'Received',
  refunded: 'Refunded',
  cancelled: 'Cancelled',
}

function Slip({ ret, organization, timeZone }: { ret: WebReturn; organization: string; timeZone: string | undefined }) {
  const c = ret.currency
  const name = customerName(ret)
  const phone = ret.contact?.phone ?? ret.contact_phone ?? null
  const decided = ret.lines.some((l) => l.restock !== null)
  const delivery = !isZeroDecimal(ret.shipping_refund)
  return (
    <article className="print-sheet mx-auto flex w-full max-w-[210mm] flex-col gap-4 bg-white p-8 text-black shadow-md print:shadow-none" aria-label={`Return slip ${ret.number}`}>
      <header className="flex items-start justify-between gap-4 border-b border-neutral-300 pb-3">
        <div className="text-base font-bold">{organization}</div>
        <div className="text-right text-lg font-bold tracking-wide uppercase">Return slip</div>
      </header>
      <div className="grid gap-4 text-sm sm:grid-cols-3 print:grid-cols-3">
        <div>
          <div className="text-xs font-semibold text-neutral-600 uppercase">Return</div>
          <div className="font-mono text-base font-bold">{ret.number}</div>
          <div>{formatDateTime(ret.created_at, timeZone, true)}</div>
          <div>{ret.status_label || STATUS[ret.status] || ret.status}</div>
        </div>
        <div>
          <div className="text-xs font-semibold text-neutral-600 uppercase">Customer</div>
          {ret.shipping_address ? (
            <address className="whitespace-pre-line not-italic">{addressText(ret.shipping_address)}</address>
          ) : (
            <>
              <div>{name ?? 'Guest'}</div>
              {phone && <div>{phone}</div>}
            </>
          )}
          {ret.shipping_address && phone && ret.shipping_address.phone !== phone && <div>Contact {phone}</div>}
        </div>
        <div>
          <div className="text-xs font-semibold text-neutral-600 uppercase">Order</div>
          <div className="font-mono font-bold">{ret.order.number}</div>
          <div>Reason: {ret.reason_label || ret.reason_code}</div>
        </div>
      </div>

      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b border-neutral-400 text-left">
            <th className="py-1 pr-2">Item</th>
            <th className="py-1 pr-2">SKU</th>
            <th className="py-1 pr-2 text-right">Qty</th>
            <th className="py-1 pr-2 text-right">Amount</th>
            {decided ? <th className="py-1 text-left">Stock</th> : <th className="w-16 py-1 text-center">Checked</th>}
          </tr>
        </thead>
        <tbody>
          {ret.lines.map((l) => (
            <tr key={l.id ?? l.order_line_id} className="border-b border-neutral-200 align-top">
              <td className="py-1 pr-2">{lineName(l)}</td>
              <td className="py-1 pr-2 font-mono text-xs">{l.sku ?? ''}</td>
              <td className="py-1 pr-2 text-right font-mono">{trimQuantity(l.quantity)}</td>
              <td className="py-1 pr-2 text-right font-mono">{formatMoney(l.amount, c)}</td>
              {decided ? (
                <td className="py-1">{l.restock ? `Restocked${l.restocked_quantity ? ` ${trimQuantity(l.restocked_quantity)}` : ''}` : 'Written off'}</td>
              ) : (
                <td className="py-1 text-center"><span className="inline-block size-4 border border-neutral-500" aria-hidden /></td>
              )}
            </tr>
          ))}
        </tbody>
      </table>

      <dl className="ml-auto grid w-full max-w-xs grid-cols-[1fr_auto] gap-x-4 gap-y-0.5 text-sm" aria-label={`Refund of ${ret.number}`}>
        {delivery && ret.items_amount !== undefined && (
          <>
            <dt>Items</dt>
            <dd className="text-right font-mono">{formatMoney(ret.items_amount, c)}</dd>
            <dt>Delivery</dt>
            <dd className="text-right font-mono">{formatMoney(ret.shipping_refund ?? '0', c)}</dd>
          </>
        )}
        <dt className="border-t border-neutral-400 pt-1 font-bold">Refund</dt>
        <dd className="border-t border-neutral-400 pt-1 text-right font-mono font-bold">{formatMoney(ret.refund_amount, c)}</dd>
      </dl>

      {ret.customer_note && <p className="text-sm"><span className="font-semibold">Customer note:</span> {ret.customer_note}</p>}

      <div className="mt-10 grid grid-cols-2 gap-10 text-sm">
        <div className="border-t border-neutral-500 pt-1">Received by</div>
        <div className="border-t border-neutral-500 pt-1">Customer</div>
      </div>
    </article>
  )
}

/** WR1: /web-returns/:returnId/print — the return slip, outside the admin chrome; opens the print dialog once. */
export function WebReturnPrintPage() {
  const t = useT()
  const me = useAuth()
  const navigate = useNavigate()
  const { returnId } = useParams()
  const { data, error, isPending, refetch } = useWebReturnQuery(returnId)
  const printed = useRef(false)

  useEffect(() => {
    if (!data || printed.current) return
    printed.current = true
    const timer = window.setTimeout(() => window.print(), 300)
    return () => window.clearTimeout(timer)
  }, [data])

  useEffect(() => {
    if (!data) return
    const previous = document.title
    document.title = t('webReturns.slip.title', { number: data.number })
    return () => {
      document.title = previous
    }
  }, [data, t])

  const back = () => (window.history.length > 1 ? navigate(-1) : navigate(returnId ? `/web-returns/${returnId}` : '/web-returns'))

  return (
    <div className="min-h-svh bg-neutral-100 print:bg-white">
      <style>{PRINT_CSS}</style>
      <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 border-b bg-background p-3 print:hidden">
        <Button variant="outline" onClick={back}><ArrowLeftIcon data-icon="inline-start" /> {t('common.back')}</Button>
        <h1 className="text-sm font-medium">{t('webReturns.slip.heading')}</h1>
        <Button onClick={() => window.print()} disabled={!data}><PrinterIcon data-icon="inline-start" /> {t('webOrders.detail.print')}</Button>
      </div>
      <main className="flex flex-col gap-6 p-4 print:p-0">
        {isPending ? (
          <LoadingState rows={6} label={t('webReturns.detail.loading')} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : (
          <Slip ret={data} organization={me.organization?.name ?? ''} timeZone={me.organization?.timezone} />
        )}
      </main>
    </div>
  )
}
