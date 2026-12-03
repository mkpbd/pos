import { useState, type FormEvent } from 'react'
import { Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { acceptedQuantity } from '@/components/common/line-values'
import { SerialsDialog } from '@/components/common/serials-dialog'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { variantLabel } from '@/features/inventory/api'
import { useInspectReceiptMutation, type GoodsReceipt, type PurchaseLine } from '@/features/purchasing/api'
import { hasRejection, rejectionErrors, rejectionReasons } from '@/features/purchasing/quality'
import { useIdempotencyKey } from '@/features/returns/api'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'
import { trimDecimal } from '@/lib/money'

/** `serials`: the accepted serials of a serial-tracked line (null = all delivered ones). */
type Row = { rejected: string; reason: string; note: string; serials: string[] | null }
type RowErrors = ReturnType<typeof rejectionErrors> & { serials?: string }

/** Serials the accepted part of a serial-tracked line keeps: accepted + free units (null when none are tracked or not countable). */
function acceptedSerials(line: PurchaseLine, rejected: string): number | null {
  if (!line.serials?.length) return null
  const accepted = acceptedQuantity(trimDecimal(line.quantity), rejected)
  const bonus = trimDecimal(line.bonus_quantity ?? '0') || '0'
  if (accepted === null || !/^\d+$/.test(accepted) || !/^\d+$/.test(bonus)) return null
  return Number(accepted) + Number(bonus)
}

/** SC5: inspect a receipt awaiting inspection — what was rejected per line — then post it. */
export function InspectDialog({ receipt, open, onOpenChange }: { receipt: GoodsReceipt; open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useT()
  const inspect = useInspectReceiptMutation(receipt.id)
  const key = useIdempotencyKey()
  const lines = receipt.lines ?? []
  const [rows, setRows] = useState<Record<string, Row>>({})
  const [errors, setErrors] = useState<Record<string, RowErrors>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const row = (id: string): Row => rows[id] ?? { rejected: '', reason: '', note: '', serials: null }
  const set = (id: string, patch: Partial<Row>) => setRows((current) => ({ ...current, [id]: { ...row(id), ...patch } }))

  const submit = (e: FormEvent) => {
    e.preventDefault()
    setFormError(null)
    const found = Object.fromEntries(
      lines
        .map((l) => {
          const r = row(l.id)
          const found: RowErrors = rejectionErrors({ quantity: l.quantity, rejected: r.rejected, reason: r.reason, note: r.note, allowDecimal: l.variant?.allow_decimal ?? true, unit: l.variant?.unit_code })
          const needed = hasRejection({ rejected_quantity: r.rejected }) ? acceptedSerials(l, r.rejected) : null
          const chosen = (r.serials ?? l.serials ?? []).length
          if (needed !== null && chosen !== needed) found.serials = t('purchasing.inspect.serials', { count: needed, chosen })
          return [l.id, found] as const
        })
        .filter(([, e]) => Object.keys(e).length > 0),
    )
    setErrors(found)
    if (Object.keys(found).length > 0) return
    // Lines left out are accepted in full.
    const payload = lines
      .filter((l) => hasRejection({ rejected_quantity: row(l.id).rejected }))
      .map((l) => {
        const r = row(l.id)
        return {
          line_id: l.id,
          rejected_quantity: r.rejected.trim(),
          rejection_reason: r.reason,
          rejection_note: r.note.trim() || null,
          ...(l.serials?.length ? { serials: r.serials ?? l.serials } : {}),
        }
      })
    inspect.mutate({ lines: payload, idempotencyKey: key.keyFor(payload) }, {
      onSuccess: (posted) => {
        key.settle()
        toast.success(t('purchasing.inspect.posted', { number: posted?.number ?? receipt.number }))
        onOpenChange(false)
      },
      onError: (err) => {
        key.settle(err)
        setFormError(errorMessage(err))
      },
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t('purchasing.inspect.title', { number: receipt.number })}</DialogTitle>
          <DialogDescription>{t('purchasing.inspect.description', { supplier: receipt.supplier?.name ?? t('purchasing.theSupplier') })}</DialogDescription>
        </DialogHeader>
        <form id="inspect-form" onSubmit={submit} noValidate className="flex max-h-[60vh] flex-col gap-3 overflow-y-auto">
          {lines.map((l, i) => {
            const r = row(l.id)
            const err = errors[l.id] ?? {}
            const name = variantLabel(l.variant)
            const accepted = acceptedQuantity(trimDecimal(l.quantity), r.rejected)
            return (
              <div key={l.id} className="flex flex-col gap-2 rounded-md border p-2" aria-label={t('purchasing.inspect.group', { name })} role="group">
                <div className="flex flex-wrap justify-between gap-2 text-sm">
                  <span className="font-medium">{name}</span>
                  <span className="text-muted-foreground">
                    {t('purchasing.inspect.delivered', { quantity: trimDecimal(l.quantity), unit: l.variant?.unit_code ?? '' })}
                    {l.bonus_quantity && !/^0*(\.0*)?$/.test(l.bonus_quantity) && t('purchasing.inspect.free', { quantity: trimDecimal(l.bonus_quantity) })}
                  </span>
                </div>
                <div className="flex flex-wrap items-start gap-2">
                  <div className="w-24">
                    <Input aria-label={t('purchasing.inspect.rejectedOf', { n: i + 1 })} className="h-8" inputMode="decimal" placeholder={t('purchasing.inspect.rejected')} value={r.rejected} onChange={(e) => set(l.id, { rejected: e.target.value })} aria-invalid={!!err.rejected_quantity || undefined} />
                    {err.rejected_quantity && <p className="mt-1 text-xs text-destructive">{err.rejected_quantity}</p>}
                  </div>
                  <div className="w-40">
                    <Select value={r.reason || undefined} onValueChange={(v) => set(l.id, { reason: v })}>
                      <SelectTrigger size="sm" className="w-full" aria-label={t('purchasing.inspect.reasonOf', { n: i + 1 })} aria-invalid={!!err.rejection_reason || undefined}><SelectValue placeholder={t('purchasing.inspect.reason')} /></SelectTrigger>
                      <SelectContent>{Object.entries(rejectionReasons()).map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}</SelectContent>
                    </Select>
                    {err.rejection_reason && <p className="mt-1 text-xs text-destructive">{err.rejection_reason}</p>}
                  </div>
                  <div className="min-w-40 flex-1">
                    <Input aria-label={t('purchasing.inspect.noteOf', { n: i + 1 })} className="h-8" placeholder={t('purchasing.inspect.note')} value={r.note} onChange={(e) => set(l.id, { note: e.target.value })} />
                    {err.rejection_note && <p className="mt-1 text-xs text-destructive">{err.rejection_note}</p>}
                  </div>
                  <output className="py-1.5 text-xs" aria-label={t('purchasing.inspect.acceptedOf', { n: i + 1 })}>
                    {t('purchasing.inspect.accepted')} <span className="font-mono">{accepted ?? '—'}</span> {l.variant?.unit_code}
                  </output>
                </div>
                {(l.serials?.length ?? 0) > 0 && hasRejection({ rejected_quantity: r.rejected }) && (
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="text-muted-foreground">{t('purchasing.inspect.acceptedSerials')}</span>
                    <SerialsDialog
                      label={name}
                      buttonLabel={t('purchasing.inspect.acceptedSerialsOf', { n: i + 1 })}
                      quantity={String(acceptedSerials(l, r.rejected) ?? '')}
                      serials={r.serials ?? l.serials ?? []}
                      onChange={(list) => set(l.id, { serials: list })}
                      available={l.serials}
                    />
                    {err.serials && <p className="text-destructive">{err.serials}</p>}
                  </div>
                )}
              </div>
            )
          })}
          {formError && <p role="alert" className="text-sm text-destructive">{formError}</p>}
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
          <Button type="submit" form="inspect-form" disabled={inspect.isPending}>
            {inspect.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            {t('purchasing.inspect.submit')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
