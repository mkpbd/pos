import { useState, type FormEvent } from 'react'
import { Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { BillAllocations } from '@/features/purchasing/components/bill-allocations'
import {
  allocationProblems,
  creditKey,
  creditLabel,
  hasProblems,
  toAllocationInput,
  useApplyCreditMutation,
  useOpenBillsQuery,
  type AllocationValues,
  type SupplierCredit,
} from '@/features/purchasing/bills'
import { useIdempotencyKey } from '@/features/returns/api'
import { useI18n } from '@/i18n/use-i18n'
import { fieldErrorMap } from '@/lib/forms'
import { compareDecimal } from '@/lib/money'

type Props = {
  supplierId: string
  /** Every credit of the supplier; only those with something unallocated can be picked. */
  credits: SupplierCredit[]
  /** creditKey() of the credit to start with. */
  initial: string | null
  open: boolean
  onOpenChange: (open: boolean) => void
  currency?: string
}

/** SC4a: applies an advance payment or a return to open bills, oldest first or by hand. */
export function ApplyCreditDialog({ open, onOpenChange, ...props }: Props) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">{open && <ApplyCreditForm {...props} onDone={() => onOpenChange(false)} />}</DialogContent>
    </Dialog>
  )
}

function ApplyCreditForm({ supplierId, credits, initial, currency, onDone }: Omit<Props, 'open' | 'onOpenChange'> & { onDone: () => void }) {
  const { t, money: formatMoney } = useI18n()
  const available = credits.filter((c) => compareDecimal(c.unallocated, '0') > 0)
  const [picked, setPicked] = useState<string>(initial ?? (available[0] ? creditKey(available[0]) : ''))
  const [values, setValues] = useState<AllocationValues>({})
  const [error, setError] = useState<string | null>(null)
  const bills = useOpenBillsQuery(supplierId)
  const apply = useApplyCreditMutation()
  const idempotency = useIdempotencyKey()
  const credit = available.find((c) => creditKey(c) === picked)
  const total = credit?.unallocated ?? '0'
  const problems = allocationProblems(total, bills.data?.items ?? [], values)
  const chosen = toAllocationInput(values)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!credit || chosen.length === 0 || hasProblems(problems)) return
    const input = { credit_type: credit.credit_type, credit_id: credit.credit_id, allocations: chosen }
    apply.mutate(
      { supplierId, input, idempotencyKey: idempotency.keyFor(input) },
      {
        onSuccess: () => {
          idempotency.settle()
          toast.success(t('purchasing.applyCredit.applied', { credit: creditLabel(credit), count: chosen.length }))
          onDone()
        },
        onError: (err) => {
          idempotency.settle(err)
          setError(Object.values(fieldErrorMap(err))[0] ?? null)
        },
      },
    )
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('purchasing.applyCredit.title')}</DialogTitle>
        <DialogDescription>{t('purchasing.applyCredit.description')}</DialogDescription>
      </DialogHeader>
      <form id="apply-credit-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="apply-credit">{t('purchasing.applyCredit.credit')}</Label>
          <Select value={picked || undefined} onValueChange={(v) => { setPicked(v); setValues({}); setError(null) }}>
            <SelectTrigger id="apply-credit" className="w-full"><SelectValue placeholder={t('purchasing.applyCredit.placeholder')} /></SelectTrigger>
            <SelectContent>
              {available.map((c) => (
                <SelectItem key={creditKey(c)} value={creditKey(c)}>{t('purchasing.applyCredit.option', { credit: creditLabel(c), amount: formatMoney(c.unallocated, currency) })}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {credit && (
          <BillAllocations
            bills={bills.data?.items}
            isPending={bills.isPending}
            error={bills.error}
            onRetry={() => bills.refetch()}
            values={values}
            onChange={(next) => { setValues(next); setError(null) }}
            total={total}
            problems={problems}
            currency={currency}
            fillLabel={t('purchasing.applyCredit.fill')}
            remainderLabel={t('purchasing.applyCredit.remainder')}
          />
        )}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </form>
      <DialogFooter>
        <Button variant="outline" onClick={onDone} disabled={apply.isPending}>{t('common.cancel')}</Button>
        <Button type="submit" form="apply-credit-form" disabled={apply.isPending || !credit || chosen.length === 0 || hasProblems(problems)}>
          {apply.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
          {t('purchasing.applyCredit.apply')}
        </Button>
      </DialogFooter>
    </>
  )
}
