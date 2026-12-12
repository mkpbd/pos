import { useRef, useState } from 'react'
import { Loader2Icon } from 'lucide-react'
import { FormField } from '@/components/common/form-field'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useCreateLayawayMutation, type LayawaySettings } from '@/features/layaways/api'
import { TenderForm } from '@/features/layaways/components/tender-form'
import { emptyTender, percentOf, tendersProblem, tendersTotal, toTenders, type TenderRow } from '@/features/layaways/tenders'
import type { CartInput, PricedCart } from '@/features/pos/api'
import type { CustomerRef } from '@/features/pos/cart-store'
import { errorMessage } from '@/i18n/api-errors'
import { useI18n } from '@/i18n/use-i18n'
import { compareDecimal, subtractDecimal } from '@/lib/money'

/** The local calendar day `days` from today as an ISO date. */
function plusDays(days: number): string {
  const d = new Date()
  d.setDate(d.getDate() + days)
  return d.toLocaleDateString('en-CA')
}

/**
 * LAY1: put the cart on layaway — the customer pays a deposit now, the goods are set aside at
 * today's prices, and the rest is due by the chosen date. Opens a layaway, not a sale.
 */
export function LayawayDialog({
  cartInput,
  priced,
  customer,
  settings,
  cashReady,
  onClose,
  onDone,
}: {
  cartInput: CartInput
  priced: PricedCart
  customer: CustomerRef
  settings: LayawaySettings
  cashReady: boolean
  onClose: () => void
  /** Called after the layaway is opened (the till empties the cart). */
  onDone: (layaway: { number: string; balance: string; due_date: string }) => void
}) {
  const { t, money, date } = useI18n()
  const create = useCreateLayawayMutation()
  const latest = plusDays(settings.max_days)
  const minimum = percentOf(priced.total, settings.min_deposit_percent)
  const [dueDate, setDueDate] = useState(latest)
  const [rows, setRows] = useState<TenderRow[]>([emptyTender(minimum === '0.00' ? '' : minimum)])
  const [touched, setTouched] = useState(false)
  const pending = useRef<{ fingerprint: string; key: string } | null>(null)

  const paying = tendersTotal(rows)
  const dateError = dueDate === '' ? t('layaways.till.dueDateRequired') : dueDate <= plusDays(0) || dueDate > latest ? t('layaways.till.dueDateHint', { days: String(settings.max_days), date: date(latest) }) : null
  const error =
    dateError
    ?? tendersProblem(rows, cashReady)
    ?? (compareDecimal(paying, minimum) < 0 ? t('layaways.till.depositTooSmall', { amount: money(minimum, priced.currency) }) : null)
    ?? (compareDecimal(paying, priced.total) > 0 ? t('layaways.till.depositTooBig') : null)

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setTouched(true)
    if (error || create.isPending) return
    const input = { ...cartInput, customer_id: customer.id, due_date: dueDate, payments: toTenders(rows) }
    const fingerprint = JSON.stringify(input)
    const key = pending.current?.fingerprint === fingerprint ? pending.current.key : crypto.randomUUID()
    pending.current = { fingerprint, key }
    create.mutate({ input, idempotencyKey: key }, {
      onSuccess: (layaway) => { pending.current = null; onDone(layaway) },
    })
  }

  const close = () => { if (!create.isPending) onClose() }

  return (
    <Dialog open onOpenChange={(o) => { if (!o) close() }}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t('layaways.till.title')}</DialogTitle>
          <DialogDescription>{t('layaways.till.description', { name: customer.name, count: String(priced.lines.length) })}</DialogDescription>
        </DialogHeader>
        <form id="layaway-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
          <p className="text-lg font-semibold">
            {t('layaways.till.total', { amount: money(priced.total, priced.currency) })}
            {settings.min_deposit_percent > 0 && <span className="block text-sm font-normal text-muted-foreground">{t('layaways.till.minDeposit', { amount: money(minimum, priced.currency), percent: String(settings.min_deposit_percent) })}</span>}
          </p>
          <FormField label={t('layaways.till.dueDate')} hint={t('layaways.till.dueDateHint', { days: String(settings.max_days), date: date(latest) })} error={touched ? dateError ?? undefined : undefined}>
            <Input type="date" className="w-48" value={dueDate} min={plusDays(1)} max={latest} onChange={(e) => setDueDate(e.target.value)} />
          </FormField>
          <TenderForm rows={rows} onChange={setRows} idPrefix="layaway" />
          <p className="text-sm">
            {t('layaways.tender.sum', { amount: money(paying, priced.currency) })}
            {' · '}
            {t('layaways.detail.balance')}: <span className="font-mono">{money(compareDecimal(paying, priced.total) > 0 ? '0.00' : subtractDecimal(priced.total, paying, 2), priced.currency)}</span>
          </p>
          {touched && error && error !== dateError && <p role="alert" className="text-sm text-destructive">{error}</p>}
          {create.error && <p role="alert" className="text-sm text-destructive">{errorMessage(create.error)}</p>}
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={close}>{t('common.cancel')}</Button>
          <Button type="submit" form="layaway-form" disabled={create.isPending}>
            {create.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            {t('layaways.till.confirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
