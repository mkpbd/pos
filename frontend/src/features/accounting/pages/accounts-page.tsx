import { useState } from 'react'
import { Link } from 'react-router'
import { useUrlFilters } from '@/lib/use-url-filters'
import { ArrowLeftRightIcon, PencilIcon, PlusIcon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { FormField } from '@/components/common/form-field'
import { PageHeader } from '@/components/common/page-header'
import { PageFields, PageItem, PageItems, PagePart } from '@/components/common/page-part'
import { isOpenForDesign } from '@/components/common/page-window-designs'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ACCOUNT_TYPES, STATEMENT_GROUPS_BY_TYPE, useAccountsQuery, useDeleteAccountMutation, useSaveAccountMutation, type AccountInput, type AccountRow, type AccountType, type StatementGroup } from '@/features/accounting/api'
import { accountName } from '@/features/accounting/labels'
import { TransferDialog } from '@/features/accounting/pages/transfer-dialog'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { SectionTabs } from '@/features/inventory/components/inventory-tabs'
import { ACCOUNTING_TABS } from '@/features/inventory/sections'
import { errorMessage } from '@/i18n/api-errors'
import { useI18n, useT } from '@/i18n/use-i18n'
import { fieldErrorMap } from '@/lib/forms'
import type { AdminMessageKey } from '@/i18n/types'

const ALL = 'all'
const NONE = 'none'
const todayIso = () => new Date().toLocaleDateString('en-CA')

/** The registry reports that read the journals (ACC1). */
const BOOK_REPORTS = ['trial_balance', 'balance_sheet', 'ledger_pnl'] as const

/** Accounting header + section tabs, shared by every accounting page. */
export function AccountingHeader({ description, actions }: { description: string; actions?: React.ReactNode }) {
  const t = useT()
  return (
    <>
      <PageHeader title={t('accounting.title')} description={description} actions={actions} />
      <SectionTabs tabs={ACCOUNTING_TABS} label={t('accounting.sections')} />
    </>
  )
}

