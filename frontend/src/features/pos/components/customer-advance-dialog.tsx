import { useCallback, useRef, useState } from 'react'
import { Loader2Icon } from 'lucide-react'
import { FormField } from '@/components/common/form-field'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import type { CustomerRef } from '@/features/pos/cart-store'
import type { TillContext } from '@/features/pos/components/sell-gift-card-dialog'
import { SlipPrinter, StoredValueSlip, type SlipData } from '@/features/pos/components/stored-value-slip'
import { slipDocument } from '@/features/pos/printing/receipt-document'
import { TillPrintButton } from '@/features/pos/printing/till-print-button'
import { TILL_MONEY_METHODS, tillReceiptFormat, useTopUpMutation, type TillMoneyMethod, type TopUpInput, type TopUpResult } from '@/features/pos/stored-value-api'
import { compareDecimal, formatMoney, MONEY_PATTERN } from '@/lib/money'
import { errorMessage } from '@/i18n/api-errors'
import { currentI18n, useI18n } from '@/i18n/use-i18n'
import { methodLabel } from '@/i18n/labels'

const MAX_ADVANCE = '10000000'
const METHODS = Object.keys(TILL_MONEY_METHODS) as TillMoneyMethod[]

function amountProblem(value: string): string | null {
  const { t, money } = currentI18n()
  const v = value.trim()
  if (v === '') return t('till.advance.amountRequired')
  if (!MONEY_PATTERN.test(v)) return t('till.sell.decimals')
  if (compareDecimal(v, '0') <= 0) return t('till.advance.positive')
  if (compareDecimal(v, MAX_ADVANCE) > 0) return t('till.advance.atMost', { amount: money(MAX_ADVANCE) })
  return null
}

/**
 * POS1b: the customer pays money in advance; it becomes store credit they spend at the till later.
 * The money comes in like a customer payment (cash into the open drawer).
 */
export function CustomerAdvanceDialog({
  till,
  customer,
  balance,
  onClose,
}: {
  till: TillContext
  customer: CustomerRef
  /** Current store credit, when this user may see it. */
  balance: string | null
  onClose: () => void
}) {
  const { t, money } = useI18n()
  const topUp = useTopUpMutation(customer.id)
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState<TillMoneyMethod>('cash')
  const [reference, setReference] = useState('')
  const [note, setNote] = useState('')
  const [touched, setTouched] = useState(false)
  const [done, setDone] = useState<{ result: TopUpResult; input: TopUpInput; at: string } | null>(null)
  const [printing, setPrinting] = useState(false)
  const donePrinting = useCallback(() => setPrinting(false), [])
  const pending = useRef<{ fingerprint: string; key: string } | null>(null)

  const amountError = amountProblem(amount)
  const error =
    amountError
    ?? (note.trim().length > 200 ? t('till.advance.noteTooLong') : null)
    ?? (method === 'cash' && !till.cashReady ? t('till.sell.cashNeedsSession') : null)
    ?? (till.storeId ? null : t('till.sell.chooseStore'))

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setTouched(true)
    if (error || topUp.isPending || !till.storeId) return
    const input: TopUpInput = {
      store_id: till.storeId,
      amount: amount.trim(),
      method,
      reference: method === 'cash' ? null : reference.trim() || null,
      note: note.trim() || null,
    }
    const fingerprint = JSON.stringify(input)
    const key = pending.current?.fingerprint === fingerprint ? pending.current.key : crypto.randomUUID()
    pending.current = { fingerprint, key }
    topUp.mutate({ input, idempotencyKey: key }, {
      onSuccess: (result) => { pending.current = null; setDone({ result, input, at: result.entry?.created_at ?? new Date().toISOString() }) },
    })
  }

  const close = () => { if (!topUp.isPending) onClose() }

  if (done) {
    const slip: SlipData = {
      organization: till.organization,
      branch: till.branch,
      title: 'Customer advance',
      number: done.result.receipt_number,
      at: done.at,
      cashier: till.cashier,
      rows: [
        { label: 'Customer', value: `${customer.name} (${customer.code})` },
        { label: 'Advance', value: formatMoney(done.input.amount, till.currency), bold: true },
        { label: `${TILL_MONEY_METHODS[done.input.method]}${done.input.reference ? ` (${done.input.reference})` : ''}`, value: formatMoney(done.input.amount) },
        { label: 'Store credit balance', value: formatMoney(done.result.balance, till.currency), bold: true },
      ],
      footer: 'Spend your store credit on your next purchase.',
    }
    const format = tillReceiptFormat()
    return (
      <Dialog open onOpenChange={(o) => { if (!o) onClose() }}>
        <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t('till.advance.receivedTitle')}</DialogTitle>
            <DialogDescription>
              {t('till.advance.received', { number: done.result.receipt_number, name: customer.name, amount: money(done.result.balance, till.currency) })}
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-center overflow-x-auto rounded-md border bg-muted/40 p-3">
            <div className="shadow-sm"><StoredValueSlip slip={slip} format={format} /></div>
          </div>
          <DialogFooter>
            <TillPrintButton
              job={{ key: `slip:${done.result.receipt_number}`, build: () => slipDocument(slip), cash: done.input.method === 'cash' }}
              auto
              onBrowserPrint={() => setPrinting(true)}
              disabled={printing}
            />
            <Button autoFocus onClick={onClose}>{t('common.done')}</Button>
          </DialogFooter>
          {printing && <SlipPrinter slip={slip} format={format} onDone={donePrinting} />}
        </DialogContent>
      </Dialog>
    )
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o) close() }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('till.cards.advance')}</DialogTitle>
          <DialogDescription>
            {t('till.advance.description', { name: customer.name })}
            {balance !== null && <> {t('till.advance.current', { amount: money(balance, till.currency) })}</>}
          </DialogDescription>
        </DialogHeader>
        <form id="customer-advance-form" onSubmit={submit} noValidate className="flex flex-col gap-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label={t('till.advance.amount')} error={touched ? amountError ?? undefined : undefined}>
              <Input inputMode="decimal" autoFocus className="font-mono" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </FormField>
            <div className="flex flex-col gap-1.5">
              <Label asChild><span>{t('till.sell.paidWith')}</span></Label>
              <Select value={method} onValueChange={(v) => setMethod(v as TillMoneyMethod)}>
                <SelectTrigger className="w-full" aria-label={t('till.sell.paidWith')}><SelectValue /></SelectTrigger>
                <SelectContent>{METHODS.map((m) => <SelectItem key={m} value={m}>{methodLabel(t, m)}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
          {method !== 'cash' && (
            <FormField label={t('till.advance.reference')}>
              <Input placeholder={t('pay.referencePlaceholder')} value={reference} onChange={(e) => setReference(e.target.value)} />
            </FormField>
          )}
          <FormField label={t('till.advance.note')}>
            <Input maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
          </FormField>
          {touched && error && error !== amountError && <p role="alert" className="text-sm text-destructive">{error}</p>}
          {topUp.error && <p role="alert" className="text-sm text-destructive">{errorMessage(topUp.error)}</p>}
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={close}>{t('common.cancel')}</Button>
          <Button type="submit" form="customer-advance-form" disabled={topUp.isPending}>
            {topUp.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            {t('till.advance.take')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
