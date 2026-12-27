import { useId, useState } from 'react'
import { Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { CardHead } from '@/components/common/card-head'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { PageItem, PageItems } from '@/components/common/page-part'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'
import { useUpdateOrganizationMutation, type Organization, type TwoFactorPolicy } from '@/features/organization/api'
import { useReportDirty } from '@/lib/dirty-parts'

const POLICIES: TwoFactorPolicy[] = ['optional', 'admins', 'everyone']

const STRICTNESS: Record<TwoFactorPolicy, number> = { optional: 0, admins: 1, everyone: 2 }

/**
 * Organization → Security (G1a, organization.update): who must use two-factor sign-in, with how
 * many people already do. Tightening the policy asks for confirmation first.
 */
export function SecurityCard({ organization }: { organization: Organization }) {
  const t = useT()
  const update = useUpdateOrganizationMutation()
  const saved = organization.settings.two_factor_policy ?? 'optional'
  const [policy, setPolicy] = useState<TwoFactorPolicy>(saved)
  const [confirming, setConfirming] = useState(false)
  const selectId = useId()
  const helpId = `${selectId}-help`
  const summary = organization.two_factor_summary
  useReportDirty('security', policy !== saved)

  // Follow the saved policy when it changes elsewhere (another tab, a refetch).
  const [lastSaved, setLastSaved] = useState(saved)
  if (saved !== lastSaved) {
    setLastSaved(saved)
    setPolicy(saved)
  }

  const save = () =>
    update.mutate(
      { settings: { two_factor_policy: policy } },
      {
        onSuccess: () => {
          setConfirming(false)
          toast.success(t('organization.security.saved'))
        },
        onError: (error) => {
          setConfirming(false)
          toast.error(errorMessage(error))
        },
      },
    )

  const onSave = () => (STRICTNESS[policy] > STRICTNESS[saved] ? setConfirming(true) : save())

  return (
    <Card>
      <CardHead title={t('organization.security.title')} description={t('organization.security.description')} />
      <CardContent className="flex flex-col gap-4">
        <PageItem id="two_factor_policy">
          {(words) => (
            <div className="flex max-w-md flex-col gap-1.5">
              <Label htmlFor={selectId}>{words(t('organization.security.label'))}</Label>
              <Select value={policy} onValueChange={(v) => setPolicy(v as TwoFactorPolicy)}>
                <SelectTrigger id={selectId} aria-describedby={helpId} className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {POLICIES.map((p) => <SelectItem key={p} value={p}>{t(`organization.security.policy.${p}`)}</SelectItem>)}
                </SelectContent>
              </Select>
              <p id={helpId} className="text-sm text-muted-foreground">{t(`organization.security.help.${policy}`)}</p>
            </div>
          )}
        </PageItem>
        {summary && (
          <dl aria-label={t('organization.security.summary')} className="grid grid-cols-1 gap-2 text-sm min-[420px]:grid-cols-3">
            <div className="rounded-md border p-3">
              <dt className="text-muted-foreground">{t('organization.security.users')}</dt>
              <dd className="text-lg font-semibold">{summary.users}</dd>
            </div>
            <div className="rounded-md border p-3">
              <dt className="text-muted-foreground">{t('organization.security.enabled')}</dt>
              <dd className="text-lg font-semibold">{summary.enabled}</dd>
            </div>
            <div className="rounded-md border p-3">
              <dt className="text-muted-foreground">{t('organization.security.missing')}</dt>
              <dd className={summary.required_missing > 0 ? 'text-lg font-semibold text-warning-soft-foreground' : 'text-lg font-semibold'}>{summary.required_missing}</dd>
            </div>
          </dl>
        )}
        <PageItems className="flex flex-wrap justify-end gap-2">
          <PageItem id="discard">{(words) => <Button type="button" variant="outline" disabled={policy === saved || update.isPending} onClick={() => setPolicy(saved)}>{words(t('organization.discard'))}</Button>}</PageItem>
          <PageItem id="save">
            {(words) => (
              <Button type="button" disabled={policy === saved || update.isPending} onClick={onSave}>
                {update.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
                {words(t('organization.security.save'))}
              </Button>
            )}
          </PageItem>
        </PageItems>
      </CardContent>
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={policy === 'everyone' ? t('organization.security.confirm.everyone') : t('organization.security.confirm.admins')}
        description={t('organization.security.confirm.body', {
          today: summary && policy === 'everyone' ? t('organization.security.confirm.today', { count: summary.users - summary.enabled }) : '',
        })}
        confirmLabel={t('organization.security.confirm.action')}
        destructive={false}
        pending={update.isPending}
        onConfirm={save}
      />
    </Card>
  )
}
