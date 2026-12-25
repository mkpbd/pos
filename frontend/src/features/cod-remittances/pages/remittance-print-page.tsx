import { useEffect, useRef } from 'react'
import { useNavigate, useParams } from 'react-router'
import { ArrowLeftIcon, PrinterIcon } from 'lucide-react'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/features/auth/use-auth'
import { useCodRemittanceQuery } from '@/features/cod-remittances/api'
import { courierName, lineNumber } from '@/features/cod-remittances/remittances'
import { useT } from '@/i18n/use-i18n'
import { formatMoney } from '@/lib/money'

// Same paper set-up as the order sheets: A4, no admin chrome when printed.
const PRINT_CSS = `
@page { size: A4; margin: 12mm; }
@media print {
  html, body { background: #fff !important; color: #000 !important; }
  .print-sheet { box-shadow: none !important; border: 0 !important; margin: 0 !important; padding: 0 !important; max-width: none !important; }
  .print-sheet tr { break-inside: avoid; page-break-inside: avoid; }
}
`

// The method on paper, in English like the order sheets.
const METHOD: Record<string, string> = { bank_transfer: 'Bank transfer', cash: 'Cash', mobile_banking: 'Mobile banking' }

/** CR1: /cod-remittances/:remittanceId/print — the remittance as an A4 statement; opens the print dialog once. */
export function CodRemittancePrintPage() {
  const t = useT()
  const me = useAuth()
  const navigate = useNavigate()
  const { remittanceId } = useParams()
  const { data: r, error, isPending, refetch } = useCodRemittanceQuery(remittanceId)
  const printed = useRef(false)

  useEffect(() => {
    if (!r || printed.current) return
    printed.current = true
    const timer = window.setTimeout(() => window.print(), 300)
    return () => window.clearTimeout(timer)
  }, [r])

  useEffect(() => {
    if (!r) return
    const previous = document.title
    document.title = t('cod.print.title', { number: r.number })
    return () => {
      document.title = previous
    }
  }, [r, t])

  const back = () => (window.history.length > 1 ? navigate(-1) : navigate(remittanceId ? `/cod-remittances/${remittanceId}` : '/cod-remittances'))
  const c = r?.currency ?? me.organization?.base_currency

  return (
    <div className="min-h-svh bg-neutral-100 print:bg-white">
      <style>{PRINT_CSS}</style>
      <div className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-2 border-b bg-background p-3 print:hidden">
        <Button variant="outline" onClick={back}><ArrowLeftIcon data-icon="inline-start" /> {t('common.back')}</Button>
        <h1 className="text-sm font-medium">{t('cod.print.heading')}</h1>
        <Button onClick={() => window.print()} disabled={!r}><PrinterIcon data-icon="inline-start" /> {t('webOrders.detail.print')}</Button>
      </div>
      <main className="flex flex-col gap-6 p-4 print:p-0">
        {isPending ? (
          <LoadingState rows={6} label={t('cod.detail.loading')} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : (
          <article className="print-sheet mx-auto flex w-full max-w-[210mm] flex-col gap-4 bg-white p-8 text-black shadow-md print:shadow-none" aria-label={`COD remittance ${r.number}`}>
            <header className="flex items-start justify-between gap-4 border-b border-neutral-300 pb-3">
              <div className="text-base font-bold">{me.organization?.name ?? ''}</div>
              <div className="text-right text-lg font-bold tracking-wide uppercase">COD remittance</div>
            </header>
            <div className="grid gap-4 text-sm sm:grid-cols-3 print:grid-cols-3">
              <div>
                <div className="text-xs font-semibold text-neutral-600 uppercase">Remittance</div>
                <div className="font-mono text-base font-bold">{r.number}</div>
                <div>Received {r.received_at.slice(0, 10)}</div>
              </div>
              <div>
                <div className="text-xs font-semibold text-neutral-600 uppercase">Courier</div>
                <div>{courierName(r)}</div>
                {r.reference && <div>Statement <span className="font-mono">{r.reference}</span></div>}
              </div>
              <div>
                <div className="text-xs font-semibold text-neutral-600 uppercase">Paid by</div>
                <div>{r.method_label || METHOD[r.method] || r.method}</div>
                <div>{r.lines.length} {r.lines.length === 1 ? 'order' : 'orders'}</div>
              </div>
            </div>

            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b border-neutral-400 text-left">
                  <th className="py-1 pr-2">Order</th>
                  <th className="py-1 pr-2">Tracking</th>
                  <th className="py-1 pr-2">Customer</th>
                  <th className="py-1 pr-2">Delivered</th>
                  <th className="py-1 text-right">Amount</th>
                </tr>
              </thead>
              <tbody>
                {r.lines.map((l) => (
                  <tr key={l.order_id ?? `deleted-${lineNumber(l)}`} className="border-b border-neutral-200 align-top">
                    <td className="py-1 pr-2 font-mono">{lineNumber(l)}</td>
                    <td className="py-1 pr-2 font-mono text-xs">{l.tracking_number ?? ''}</td>
                    <td className="py-1 pr-2">{l.contact_name ?? ''}{l.contact_phone && <span className="text-neutral-600"> · {l.contact_phone}</span>}</td>
                    <td className="py-1 pr-2">{l.delivered_at ? l.delivered_at.slice(0, 10) : ''}</td>
                    <td className="py-1 text-right font-mono">{formatMoney(l.amount, c)}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <dl className="ml-auto grid w-full max-w-xs grid-cols-[1fr_auto] gap-x-4 gap-y-0.5 text-sm" aria-label={`Amounts of ${r.number}`}>
              <dt>Collected</dt>
              <dd className="text-right font-mono">{formatMoney(r.gross_amount, c)}</dd>
              <dt>Courier fee</dt>
              <dd className="text-right font-mono">−{formatMoney(r.fee_amount, c)}</dd>
              <dt className="border-t border-neutral-400 pt-1 font-bold">Received</dt>
              <dd className="border-t border-neutral-400 pt-1 text-right font-mono font-bold">{formatMoney(r.net_amount, c)}</dd>
            </dl>
            {r.note && <p className="text-sm"><span className="font-semibold">Note:</span> {r.note}</p>}
          </article>
        )}
      </main>
    </div>
  )
}
