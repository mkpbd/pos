import { useState } from 'react'
import { Loader2Icon, PencilIcon, RotateCcwIcon } from 'lucide-react'
import { toast } from 'sonner'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useBranchesQuery } from '@/features/branches/api'
import { useApprovalSettingsQuery, useSaveBranchLimitsMutation, type BranchApprovalLimit } from '@/features/procurement/api'
import { ApiError } from '@/lib/api/client'
import { compareDecimal, formatMoney, MONEY_PATTERN, trimDecimal } from '@/lib/money'

type Draft = { auto: string; manager: string }
type DraftErrors = { auto?: string; manager?: string }

/** Client-side checks mirroring the API (amounts with up to 2 decimals; auto ≤ manager). */
function branchLimitErrors(d: Draft): DraftErrors {
  const errors: DraftErrors = {}
  if (!MONEY_PATTERN.test(d.auto.trim())) errors.auto = 'An amount with up to 2 decimals.'
  if (!MONEY_PATTERN.test(d.manager.trim())) errors.manager = 'An amount with up to 2 decimals.'
  else if (!errors.auto && compareDecimal(d.auto.trim(), d.manager.trim()) > 0) errors.manager = 'Must be at least the auto-approve limit.'
  return errors
}

function BranchRow({ branchId, name, limit, fallback, currency }: { branchId: string; name: string; limit: BranchApprovalLimit | undefined; fallback: { auto: string; manager: string }; currency?: string }) {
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
          toast.success(`Approval limits for ${name} saved.`)
        },
        onError: (e) => {
          const details = e instanceof ApiError ? e.fieldErrors : {}
          const server = { auto: details.auto_approve_limit?.[0], manager: details.manager_limit?.[0] }
          if (server.auto || server.manager) setErrors(server)
          else toast.error(e.message)
        },
      },
    )
  }
  const onReset = () =>
    save.mutate({ branchId, limits: null }, { onSuccess: () => toast.success(`${name} uses the organization's limits again.`), onError: (e) => toast.error(e.message) })

  if (draft) {
    return (
      <TableRow>
        <TableCell className="font-medium">{name}</TableCell>
        <TableCell className="align-top">
          <Input aria-label={`Auto-approve limit of ${name}`} inputMode="decimal" className="h-8 w-32 font-mono" value={draft.auto} aria-invalid={!!errors.auto || undefined} onChange={(e) => setDraft({ ...draft, auto: e.target.value })} />
          {errors.auto && <p className="mt-1 text-xs text-destructive">{errors.auto}</p>}
        </TableCell>
        <TableCell className="align-top">
          <Input aria-label={`Manager limit of ${name}`} inputMode="decimal" className="h-8 w-32 font-mono" value={draft.manager} aria-invalid={!!errors.manager || undefined} onChange={(e) => setDraft({ ...draft, manager: e.target.value })} />
          {errors.manager && <p className="mt-1 text-xs text-destructive">{errors.manager}</p>}
        </TableCell>
        <TableCell className="text-right align-top whitespace-nowrap">
          <Button type="button" size="sm" disabled={save.isPending} onClick={onSave} aria-label={`Save limits of ${name}`}>
            {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            Save
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => { setDraft(null); setErrors({}) }}>Cancel</Button>
        </TableCell>
      </TableRow>
    )
  }

  return (
    <TableRow>
      <TableCell>
        <div className="font-medium">{name}</div>
        {!limit && <Badge variant="outline">Organization default</Badge>}
      </TableCell>
      <TableCell className={limit ? 'font-mono' : 'font-mono text-muted-foreground'}>{formatMoney(limit?.auto_approve_limit ?? fallback.auto, currency)}</TableCell>
      <TableCell className={limit ? 'font-mono' : 'font-mono text-muted-foreground'}>{formatMoney(limit?.manager_limit ?? fallback.manager, currency)}</TableCell>
      <TableCell className="text-right whitespace-nowrap">
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={`Edit limits of ${name}`}
          onClick={() => setDraft({ auto: trimDecimal(limit?.auto_approve_limit ?? fallback.auto), manager: trimDecimal(limit?.manager_limit ?? fallback.manager) })}
        >
          <PencilIcon />
        </Button>
        {limit && (
          <Button type="button" variant="ghost" size="icon-sm" aria-label={`Reset ${name} to the organization's limits`} disabled={save.isPending} onClick={onReset}>
            <RotateCcwIcon />
          </Button>
        )}
      </TableCell>
    </TableRow>
  )
}

/** SC8 Purchasing → Settings: approval limits of one branch instead of the organization's. */
export function BranchLimitsCard() {
  const settings = useApprovalSettingsQuery()
  const branches = useBranchesQuery({ page: 1, per_page: 100, is_active: true })
  const currency = settings.data?.currency
  const byBranch = new Map((settings.data?.branch_limits ?? []).map((l) => [l.branch_id, l]))
  const fallback = { auto: settings.data?.auto_approve_limit ?? '0', manager: settings.data?.manager_limit ?? '0' }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Branch limits</CardTitle>
        <CardDescription>A branch can have its own limits for its requisitions and purchase orders; the others use the limits above.</CardDescription>
      </CardHeader>
      <CardContent>
        {settings.isPending || branches.isPending ? (
          <LoadingState rows={2} label="Loading branch limits" />
        ) : settings.error || branches.error ? (
          <ErrorState error={settings.error ?? branches.error} onRetry={() => { void settings.refetch(); void branches.refetch() }} />
        ) : (
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Branch</TableHead>
                  <TableHead>Auto-approve up to</TableHead>
                  <TableHead>Manager up to</TableHead>
                  <TableHead className="w-36"><span className="sr-only">Actions</span></TableHead>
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
