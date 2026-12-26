import { useState } from 'react'
import { Loader2Icon, PencilIcon, RotateCcwIcon } from 'lucide-react'
import { toast } from 'sonner'
import { CardHead } from '@/components/common/card-head'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useBranchesQuery } from '@/features/branches/api'
import { useApprovalSettingsQuery, useSaveBranchLimitsMutation, type BranchApprovalLimit } from '@/features/procurement/api'
import { errorMessage } from '@/i18n/api-errors'
import { useI18n, useT } from '@/i18n/use-i18n'
import { ApiError } from '@/lib/api/client'
import { compareDecimal, MONEY_PATTERN, trimDecimal } from '@/lib/money'

type Draft = { auto: string; manager: string }
type DraftErrors = { auto?: string; manager?: string }

/** Client-side checks mirroring the API (amounts with up to 2 decimals; auto ≤ manager); messages are dictionary keys. */
function branchLimitErrors(d: Draft): DraftErrors {
  const errors: DraftErrors = {}
  if (!MONEY_PATTERN.test(d.auto.trim())) errors.auto = 'procurement.settings.amountInvalid'
  if (!MONEY_PATTERN.test(d.manager.trim())) errors.manager = 'procurement.settings.amountInvalid'
  else if (!errors.auto && compareDecimal(d.auto.trim(), d.manager.trim()) > 0) errors.manager = 'procurement.settings.managerBelowAuto'
  return errors
}

function BranchRow({ branchId, name, limit, fallback, currency }: { branchId: string; name: string; limit: BranchApprovalLimit | undefined; fallback: { auto: string; manager: string }; currency?: string }) {
  const { t, money, message } = useI18n()
  const save = useSaveBranchLimitsMutation()
  const [draft, setDraft] = useState<Draft | null>(null)
  const [errors, setErrors] = useState<DraftErrors>({})

  const onSave = () => {
    if (!draft) return
    const local = branchLimitErrors(draft)
    setErrors(local)
    if (local.auto || local.manager) return
    save.mutate(
      { branchId, limits: { auto_approve_limit: draft.auto.trim(), manager_limit: draft.manager.trim() } },
      {
        onSuccess: () => {
          setDraft(null)
          toast.success(t('procurement.branchLimits.saved', { name }))
        },
        onError: (e) => {
          const details = e instanceof ApiError ? e.fieldErrors : {}
          const server = { auto: details.auto_approve_limit?.[0], manager: details.manager_limit?.[0] }
          if (server.auto || server.manager) setErrors(server)
          else toast.error(errorMessage(e))
        },
      },
    )
  }
  const onReset = () =>
    save.mutate({ branchId, limits: null }, { onSuccess: () => toast.success(t('procurement.branchLimits.resetDone', { name })), onError: (e) => toast.error(errorMessage(e)) })

  if (draft) {
    return (
      <TableRow>
        <TableCell column="branch" className="font-medium">{name}</TableCell>
        <TableCell column="auto_approve_limit" className="align-top">
          <Input aria-label={t('procurement.branchLimits.autoAria', { name })} inputMode="decimal" className="h-8 w-32 font-mono" value={draft.auto} aria-invalid={!!errors.auto || undefined} onChange={(e) => setDraft({ ...draft, auto: e.target.value })} />
          {errors.auto && <p className="mt-1 text-xs text-destructive">{message(errors.auto)}</p>}
        </TableCell>
        <TableCell column="manager_limit" className="align-top">
          <Input aria-label={t('procurement.branchLimits.managerAria', { name })} inputMode="decimal" className="h-8 w-32 font-mono" value={draft.manager} aria-invalid={!!errors.manager || undefined} onChange={(e) => setDraft({ ...draft, manager: e.target.value })} />
          {errors.manager && <p className="mt-1 text-xs text-destructive">{message(errors.manager)}</p>}
        </TableCell>
        <TableCell column="actions" className="text-right align-top whitespace-nowrap">
          <Button type="button" size="sm" disabled={save.isPending} onClick={onSave} aria-label={t('procurement.branchLimits.saveAria', { name })}>
            {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            {t('common.save')}
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => { setDraft(null); setErrors({}) }}>{t('common.cancel')}</Button>
        </TableCell>
      </TableRow>
    )
  }

  return (
    <TableRow>
      <TableCell column="branch">
        <div className="font-medium">{name}</div>
        {!limit && <Badge variant="outline">{t('procurement.branchLimits.orgDefault')}</Badge>}
      </TableCell>
      <TableCell column="auto_approve_limit" className={limit ? 'font-mono' : 'font-mono text-muted-foreground'}>{money(limit?.auto_approve_limit ?? fallback.auto, currency)}</TableCell>
      <TableCell column="manager_limit" className={limit ? 'font-mono' : 'font-mono text-muted-foreground'}>{money(limit?.manager_limit ?? fallback.manager, currency)}</TableCell>
      <TableCell column="actions" className="text-right whitespace-nowrap">
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={t('procurement.branchLimits.editAria', { name })}
          onClick={() => setDraft({ auto: trimDecimal(limit?.auto_approve_limit ?? fallback.auto), manager: trimDecimal(limit?.manager_limit ?? fallback.manager) })}
        >
          <PencilIcon />
        </Button>
        {limit && (
          <Button type="button" variant="ghost" size="icon-sm" aria-label={t('procurement.branchLimits.resetAria', { name })} disabled={save.isPending} onClick={onReset}>
            <RotateCcwIcon />
          </Button>
        )}
      </TableCell>
    </TableRow>
  )
}

/** SC8 Purchasing → Settings: approval limits of one branch instead of the organization's. */
export function BranchLimitsCard() {
  const t = useT()
  const settings = useApprovalSettingsQuery()
  const branches = useBranchesQuery({ page: 1, per_page: 100, is_active: true })
  const currency = settings.data?.currency
  const byBranch = new Map((settings.data?.branch_limits ?? []).map((l) => [l.branch_id, l]))
  const fallback = { auto: settings.data?.auto_approve_limit ?? '0', manager: settings.data?.manager_limit ?? '0' }

  return (
    <Card>
      <CardHead title={t('procurement.branchLimits.title')} description={t('procurement.branchLimits.description')} />
      <CardContent>
        {settings.isPending || branches.isPending ? (
          <LoadingState rows={2} label={t('procurement.branchLimits.loading')} />
        ) : settings.error || branches.error ? (
          <ErrorState error={settings.error ?? branches.error} onRetry={() => { void settings.refetch(); void branches.refetch() }} />
        ) : (
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead column="branch">{t('procurement.branchLimits.col.branch')}</TableHead>
                  <TableHead column="auto_approve_limit">{t('procurement.branchLimits.col.auto')}</TableHead>
                  <TableHead column="manager_limit">{t('procurement.branchLimits.col.manager')}</TableHead>
                  <TableHead column="actions" className="w-36"><span className="sr-only">{t('procurement.branchLimits.col.actions')}</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {branches.data.items.map((b) => <BranchRow key={b.id} branchId={b.id} name={b.name} limit={byBranch.get(b.id)} fallback={fallback} currency={currency} />)}
              </TableBody>
            </Table>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
