import { useRef, useState } from 'react'
import { Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { FormField } from '@/components/common/form-field'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { bookErrors, transferErrors, transferInput, useAccountsQuery, useTransferMutation, type AccountRow, type TransferDraft } from '@/features/accounting/api'
import { useAuth } from '@/features/auth/use-auth'
import { isRetryable } from '@/features/returns/api'
import { useSessionStore } from '@/stores/session-store'

const NONE = 'none'

/** Active accounts as "code name" options. */
const options = (accounts: AccountRow[]) => accounts.filter((a) => a.is_active).map((a) => <SelectItem key={a.id} value={a.id}>{a.code} {a.name}</SelectItem>)
const todayIso = () => new Date().toLocaleDateString('en-CA')

/** Mounted inside DialogContent, so each opening starts blank (from the given account, if any). */
function TransferForm({ fromId, onDone }: { fromId?: string; onDone: () => void }) {
  const me = useAuth()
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
      onSuccess: (j) => { pending.current = null; toast.success(`Transfer posted as ${j.number}.`); onDone() },
      onError: (err) => { if (!isRetryable(err)) pending.current = null; setErrors(bookErrors(err)) },
    })
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Transfer money</DialogTitle>
        <DialogDescription>Moves money between two money accounts — a deposit, a card settlement, cash drawn from the bank — as one journal. A bank fee goes to an expense account.</DialogDescription>
      </DialogHeader>
      <form id="transfer-form" noValidate onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <FormField label="From" error={errors.from_account_id}>
          <Select value={draft.fromId} onValueChange={(v) => set({ fromId: v })}>
            <SelectTrigger className="w-full" aria-label="From account"><SelectValue placeholder={accounts.isPending ? 'Loading…' : 'Money leaves'} /></SelectTrigger>
            <SelectContent>{options(money)}</SelectContent>
          </Select>
        </FormField>
        <FormField label="To" error={errors.to_account_id}>
          <Select value={draft.toId} onValueChange={(v) => set({ toId: v })}>
            <SelectTrigger className="w-full" aria-label="To account"><SelectValue placeholder={accounts.isPending ? 'Loading…' : 'Money goes to'} /></SelectTrigger>
            <SelectContent>{options(money)}</SelectContent>
          </Select>
        </FormField>
        <FormField label="Amount" error={errors.amount}>
          <Input inputMode="decimal" className="text-right font-mono" value={draft.amount} onChange={(e) => set({ amount: e.target.value })} />
        </FormField>
        <FormField label="Date" error={errors.date}>
          <Input type="date" value={draft.date} onChange={(e) => set({ date: e.target.value })} />
        </FormField>
        <FormField label="Branch" error={errors.branch_id}>
          <Select value={draft.branchId ?? NONE} onValueChange={(v) => set({ branchId: v === NONE ? null : v })}>
            <SelectTrigger className="w-full" aria-label="Branch"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>No branch (organization)</SelectItem>
              {me.branches.map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </FormField>
        <FormField label="Memo" error={errors.memo}>
          <Input maxLength={255} value={draft.memo} onChange={(e) => set({ memo: e.target.value })} placeholder="e.g. Cash deposited at City Bank" />
        </FormField>
        <FormField label="Fee (optional)" error={errors.fee_amount}>
          <Input inputMode="decimal" className="text-right font-mono" value={draft.feeAmount} onChange={(e) => set({ feeAmount: e.target.value })} />
        </FormField>
        <FormField label="Fee account" error={errors.fee_account_id}>
          <Select value={draft.feeAccountId} disabled={!draft.feeAmount.trim()} onValueChange={(v) => set({ feeAccountId: v })}>
            <SelectTrigger className="w-full" aria-label="Fee account"><SelectValue placeholder="Bank charges…" /></SelectTrigger>
            <SelectContent>{options(expenses)}</SelectContent>
          </Select>
        </FormField>
        {errors.form && <p role="alert" className="text-sm text-destructive sm:col-span-2">{errors.form}</p>}
      </form>
      <DialogFooter>
        <Button variant="outline" onClick={onDone} disabled={transfer.isPending}>Cancel</Button>
        <Button type="submit" form="transfer-form" disabled={transfer.isPending}>
          {transfer.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
          Transfer
        </Button>
      </DialogFooter>
    </>
  )
}

/** The Transfer money dialog (accounting.manage), from the accounts page or a money account's ledger. */
export function TransferDialog({ open, onOpenChange, fromId }: { open: boolean; onOpenChange: (open: boolean) => void; fromId?: string }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">{open && <TransferForm fromId={fromId} onDone={() => onOpenChange(false)} />}</DialogContent>
    </Dialog>
  )
}
