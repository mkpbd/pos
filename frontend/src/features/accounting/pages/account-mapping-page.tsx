import { useMemo, useRef, useState } from 'react'
import { Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { CardHead } from '@/components/common/card-head'
import { InDesignOrder, PageItem, PageItems, PageLayout, PagePart } from '@/components/common/page-part'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { UnsavedGuard } from '@/components/common/unsaved-guard'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  useAccountMappingsQuery,
  useAccountsQuery,
  useSaveAccountMappingsMutation,
  type AccountMapping,
  type AccountMappings,
  type AccountRow,
  type MappingPurpose,
} from '@/features/accounting/api'
import { accountName } from '@/features/accounting/labels'
import { AccountingHeader } from '@/features/accounting/pages/accounts-page'
import { useAuth, useCan } from '@/features/auth/use-auth'
import type { AdminMessageKey } from '@/i18n/types'
import { useI18n, useT } from '@/i18n/use-i18n'
import { fieldErrorMap } from '@/lib/forms'

/** The select value for "no mapping": the purpose's default account (or, per branch, the organization's choice). */
const DEFAULT = '__default__'
const EXPENSE_CATEGORY = 'expense_category:'

/** The page's sections; expense categories join the last one. */
const GROUPS = {
  money: ['cash', 'card', 'mobile', 'mobile_bkash', 'mobile_nagad', 'mobile_rocket', 'mobile_upay', 'bank', 'cash_transfers'],
  sales: ['sales', 'sales_returns', 'delivery_income', 'other_income', 'promotional_vouchers', 'cash_over_short'],
  stock: ['inventory', 'cogs', 'inventory_adjustments', 'payables', 'vat_input'],
  customers: ['receivables', 'courier_receivables', 'courier_charges', 'vat_output', 'store_credit', 'gift_cards'],
  staff: ['salaries', 'salaries_payable', 'tds_payable', 'pf_payable', 'employee_advances'],
  expenses: ['expenses'],
}

const slot = (purpose: string, branchId: string | null) => `${purpose}|${branchId ?? ''}`

function initialChoices(mappings: AccountMapping[]): Record<string, string> {
  return Object.fromEntries(mappings.map((m) => [slot(m.purpose, m.branch_id), m.account_id]))
}