/** Mounted inside DialogContent, so each opening starts from the account (or a blank one). */
function AccountForm({ account, accounts, onDone }: { account: AccountRow | null; accounts: AccountRow[]; onDone: () => void }) {
  const save = useSaveAccountMutation()
  const i18n = useI18n()
  const { t } = i18n
  const [code, setCode] = useState(account?.code ?? '')
  const [name, setName] = useState(account?.name ?? '')
  const [type, setType] = useState<AccountType>(account?.type ?? 'expense')
  const [parentId, setParentId] = useState(account?.parent_id ?? NONE)
  const [active, setActive] = useState(account?.is_active ?? true)
  const [isMoney, setIsMoney] = useState(account?.is_money ?? false)
  const [group, setGroup] = useState<StatementGroup | typeof NONE>(account?.statement_group ?? NONE)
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
  // ACC3b: a top-level account picks its statement head; sub-accounts report under their top-level one.
  const groups = STATEMENT_GROUPS_BY_TYPE[type]
  const showGroup = parentId === NONE && groups.length > 1
  // System accounts such as cost of goods sold have their own default head.
  const defaultGroup: StatementGroup = (account && account.parent_id === null && account.type === type && !account.statement_group ? account.effective_statement_group : undefined) ?? groups[0]
  const groupLabel = (g: StatementGroup) => t(`accounting.statement.label.${g}` as AdminMessageKey)

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const bank: AccountInput = showBank ? { bank_name: bankName.trim() || null, bank_branch: bankBranch.trim() || null, ...(accountNumber.trim() ? { account_number: accountNumber.trim() } : {}) } : {}
    // A system account sends is_money only when it was switched on here.
    const money: AccountInput = type !== 'asset' ? {} : { ...(!system || isMoney !== (account?.is_money ?? false) ? { is_money: isMoney } : {}), ...bank }
    // System accounts keep their type and stay active.
    // Sent only when changed here.
    const statementGroup: AccountInput = showGroup && group !== (account?.statement_group ?? NONE) ? { statement_group: group === NONE ? null : group } : {}
    const input: AccountInput = { code: code.trim(), name: name.trim(), parent_id: parentId === NONE ? null : parentId, ...(system ? {} : { type, is_active: active }), ...money, ...statementGroup }
    save.mutate({ id: account?.id, input }, {
      onSuccess: (a) => { toast.success(t('accounting.account.saved', { account: `${a.code} ${accountName(i18n, a)}` })); onDone() },
      onError: (err) => setErrors(fieldErrorMap(err)),
    })
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{account ? t('accounting.account.edit', { account: `${account.code} ${accountName(i18n, account)}` }) : t('accounting.account.new')}</DialogTitle>
        {system && <DialogDescription>{t('accounting.account.systemHint')}</DialogDescription>}
      </DialogHeader>
      <PagePart id="form">
      <PageItem id="required_note">{(words) => <p className="-mb-2 text-sm text-muted-foreground">{words(t('common.requiredNote'))}</p>}</PageItem>
      <PageFields as="form" id="account-form" noValidate onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <FormField name="code" label={t('accounting.account.code')} error={errors.code} required>
          <Input maxLength={20} className="font-mono" value={code} onChange={(e) => setCode(e.target.value)} />
        </FormField>
        <FormField name="type" label={t('accounting.account.type')} error={errors.type}>
          {(label) => <Select value={type} disabled={system} onValueChange={(v) => { setType(v as AccountType); setParentId(NONE); setGroup(NONE) }}>
            <SelectTrigger className="w-full" aria-label={label === t('accounting.account.type') ? t('accounting.account.typeAria') : label}><SelectValue /></SelectTrigger>
            <SelectContent>{(Object.keys(ACCOUNT_TYPES) as AccountType[]).map((k) => <SelectItem key={k} value={k}>{ACCOUNT_TYPES[k]}</SelectItem>)}</SelectContent>
          </Select>}
        </FormField>
        <FormField name="name" label={t('accounting.account.name')} error={errors.name} className="sm:col-span-2" required>
          <Input maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
        </FormField>
        <FormField name="parent_id" label={t('accounting.account.parent')} error={errors.parent_id} className="sm:col-span-2">
          {(label) => <Select value={parentId} onValueChange={setParentId}>
            <SelectTrigger className="w-full" aria-label={label}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={NONE}>{t('accounting.account.noParent')}</SelectItem>
              {parents.map((a) => <SelectItem key={a.id} value={a.id}>{a.code} {accountName(i18n, a)}</SelectItem>)}
            </SelectContent>
          </Select>}
        </FormField>
        {showGroup && (
          <FormField name="statement_group" label={t('accounting.account.statementGroup')} error={errors.statement_group} className="sm:col-span-2" hint={t('accounting.account.statementGroupHint')}>
            {(label) => <Select value={group} onValueChange={(v) => setGroup(v as StatementGroup | typeof NONE)}>
              <SelectTrigger className="w-full" aria-label={label}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>{t('accounting.account.statementGroupDefault', { group: groupLabel(defaultGroup) })}</SelectItem>
                {groups.map((g) => <SelectItem key={g} value={g}>{groupLabel(g)}</SelectItem>)}
              </SelectContent>
            </Select>}
          </FormField>
        )}
        {!system && (
          <PageItem id="is_active">
            {(words) => (
              <div className="flex items-center gap-2">
                <Switch id="account-active" checked={active} onCheckedChange={setActive} />
                <Label htmlFor="account-active" className="font-normal">{words(t('accounting.account.active'))}</Label>
              </div>
            )}
          </PageItem>
        )}
        {type === 'asset' && (
          <PageItem id="is_money">
            {(words) => (
              <div className="flex items-center gap-2 sm:col-span-2">
                {/* The default chart's money accounts (cash, card, mobile, bank…) stay money accounts. */}
                <Switch id="account-money" checked={isMoney} disabled={system && account?.is_money === true} onCheckedChange={setIsMoney} />
                <Label htmlFor="account-money" className="font-normal">{words(t('accounting.account.money'))}</Label>
              </div>
            )}
          </PageItem>
        )}
        {errors.is_money && <p className="text-sm text-destructive sm:col-span-2">{errors.is_money}</p>}
        {showBank && (
          <>
            <FormField name="bank_name" label={t('accounting.account.bank')} error={errors.bank_name}>
              <Input maxLength={120} value={bankName} onChange={(e) => setBankName(e.target.value)} />
            </FormField>
            <FormField name="bank_branch" label={t('accounting.account.bankBranch')} error={errors.bank_branch}>
              <Input maxLength={120} value={bankBranch} onChange={(e) => setBankBranch(e.target.value)} />
            </FormField>
            <FormField name="account_number" label={t('accounting.account.number')} error={errors.account_number} className="sm:col-span-2" hint={account?.account_number ? t('accounting.account.numberHint', { number: account.account_number }) : undefined}>
              <Input maxLength={40} className="font-mono" autoComplete="off" value={accountNumber} onChange={(e) => setAccountNumber(e.target.value)} />
            </FormField>
          </>
        )}
        {errors.form && <p role="alert" className="text-sm text-destructive sm:col-span-2">{errors.form}</p>}
      </PageFields>
      </PagePart>
      <DialogFooter>
        <PageItem id="cancel">{(words) => <Button variant="outline" onClick={onDone} disabled={save.isPending}>{words(t('common.cancel'))}</Button>}</PageItem>
        <PageItem id="submit">{(words) => <Button type="submit" form="account-form" disabled={save.isPending || !code.trim() || !name.trim()}>{words(t('common.save'))}</Button>}</PageItem>
      </DialogFooter>
    </>
  )
}

