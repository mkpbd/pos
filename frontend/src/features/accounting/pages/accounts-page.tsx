import { useState } from 'react'
import { Link } from 'react-router'
import { ArrowLeftRightIcon, PencilIcon, PlusIcon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { FormField } from '@/components/common/form-field'
import { PageHeader } from '@/components/common/page-header'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ACCOUNT_TYPES, useAccountsQuery, useDeleteAccountMutation, useSaveAccountMutation, type AccountInput, type AccountRow, type AccountType } from '@/features/accounting/api'
import { TransferDialog } from '@/features/accounting/pages/transfer-dialog'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { SectionTabs } from '@/features/inventory/components/inventory-tabs'
import { ACCOUNTING_TABS } from '@/features/inventory/sections'
import { fieldErrorMap } from '@/lib/forms'
import { formatMoney } from '@/lib/money'

const ALL = 'all'
const NONE = 'none'
const todayIso = () => new Date().toLocaleDateString('en-CA')

/** The registry reports that read the journals (ACC1). */
const BOOK_REPORTS = [
  { key: 'trial_balance', label: 'Trial balance' },
  { key: 'balance_sheet', label: 'Balance sheet' },
  { key: 'ledger_pnl', label: 'Profit & loss (ledger)' },
]

/** Accounting header + section tabs, shared by every accounting page. */
export function AccountingHeader({ description, actions }: { description: string; actions?: React.ReactNode }) {
  return (
    <>
      <PageHeader title="Accounting" description={description} actions={actions} />
      <SectionTabs tabs={ACCOUNTING_TABS} label="Accounting sections" />
    </>
  )
}

