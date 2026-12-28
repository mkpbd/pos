import { useRef, useState } from 'react'
import { Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { FormField } from '@/components/common/form-field'
import { PageFields, PageItem, PagePart } from '@/components/common/page-part'
import { isOpenForDesign } from '@/components/common/page-window-designs'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { bookErrors, transferErrors, transferInput, useAccountsQuery, useTransferMutation, type AccountRow, type TransferDraft } from '@/features/accounting/api'
import { accountName } from '@/features/accounting/labels'
import { useAuth } from '@/features/auth/use-auth'
import { isRetryable } from '@/features/returns/api'
import { useI18n, type I18n } from '@/i18n/use-i18n'
import { useSessionStore } from '@/stores/session-store'

const NONE = 'none'

/** Active accounts as "code name" options. */
const options = (accounts: AccountRow[], lang: Pick<I18n, 't' | 'locale'>) => accounts.filter((a) => a.is_active).map((a) => <SelectItem key={a.id} value={a.id}>{a.code} {accountName(lang, a)}</SelectItem>)
const todayIso = () => new Date().toLocaleDateString('en-CA')

/** Mounted inside DialogContent, so each opening starts blank (from the given account, if any). */
function TransferForm({ fromId, onDone }: { fromId?: string; onDone: () => void }) {
  const me = useAuth()
  const i18n = useI18n()
  const { t } = i18n
  const activeBranch = useSessionStore((s) => s.activeBranchId)
  const accounts = useAccountsQuery()
  const transfer = useTransferMutation()
  const [draft, setDraft] = useState<TransferDraft>(() => ({ date: todayIso(), fromId: fromId ?? '', toId: '', amount: '', branchId: activeBranch, memo: '', feeAmount: '', feeAccountId: '' }))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const pending = useRef<{ fingerprint: string; key: string } | null>(null)
  const set = (patch: Partial<TransferDraft>) => setDraft((d) => ({ ...d, ...patch }))
  const money = (accounts.data ?? []).filter((a) => a.is_money)
  const expenses = (accounts.data ?? []).filter((a) => a.type === 'expense')

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const found = transferErrors(draft)
    setErrors(found)
    if (Object.keys(found).length > 0) return
    const input = transferInput(draft)
    const fingerprint = JSON.stringify(input)
    if (pending.current?.fingerprint !== fingerprint) pending.current = { fingerprint, key: crypto.randomUUID() }
    transfer.mutate({ input, idempotencyKey: pending.current.key }, {
      onSuccess: (j) => { pending.current = null; toast.success(t('accounting.transfer.posted', { number: j.number })); onDone() },
      onError: (err) => { if (!isRetryable(err)) pending.current = null; setErrors(bookErrors(err)) },
    })
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('accounting.transfer.title')}</DialogTitle>
        <DialogDescription>{t('accounting.transfer.description')}</DialogDescription>
      </DialogHeader>
      <PagePart id="form">
      <PageItem id="required_note">{(words) => <p className="-mb-2 text-sm text-muted-foreground">{words(t('common.requiredNote'))}</p>}</PageItem>
      <PageFields as="form" id="transfer-form" noValidate onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <FormField name="from_account_id" label={t('accounting.transfer.from')} error={errors.from_account_id} required>
          {(label) => <Select value={draft.fromId} onValueChange={(v) => set({ fromId: v })}>
            <SelectTrigger className="w-full" aria-label={label === t('accounting.transfer.from') ? t('accounting.transfer.fromAccount') : label} aria-required><SelectValue placeholder={accounts.isPending ? t('common.loadingEllipsis') : t('accounting.transfer.leaves')} /></SelectTrigger>
            <SelectContent>{options(money, i18n)}</SelectContent>
          </Select>}
        </FormField>
        <FormField name="to_account_id" label={t('accounting.transfer.to')} error={errors.to_account_id} required>
          {(label) => <Select value={draft.toId} onValueChange={(v) => set({ toId: v })}>
            <SelectTrigger className="w-full" aria-label={label === t('accounting.transfer.to') ? t('accounting.transfer.toAccount') : label} aria-required><SelectValue placeholder={accounts.isPending ? t('common.loadingEllipsis') : t('accounting.transfer.goesTo')} /></SelectTrigger>
            <SelectContent>{options(money, i18n)}</SelectContent>
          </Select>}
        </FormField>
        <FormField name="amount" label={t('accounting.transfer.amount')} error={errors.amount} required>
          <Input inputMode="decimal" className="text-right font-mono" value={draft.amount} onChange={(e) => set({ amount: e.target.value })} />
        </FormField>
        <FormField name="date" label={t('accounting.col.date')} error={errors.date} required>
          <Input type="date" value={draft.date} onChange={(e) => set({ date: e.target.value })} />
        </FormField>
        <FormField name="branch_id" label={t('accounting.branch')} error={errors.branch_id}>
          {(label) => <Select value={draft.branchId ?? NONE} onValueChange={(v) => set({ branchId: v === NONE ? null : v })}>
            <SelectTrigger className="w-full" aria-label={label}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>{t('accounting.noBranch')}</SelectItem>
              {me.branches.map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}
            </SelectContent>
          </Select>}
        </FormField>
        <FormField name="memo" label={t('accounting.memo')} error={errors.memo} required>
          <Input maxLength={255} value={draft.memo} onChange={(e) => set({ memo: e.target.value })} placeholder={t('accounting.transfer.memoPlaceholder')} />
        </FormField>
        <FormField name="fee_amount" label={t('accounting.transfer.fee')} error={errors.fee_amount}>
          <Input inputMode="decimal" className="text-right font-mono" value={draft.feeAmount} onChange={(e) => set({ feeAmount: e.target.value })} />
        </FormField>
        <FormField name="fee_account_id" label={t('accounting.transfer.feeAccount')} error={errors.fee_account_id}>
          {(label) => <Select value={draft.feeAccountId} disabled={!draft.feeAmount.trim()} onValueChange={(v) => set({ feeAccountId: v })}>
            <SelectTrigger className="w-full" aria-label={label}><SelectValue placeholder={t('accounting.transfer.feePlaceholder')} /></SelectTrigger>
            <SelectContent>{options(expenses, i18n)}</SelectContent>
          </Select>}
        </FormField>
        {errors.form && <p role="alert" className="text-sm text-destructive sm:col-span-2">{errors.form}</p>}
      </PageFields>
      </PagePart>
      <DialogFooter>
        <PageItem id="cancel">{(words) => <Button variant="outline" onClick={onDone} disabled={transfer.isPending}>{words(t('common.cancel'))}</Button>}</PageItem>
        <PageItem id="submit">
          {(words) => (
            <Button type="submit" form="transfer-form" disabled={transfer.isPending}>
              {transfer.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
              {words(t('accounting.transfer.submit'))}
            </Button>
          )}
        </PageItem>
      </DialogFooter>
    </>
  )
}

/** The Transfer money dialog (accounting.manage), from the accounts page or a money account's ledger. */
export function TransferDialog({ open, onOpenChange, fromId }: { open: boolean; onOpenChange: (open: boolean) => void; fromId?: string }) {
  return (
    <Dialog window="window.accounting.transfer" open={open} onOpenChange={onOpenChange}>
      {/* UX-AC-05: a stray click outside keeps the typed transfer; Cancel, × and Esc still close. */}
      <DialogContent className="sm:max-w-xl" onInteractOutside={(e) => e.preventDefault()}>{(open || isOpenForDesign('window.accounting.transfer')) && <TransferForm fromId={fromId} onDone={() => onOpenChange(false)} />}</DialogContent>
    </Dialog>
  )
}