/** /accounting — the chart of accounts as a tree, with balances as of a day. */
export function ChartOfAccountsPage() {
  const me = useAuth()
  const can = useCan()
  const canManage = can('accounting.manage')
  const i18n = useI18n()
  const { t, money } = i18n
  const currency = me.organization?.base_currency
  // AC-02: as-of date and branch in the URL, so Back from a ledger shows the same chart.
  const [filters, setFilters] = useUrlFilters({ as_of: todayIso(), branch: ALL })
  const { as_of: asOf, branch: branchId } = filters
  const [editing, setEditing] = useState<AccountRow | null | undefined>(undefined)
  const [deleting, setDeleting] = useState<AccountRow | null>(null)
  const [transferring, setTransferring] = useState(false)
  const remove = useDeleteAccountMutation()
  const accounts = useAccountsQuery({ as_of: asOf, branch_id: branchId === ALL ? undefined : branchId })

  return (
    <div className="flex flex-col gap-6">
      <AccountingHeader
        description={t('accounting.chart.description')}
        actions={canManage && (
          <>
            <PageItem id="transfer">
              {(words) => <Button variant="outline" onClick={() => setTransferring(true)}><ArrowLeftRightIcon data-icon="inline-start" /> {words(t('accounting.transfer.title'))}</Button>}
            </PageItem>
            <PageItem id="create">{(words) => <Button onClick={() => setEditing(null)}><PlusIcon data-icon="inline-start" /> {words(t('accounting.account.new'))}</Button>}</PageItem>
          </>
        )}
      />
      <PagePart id="filters">
        <PageItems className="flex flex-wrap items-end gap-3">
          <PageItem id="as_of">
            {(words) => (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="accounts-as-of">{words(t('accounting.chart.asOf'))}</Label>
                <Input id="accounts-as-of" type="date" className="w-40" value={asOf} max={todayIso()} onChange={(e) => setFilters({ as_of: e.target.value || asOf })} />
              </div>
            )}
          </PageItem>
          <PageItem id="branch">
            <Select value={branchId} onValueChange={(branch) => setFilters({ branch })}>
              <SelectTrigger className="w-48" aria-label={t('accounting.chart.branch')}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>{t('accounting.allBranches')}</SelectItem>
                {me.branches.map((b) => <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </PageItem>
          <PageItem id="reports">
            <div className="ml-auto flex flex-wrap gap-2 text-sm">
              <Button asChild variant="outline" size="sm"><Link to="/accounting/statements">{t('nav.tab.accounting.statements')}</Link></Button>
              {BOOK_REPORTS.map((r) => <Button key={r} asChild variant="outline" size="sm"><Link to={`/reports/${r}`}>{t(`accounting.report.${r}`)}</Link></Button>)}
            </div>
          </PageItem>
        </PageItems>
      </PagePart>

      <PagePart id="table">
        {accounts.isPending ? (
          <LoadingState rows={8} label={t('accounting.chart.loading')} />
        ) : accounts.error ? (
          <ErrorState error={accounts.error} onRetry={() => accounts.refetch()} />
        ) : accounts.data.length === 0 ? (
          <EmptyState title={t('accounting.chart.empty')} />
        ) : (
          <div className="overflow-x-auto rounded-md border">
            <Table aria-label={t('accounting.chart.table')}>
              <TableHeader>
                <TableRow>
                  <TableHead column="code">{t('accounting.account.code')}</TableHead>
                  <TableHead column="account">{t('accounting.col.account')}</TableHead>
                  <TableHead column="type" className="hidden sm:table-cell">{t('accounting.account.type')}</TableHead>
                  <TableHead column="balance" className="text-right">{t('accounting.col.balance')}</TableHead>
                  {canManage && <TableHead column="actions"><span className="sr-only">{t('accounting.col.actions')}</span></TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {accounts.data.map((a) => (
                  <TableRow key={a.id} data-testid={`account-${a.code}`} className={a.is_active ? undefined : 'text-muted-foreground'}>
                    <TableCell column="code" className="font-mono text-sm">{a.code}</TableCell>
                    <TableCell column="account" style={{ paddingLeft: `${0.5 + a.depth * 1.5}rem` }}>
                      <Link to={`/accounting/ledger?account=${encodeURIComponent(a.id)}`} className="underline-offset-4 hover:underline">{accountName(i18n, a)}</Link>
                      {a.is_system && <Badge variant="soft" className="ml-2">{t('accounting.badge.system')}</Badge>}
                      {a.is_money && <Badge variant="outline" className="ml-2">{t('accounting.badge.money')}</Badge>}
                      {!a.is_active && <Badge variant="outline" className="ml-2">{t('accounting.badge.inactive')}</Badge>}
                      {(a.bank_name || a.account_number) && <div className="text-xs text-muted-foreground">{a.bank_name}{a.bank_name && a.account_number && ' · '}{a.account_number && <span className="font-mono" data-testid={`account-number-${a.code}`}>{a.account_number}</span>}</div>}
                    </TableCell>
                    <TableCell column="type" className="hidden text-sm sm:table-cell">{ACCOUNT_TYPES[a.type] ?? a.type}</TableCell>
                    <TableCell column="balance" className="text-right font-mono">{money(a.total_balance ?? a.balance ?? '0', currency)}</TableCell>
                    {canManage && (
                      <TableCell column="actions" className="text-right">
                        <Button variant="ghost" size="icon-sm" aria-label={t('accounting.account.edit', { account: `${a.code} ${accountName(i18n, a)}` })} onClick={() => setEditing(a)}><PencilIcon /></Button>
                        {!a.is_system && <Button variant="ghost" size="icon-sm" aria-label={t('accounting.account.delete', { account: `${a.code} ${accountName(i18n, a)}` })} onClick={() => setDeleting(a)}><Trash2Icon /></Button>}
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </PagePart>

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={t('accounting.account.deleteTitle', { account: deleting ? `${deleting.code} ${accountName(i18n, deleting)}` : '' })}
        description={t('accounting.account.deleteHint')}
        confirmLabel={t('accounting.account.deleteConfirm')}
        destructive
        pending={remove.isPending}
        onConfirm={() => deleting && remove.mutate(deleting.id, { onSuccess: () => toast.success(t('accounting.account.deleted', { code: deleting.code })), onError: (e) => toast.error(errorMessage(e)), onSettled: () => setDeleting(null) })}
      />
      {canManage && <TransferDialog open={transferring} onOpenChange={setTransferring} />}
      {canManage && (
        <Dialog window="window.accounting.account" open={editing !== undefined} onOpenChange={(o) => { if (!o) setEditing(undefined) }}>
          {/* UX-AC-05: a stray click outside does not throw the account away; Cancel, × and Esc still close. */}
          <DialogContent className="sm:max-w-lg" onInteractOutside={(e) => e.preventDefault()}>
            {(editing !== undefined || isOpenForDesign('window.accounting.account')) && <AccountForm account={editing ?? null} accounts={accounts.data ?? []} onDone={() => setEditing(undefined)} />}
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}
