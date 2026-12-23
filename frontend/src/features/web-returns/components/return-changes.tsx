import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { ArrowUpRightIcon, BanIcon, CheckIcon, ChevronDownIcon, HandCoinsIcon, Loader2Icon, MoreHorizontalIcon, PackageCheckIcon, PanelRightIcon, PrinterIcon, ReceiptIcon, type LucideIcon } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { useCan } from '@/features/auth/use-auth'
import { isRetryable, useIdempotencyKey } from '@/features/returns/api'
import { useBulkReturnMutation, useWebReturnQuery, type BulkReturnResult, type BulkReturnStep, type WebReturnAction, type WebReturnRow } from '@/features/web-returns/api'
import { ReturnActionDialog } from '@/features/web-returns/components/return-action-dialog'
import { returnActionLabel, returnActions, returnErrorMessage } from '@/features/web-returns/returns'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'

const RETURN_ACTION_ICONS: Record<WebReturnAction, LucideIcon> = {
  approve: CheckIcon,
  reject: BanIcon,
  receive: PackageCheckIcon,
  refund: HandCoinsIcon,
}

/**
 * WR1: a row's ⋯ menu: open, quick view, the return's steps (the same dialogs as its page;
 * the return loads on first opening), its order and its return slip.
 */
export function ReturnRowMenu({ row, listState, onQuickView }: { row: WebReturnRow; listState: unknown; onQuickView: (id: string) => void }) {
  const t = useT()
  const can = useCan()
  const navigate = useNavigate()
  const [wanted, setWanted] = useState(false)
  const detail = useWebReturnQuery(wanted ? row.id : undefined)
  const [action, setAction] = useState<WebReturnAction | null>(null)
  const ret = detail.data
  const steps = ret && can('web_orders.refund') ? returnActions(ret) : []

  return (
    <>
      <DropdownMenu onOpenChange={(o) => o && setWanted(true)}>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={t('webReturns.menu.label', { number: row.number })} title={t('webReturns.menu.label', { number: row.number })}>
            <MoreHorizontalIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-max min-w-52">
          <DropdownMenuItem asChild>
            <Link to={`/web-returns/${row.id}`} state={listState}><ArrowUpRightIcon /> {t('webReturns.menu.open')}</Link>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => onQuickView(row.id)}><PanelRightIcon /> {t('webReturns.menu.quickView')}</DropdownMenuItem>
          {can('web_orders.refund') &&
            (detail.isPending ? (
              <DropdownMenuItem disabled><Loader2Icon className="animate-spin" /> {t('webReturns.menu.loading')}</DropdownMenuItem>
            ) : detail.error ? (
              <DropdownMenuItem disabled className="text-destructive">{errorMessage(detail.error)}</DropdownMenuItem>
            ) : (
              steps.length > 0 && (
                <>
                  <DropdownMenuSeparator />
                  {steps.map((step) => {
                    const Icon = RETURN_ACTION_ICONS[step]
                    return (
                      <DropdownMenuItem key={step} variant={step === 'reject' ? 'destructive' : 'default'} onSelect={() => setAction(step)}>
                        <Icon /> {returnActionLabel(step)}
                      </DropdownMenuItem>
                    )
                  })}
                </>
              )
            ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem asChild>
            <Link to={`/web-orders/${row.order.id}`}><ReceiptIcon /> {t('webReturns.menu.order', { number: row.order.number })}</Link>
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void navigate(`/web-returns/${row.id}/print`)}><PrinterIcon /> {t('webReturns.slip.button')}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {action && ret && <ReturnActionDialog key={action} ret={ret} action={action} onClose={() => setAction(null)} />}
    </>
  )
}

const BULK_STEPS: BulkReturnStep[] = ['approve', 'receive']

/** WR1: the selected returns' Actions menu; a step none of them can take is greyed with why. Refunds stay one by one. */
export function BulkReturnMenu({ ids, busy, onStep }: { ids: Record<BulkReturnStep, string[]>; busy: boolean; onStep: (step: BulkReturnStep) => void }) {
  const t = useT()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" disabled={busy}>
          {busy ? <Loader2Icon className="animate-spin" data-icon="inline-start" /> : null}
          {t('webReturns.bulk.button')} <ChevronDownIcon data-icon="inline-end" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-max min-w-56">
        {BULK_STEPS.map((step) => {
          const Icon = RETURN_ACTION_ICONS[step]
          const count = ids[step].length
          return (
            <DropdownMenuItem key={step} disabled={count === 0} onSelect={() => onStep(step)}>
              <Icon />
              <span className="flex flex-col">
                {t(`webReturns.bulk.${step}`, { count })}
                {count === 0 && <span className="text-xs text-muted-foreground">{t(`webReturns.bulk.none.${step}`)}</span>}
              </span>
            </DropdownMenuItem>
          )
        })}
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled>
          <HandCoinsIcon />
          <span className="text-xs text-muted-foreground">{t('webReturns.bulk.refundOneByOne')}</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * WR1: confirms a bulk step (approve takes an optional note for every return), runs it and
 * shows each return's outcome. Stays mounted while it runs so the answer is never lost.
 */
export function BulkReturnDialog({ step, ids, rows, onClose, onDone }: { step: BulkReturnStep | null; ids: string[]; rows: WebReturnRow[]; onClose: () => void; onDone: (results: BulkReturnResult[]) => void }) {
  const t = useT()
  const bulk = useBulkReturnMutation()
  const idempotency = useIdempotencyKey()
  const [note, setNote] = useState('')
  const [results, setResults] = useState<BulkReturnResult[] | null>(null)
  const open = step !== null
  const numbers = rows.filter((r) => ids.includes(r.id)).map((r) => r.number)

  const close = () => {
    if (bulk.isPending) return
    setResults(null)
    setNote('')
    onClose()
  }
  const run = () => {
    if (!step || ids.length === 0 || bulk.isPending) return
    const input = { step, returnIds: [...ids], note: step === 'approve' ? note.trim() || undefined : undefined }
    bulk.mutate(
      { ...input, idempotencyKey: idempotency.keyFor(input) },
      {
        onSuccess: (res) => {
          idempotency.settle()
          setResults(res)
          onDone(res)
        },
        onError: (e) => {
          idempotency.settle(e)
          toast.error(returnErrorMessage(e))
          if (isRetryable(e)) toast.message(t('webOrders.retrySafely'))
        },
      },
    )
  }
  const done = results?.filter((r) => r.ok).length ?? 0

  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent>
        {step && (
          <>
            <DialogHeader>
              <DialogTitle>{t(`webReturns.bulk.title.${step}`, { count: ids.length })}</DialogTitle>
              <DialogDescription>{results ? t(`webReturns.bulk.done.${step}`, { count: done }) : t(`webReturns.bulk.explain.${step}`)}</DialogDescription>
            </DialogHeader>
            {results ? (
              <ul className="flex max-h-80 flex-col gap-1 overflow-y-auto text-sm" aria-label={t('webReturns.bulk.results')}>
                {results.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 border-b py-1 last:border-0">
                    {r.number ? <Link to={`/web-returns/${r.id}`} className="font-mono underline-offset-4 hover:underline">{r.number}</Link> : <span className="text-muted-foreground">{t('webReturns.bulk.unknown')}</span>}
                    {r.ok ? <Badge variant="success">{t(`webReturns.bulk.ok.${step}`)}</Badge> : <span className="text-destructive">{r.message ?? r.error_code}</span>}
                  </li>
                ))}
              </ul>
            ) : (
              <>
                <p className="font-mono text-sm break-words text-muted-foreground">{numbers.join(', ')}</p>
                {step === 'approve' && (
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="bulk-return-note">{t('webReturns.bulk.note')}</Label>
                    <Textarea id="bulk-return-note" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('webReturns.bulk.notePlaceholder')} />
                  </div>
                )}
              </>
            )}
            <DialogFooter>
              {results ? (
                <Button onClick={close}>{t('common.done')}</Button>
              ) : (
                <>
                  <Button variant="outline" onClick={close} disabled={bulk.isPending}>{t('common.cancel')}</Button>
                  <Button onClick={run} disabled={bulk.isPending || ids.length === 0}>
                    {bulk.isPending && <Loader2Icon className="animate-spin" data-icon="inline-start" />}
                    {t(`webReturns.bulk.${step}`, { count: ids.length })}
                  </Button>
                </>
              )}
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