/** Mounted inside DialogContent, so each opening starts from the account (or a blank one). */
function AccountForm({ account, accounts, onDone }: { account: AccountRow | null; accounts: AccountRow[]; onDone: () => void }) {
  const save = useSaveAccountMutation()
  const [code, setCode] = useState(account?.code ?? '')
  const [name, setName] = useState(account?.name ?? '')
  const [type, setType] = useState<AccountType>(account?.type ?? 'expense')
  const [parentId, setParentId] = useState(account?.parent_id ?? NONE)
  const [active, setActive] = useState(account?.is_active ?? true)
  const [isMoney, setIsMoney] = useState(account?.is_money ?? false)
  const [bankName, setBankName] = useState(account?.bank_name ?? '')
  const [bankBranch, setBankBranch] = useState(account?.bank_branch ?? '')
  // The server only returns the number masked: blank keeps it.
  const [accountNumber, setAccountNumber] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const system = account?.is_system === true
  // A parent of the same type, never the account itself.
  const parents = accounts.filter((a) => a.type === type && a.id !== account?.id)
  // Only asset accounts hold money; the system money accounts stay so, and only the bank one has bank details.
  const showBank = type === 'asset' && isMoney && (!system || account?.system_key === 'bank')

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const bank: AccountInput = showBank ? { bank_name: bankName.trim() || null, bank_branch: bankBranch.trim() || null, ...(accountNumber.trim() ? { account_number: accountNumber.trim() } : {}) } : {}
    // A system account sends is_money only when it was switched on here.
    const money: AccountInput = type !== 'asset' ? {} : { ...(!system || isMoney !== (account?.is_money ?? false) ? { is_money: isMoney } : {}), ...bank }
    // System accounts keep their type and stay active.
    const input: AccountInput = { code: code.trim(), name: name.trim(), parent_id: parentId === NONE ? null : parentId, ...(system ? {} : { type, is_active: active }), ...money }
    save.mutate({ id: account?.id, input }, {
      onSuccess: (a) => { toast.success(`${a.code} ${a.name} saved.`); onDone() },
      onError: (err) => setErrors(fieldErrorMap(err)),
    })
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{account ? `Edit ${account.code} ${account.name}` : 'New account'}</DialogTitle>
        {system && <DialogDescription>A system account: the automatic postings use it, so it can be renamed but not retyped or removed.</DialogDescription>}
      </DialogHeader>
      <form id="account-form" noValidate onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <FormField label="Code" error={errors.code}>
          <Input maxLength={20} className="font-mono" value={code} onChange={(e) => setCode(e.target.value)} />
        </FormField>
        <FormField label="Type" error={errors.type}>
          <Select value={type} disabled={system} onValueChange={(v) => { setType(v as AccountType); setParentId(NONE) }}>
            <SelectTrigger className="w-full" aria-label="Account type"><SelectValue /></SelectTrigger>
            <SelectContent>{(Object.keys(ACCOUNT_TYPES) as AccountType[]).map((t) => <SelectItem key={t} value={t}>{ACCOUNT_TYPES[t]}</SelectItem>)}</SelectContent>
          </Select>
        </FormField>
        <FormField label="Name" error={errors.name} className="sm:col-span-2">
          <Input maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
        </FormField>
        <FormField label="Parent account" error={errors.parent_id} className="sm:col-span-2">
          <Select value={parentId} onValueChange={setParentId}>
            <SelectTrigger className="w-full" aria-label="Parent account"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>None (top level)</SelectItem>
              {parents.map((a) => <SelectItem key={a.id} value={a.id}>{a.code} {a.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </FormField>
        {!system && (
          <div className="flex items-center gap-2">
            <Switch id="account-active" checked={active} onCheckedChange={setActive} />
            <Label htmlFor="account-active" className="font-normal">Active</Label>
          </div>
        )}
        {type === 'asset' && (
          <div className="flex items-center gap-2 sm:col-span-2">
            {/* The default chart's money accounts (cash, card, mobile, bank…) stay money accounts. */}
            <Switch id="account-money" checked={isMoney} disabled={system && account?.is_money === true} onCheckedChange={setIsMoney} />
            <Label htmlFor="account-money" className="font-normal">Money account (cash or bank: transfers and reconciliation)</Label>
          </div>
        )}
        {errors.is_money && <p className="text-sm text-destructive sm:col-span-2">{errors.is_money}</p>}
        {showBank && (
          <>
            <FormField label="Bank" error={errors.bank_name}>
              <Input maxLength={120} value={bankName} onChange={(e) => setBankName(e.target.value)} />
            </FormField>
            <FormField label="Bank branch" error={errors.bank_branch}>
              <Input maxLength={120} value={bankBranch} onChange={(e) => setBankBranch(e.target.value)} />
            </FormField>
            <FormField label="Account number" error={errors.account_number} className="sm:col-span-2" hint={account?.account_number ? `Now ${account.account_number}; leave blank to keep it.` : undefined}>
              <Input maxLength={40} className="font-mono" autoComplete="off" value={accountNumber} onChange={(e) => setAccountNumber(e.target.value)} />
            </FormField>
          </>
        )}
        {errors.form && <p role="alert" className="text-sm text-destructive sm:col-span-2">{errors.form}</p>}
      </form>
      <DialogFooter>
        <Button variant="outline" onClick={onDone} disabled={save.isPending}>Cancel</Button>
        <Button type="submit" form="account-form" disabled={save.isPending || !code.trim() || !name.trim()}>Save</Button>
      </DialogFooter>
    </>
  )
}

/** /accounting — the chart of accounts as a tree, with balances as of a day. */
export function ChartOfAccountsPage() {
  const me = useAuth()
  const can = useCan()
  const canManage = can('accounting.manage')
  const currency = me.organization?.base_currency
  const [asOf, setAsOf] = useState(todayIso)
  const [branchId, setBranchId] = useState(ALL)
  const [editing, setEditing] = useState<AccountRow | null | undefined>(undefined)
  const [deleting, setDeleting] = useState<AccountRow | null>(null)
  const [transferring, setTransferring] = useState(false)
  const remove = useDeleteAccountMutation()
  const accounts = useAccountsQuery({ as_of: asOf, branch_id: branchId === ALL ? undefined : branchId })

  return (
    <div className="flex flex-col gap-6">
      <AccountingHeader
        description="Accounts the books post to, with their balances. Trial balance, balance sheet and ledger P&L are under Reports."
        actions={canManage && (
          <>
            <Button variant="outline" onClick={() => setTransferring(true)}><ArrowLeftRightIcon data-icon="inline-start" /> Transfer money</Button>
            <Button onClick={() => setEditing(null)}><PlusIcon data-icon="inline-start" /> New account</Button>
          </>
        )}
      />
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="accounts-as-of">Balances as of</Label>
          <Input id="accounts-as-of" type="date" className="w-40" value={asOf} max={todayIso()} onChange={(e) => setAsOf(e.target.value || asOf)} />
        </div>
        <Select value={branchId} onValueChange={setBranchId}>
          <SelectTrigger className="w-48" aria-label="Balances for branch"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All branches</SelectItem>
            {me.branches.map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}
          </SelectContent>
        </Select>
        <div className="ml-auto flex flex-wrap gap-2 text-sm">
          {BOOK_REPORTS.map((r) => <Button key={r.key} asChild variant="outline" size="sm"><Link to={`/reports/${r.key}`}>{r.label}</Link></Button>)}
        </div>
      </div>

      {accounts.isPending ? (
        <LoadingState rows={8} label="Loading accounts" />
      ) : accounts.error ? (
        <ErrorState error={accounts.error} onRetry={() => accounts.refetch()} />
      ) : accounts.data.length === 0 ? (
        <EmptyState title="No accounts yet" />
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <Table aria-label="Chart of accounts">
            <TableHeader>
              <TableRow>
                <TableHead>Code</TableHead>
                <TableHead>Account</TableHead>
                <TableHead className="hidden sm:table-cell">Type</TableHead>
                <TableHead className="text-right">Balance</TableHead>
                {canManage && <TableHead><span className="sr-only">Actions</span></TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {accounts.data.map((a) => (
                <TableRow key={a.id} data-testid={`account-${a.code}`} className={a.is_active ? undefined : 'text-muted-foreground'}>
                  <TableCell className="font-mono text-sm">{a.code}</TableCell>
                  <TableCell style={{ paddingLeft: `${0.5 + a.depth * 1.5}rem` }}>
                    <Link to={`/accounting/ledger?account=${encodeURIComponent(a.id)}`} className="underline-offset-4 hover:underline">{a.name}</Link>
                    {a.is_system && <Badge variant="soft" className="ml-2">System</Badge>}
                    {a.is_money && <Badge variant="outline" className="ml-2">Money</Badge>}
                    {!a.is_active && <Badge variant="outline" className="ml-2">Inactive</Badge>}
                    {(a.bank_name || a.account_number) && <div className="text-xs text-muted-foreground">{a.bank_name}{a.bank_name && a.account_number && ' · '}{a.account_number && <span className="font-mono" data-testid={`account-number-${a.code}`}>{a.account_number}</span>}</div>}
                  </TableCell>
                  <TableCell className="hidden text-sm sm:table-cell">{ACCOUNT_TYPES[a.type] ?? a.type}</TableCell>
                  <TableCell className="text-right font-mono">{formatMoney(a.total_balance ?? a.balance ?? '0', currency)}</TableCell>
                  {canManage && (
                    <TableCell className="text-right">
                      <Button variant="ghost" size="icon-sm" aria-label={`Edit ${a.code} ${a.name}`} onClick={() => setEditing(a)}><PencilIcon /></Button>
                      {!a.is_system && <Button variant="ghost" size="icon-sm" aria-label={`Delete ${a.code} ${a.name}`} onClick={() => setDeleting(a)}><Trash2Icon /></Button>}
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={`Delete ${deleting?.code} ${deleting?.name}?`}
        description="Only accounts never posted to and without sub-accounts can be deleted; deactivate it otherwise."
        confirmLabel="Delete"
        destructive
        pending={remove.isPending}
        onConfirm={() => deleting && remove.mutate(deleting.id, { onSuccess: () => toast.success(`${deleting.code} deleted.`), onError: (e) => toast.error(e.message), onSettled: () => setDeleting(null) })}
      />
      {canManage && <TransferDialog open={transferring} onOpenChange={setTransferring} />}
      {canManage && (
        <Dialog open={editing !== undefined} onOpenChange={(o) => { if (!o) setEditing(undefined) }}>
          <DialogContent className="sm:max-w-lg">
            {editing !== undefined && <AccountForm account={editing} accounts={accounts.data ?? []} onDone={() => setEditing(undefined)} />}
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}