function MappingForm({ data, accounts, canEdit }: { data: AccountMappings; accounts: AccountRow[]; canEdit: boolean }) {
  const i18n = useI18n()
  const { t } = i18n
  const me = useAuth()
  const save = useSaveAccountMappingsMutation()
  const [choices, setChoices] = useState(() => initialChoices(data.mappings))
  const [perBranch, setPerBranch] = useState(() => new Set(data.mappings.filter((m) => m.branch_id).map((m) => m.purpose)))
  const [errors, setErrors] = useState<Record<string, string>>({})

  const byId = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts])
  const label = (a: AccountRow | undefined) => (a ? `${a.code} ${accountName(i18n, a)}` : '')
  const purposeLabel = (p: MappingPurpose) =>
    p.name ?? t(`accounting.system.${p.purpose}` as AdminMessageKey)
  // Active accounts of the purpose's type; money purposes take money accounts only. A mapped
  // account stays listed so the current choice always shows.
  const options = (p: MappingPurpose, current: string | undefined) =>
    accounts.filter((a) => a.id === current || (a.is_active && a.type === p.type && (!p.money || a.is_money)))

  const saved = initialChoices(data.mappings)
  const leavingRef = useRef(false)
  // UX-AC-01: leaving unsaved mapping changes asks first (Save or Undo changes turns it off).
  const dirty = Object.keys(choices).length !== Object.keys(saved).length || Object.entries(choices).some(([k, v]) => saved[k] !== v)
  const set = (key: string, value: string) =>
    setChoices((c) => {
      const next = { ...c }
      if (value === DEFAULT) delete next[key]
      else next[key] = value
      return next
    })

  const submit = () => {
    const mappings: AccountMapping[] = Object.entries(choices).map(([key, accountId]) => {
      const [purpose = '', branch = ''] = key.split('|')
      return { purpose, branch_id: branch || null, account_id: accountId }
    })
    setErrors({})
    save.mutate(mappings, {
      onSuccess: () => toast.success(t('accounting.mapping.saved')),
      onError: (error) => {
        // "mappings.3.account_id" → the row it belongs to.
        const fields = fieldErrorMap(error)
        const rows: Record<string, string> = {}
        for (const [field, message] of Object.entries(fields)) {
          const index = /^mappings\.(\d+)\./.exec(field)?.[1]
          const m = index !== undefined ? mappings[Number(index)] : undefined
          rows[m ? slot(m.purpose, m.branch_id) : 'form'] = message
        }
        setErrors(rows)
        toast.error(rows.form ?? t('accounting.mapping.fixErrors'))
      },
    })
  }

  /** `called`: what the page calls the purpose (a page design can give it other words). */
  const row = (p: MappingPurpose, called: string, branch: { id: string; name: string } | null) => {
    const key = slot(p.purpose, branch?.id ?? null)
    const current = choices[key]
    // WAL1: an unmapped wallet posts where Mobile banking does (for this branch, then the shop).
    const viaParent = p.fallback ? choices[slot(p.fallback, branch?.id ?? null)] ?? choices[slot(p.fallback, null)] ?? p.default_account_id : null
    const fallback = branch && (!p.fallback || choices[slot(p.purpose, null)])
      ? t('accounting.mapping.sameAsShop', { account: label(byId.get(choices[slot(p.purpose, null)] ?? p.default_account_id ?? '')) || t('accounting.mapping.defaultAccount') })
      : p.fallback
        ? t('accounting.mapping.sameAsMobile', { account: label(byId.get(viaParent ?? '')) || t('accounting.mapping.defaultAccount') })
      : p.default_account_id
        ? t('accounting.mapping.default', { account: label(byId.get(p.default_account_id)) })
        : t('accounting.mapping.categoryDefault')
    const name = branch ? branch.name : called
    const id = `mapping-${key.replace(/[^a-z0-9]/gi, '-')}`
    return (
      <div key={key} className={branch ? 'grid gap-1 pl-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] sm:items-center' : 'grid gap-1 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] sm:items-center'}>
        <label htmlFor={id} className={branch ? 'text-sm text-muted-foreground' : 'text-sm font-medium'}>
          {name}
          {!p.is_active && <span className="ml-1 text-xs text-muted-foreground">({t('accounting.mapping.inactiveCategory')})</span>}
        </label>
        <div className="flex flex-col gap-1">
          <Select value={current ?? DEFAULT} onValueChange={(v) => set(key, v)} disabled={!canEdit || save.isPending}>
            <SelectTrigger id={id} className="w-full" aria-label={branch ? `${called} — ${branch.name}` : called} aria-invalid={!!errors[key]}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={DEFAULT}>{fallback}</SelectItem>
              {options(p, current).map((a) => <SelectItem key={a.id} value={a.id}>{label(a)}</SelectItem>)}
            </SelectContent>
          </Select>
          {errors[key] && <p role="alert" className="text-xs text-destructive">{errors[key]}</p>}
        </div>
      </div>
    )
  }

  const purposes = new Map(data.purposes.map((p) => [p.purpose, p]))
  const categories = data.purposes.filter((p) => p.purpose.startsWith(EXPENSE_CATEGORY))

  /** The row of a purpose, and those of the branches below it. */
  const block = (p: MappingPurpose, called: string) => (
    <div className="flex flex-col gap-2">
      {row(p, called, null)}
      {p.money && me.branches.length > 1 && (
        perBranch.has(p.purpose)
          ? me.branches.map((b) => row(p, called, b))
          : canEdit && (
            <Button type="button" variant="link" size="sm" className="self-start px-0" onClick={() => setPerBranch((s) => new Set(s).add(p.purpose))}>
              {t('accounting.mapping.perBranch', { purpose: called })}
            </Button>
          )
      )}
    </div>
  )

  const card = (group: keyof typeof GROUPS) => {
    const list = [...GROUPS[group].flatMap((k) => purposes.get(k) ?? []), ...(group === 'expenses' ? categories : [])]
    if (list.length === 0) return null
    return (
      <Card>
        <CardHead title={t(`accounting.mapping.group.${group}` as AdminMessageKey)} description={t(`accounting.mapping.groupHint.${group}` as AdminMessageKey)} />
        <CardContent className="flex flex-col gap-4">
          <InDesignOrder>
            {list.map((p) => (
              <PageItem key={p.purpose} id={p.purpose} stays={Object.keys(errors).some((key) => key.startsWith(slot(p.purpose, null)))}>
                {(words) => block(p, words(purposeLabel(p)))}
              </PageItem>
            ))}
          </InDesignOrder>
        </CardContent>
      </Card>
    )
  }

  return (
    <PageLayout className="flex max-w-4xl flex-col gap-6">
      <UnsavedGuard when={canEdit && dirty} leavingRef={leavingRef} />
      <PagePart id="money">{card('money')}</PagePart>
      <PagePart id="sales">{card('sales')}</PagePart>
      <PagePart id="stock">{card('stock')}</PagePart>
      <PagePart id="customers">{card('customers')}</PagePart>
      <PagePart id="staff">{card('staff')}</PagePart>
      <PagePart id="expenses">{card('expenses')}</PagePart>
      {canEdit && (
        <PagePart id="actions">
          <PageItems className="sticky bottom-0 flex flex-wrap items-center justify-end gap-3 border-t bg-background py-3">
            <PageItem id="note">{(words) => <p className="mr-auto text-sm text-muted-foreground">{words(t('accounting.mapping.fromNow'))}</p>}</PageItem>
            <PageItem id="undo">
              {(words) => (
                <Button type="button" variant="outline" disabled={!dirty || save.isPending} onClick={() => { setChoices(saved); setErrors({}) }}>
                  {words(t('accounting.mapping.undo'))}
                </Button>
              )}
            </PageItem>
            <PageItem id="save">
              {(words) => (
                <Button type="button" disabled={!dirty || save.isPending} onClick={submit}>
                  {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
                  {words(t('accounting.mapping.save'))}
                </Button>
              )}
            </PageItem>
          </PageItems>
        </PagePart>
      )}
    </PageLayout>
  )
}

/** /accounting/mapping — which account each automatic posting uses (ACC3a). Read-only without accounting.manage. */
export function AccountMappingPage() {
  const t = useT()
  const can = useCan()
  const mappings = useAccountMappingsQuery()
  const accounts = useAccountsQuery()
  const pending = mappings.isPending || accounts.isPending
  const error = mappings.error ?? accounts.error

  return (
    <div className="flex flex-col gap-6">
      <AccountingHeader description={t('accounting.mapping.description')} />
      {pending ? (
        <LoadingState rows={6} label={t('accounting.mapping.loading')} />
      ) : error || !mappings.data || !accounts.data ? (
        <ErrorState error={error} onRetry={() => { void mappings.refetch(); void accounts.refetch() }} />
      ) : (
        // Remount after a save so the form starts from what the server kept.
        <MappingForm key={JSON.stringify(mappings.data.mappings)} data={mappings.data} accounts={accounts.data} canEdit={can('accounting.manage')} />
      )}
    </div>
  )
}
