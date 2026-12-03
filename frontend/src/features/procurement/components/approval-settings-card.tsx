import { useEffect } from 'react'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'
import { FormField } from '@/components/common/form-field'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { useAuth } from '@/features/auth/use-auth'
import { useApprovalSettingsQuery, useSaveApprovalSettingsMutation, type ApprovalSettings } from '@/features/procurement/api'
import { useI18n } from '@/i18n/use-i18n'
import { handleFormError } from '@/lib/forms'
import { compareDecimal, MONEY_PATTERN, trimDecimal } from '@/lib/money'

const amount = z.string().trim().regex(MONEY_PATTERN, 'procurement.settings.amountInvalid')
const tolerance = z.string().trim().regex(MONEY_PATTERN, 'procurement.settings.percentInvalid').refine((v) => !MONEY_PATTERN.test(v) || compareDecimal(v, '100') <= 0, 'procurement.settings.percentRange')

const schema = z
  .object({ auto_approve_limit: amount, manager_limit: amount, require_po_approval: z.boolean(), price_tolerance_percent: tolerance, inspection_required: z.boolean() })
  .refine((v) => !MONEY_PATTERN.test(v.auto_approve_limit) || !MONEY_PATTERN.test(v.manager_limit) || compareDecimal(v.auto_approve_limit, v.manager_limit) <= 0, {
    path: ['manager_limit'],
    message: 'procurement.settings.managerBelowAuto',
  })
type Values = z.infer<typeof schema>

const toValues = (s: ApprovalSettings | undefined): Values => ({
  auto_approve_limit: trimDecimal(s?.auto_approve_limit ?? '10000.00'),
  manager_limit: trimDecimal(s?.manager_limit ?? '100000.00'),
  require_po_approval: s?.require_po_approval ?? true,
  price_tolerance_percent: trimDecimal(s?.price_tolerance_percent ?? '2.00'),
  inspection_required: s?.inspection_required ?? false,
})

/** Purchasing → Settings: amount tiers that decide who approves requisitions and purchase orders. */
export function ApprovalSettingsCard() {
  const me = useAuth()
  const { t, money } = useI18n()
  const settings = useApprovalSettingsQuery()
  const save = useSaveApprovalSettingsMutation()
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: toValues(undefined) })
  const { errors, isDirty } = form.formState
  const currency = settings.data?.currency ?? me.organization?.base_currency
  const autoLimit = useWatch({ control: form.control, name: 'auto_approve_limit' })

  useEffect(() => {
    if (settings.data) form.reset(toValues(settings.data))
  }, [settings.data, form])

  const onSubmit = form.handleSubmit((v) =>
    save.mutate(
      {
        auto_approve_limit: v.auto_approve_limit.trim(),
        manager_limit: v.manager_limit.trim(),
        require_po_approval: v.require_po_approval,
        price_tolerance_percent: v.price_tolerance_percent.trim(),
        inspection_required: v.inspection_required,
      },
      {
        onSuccess: (saved) => {
          form.reset(toValues(saved))
          toast.success(t('procurement.settings.saved'))
        },
        onError: (e) => handleFormError(e, form.setError, ['auto_approve_limit', 'manager_limit', 'require_po_approval', 'price_tolerance_percent', 'inspection_required']),
      },
    ),
  )

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('procurement.settings.title')}</CardTitle>
        <CardDescription>
          {t('procurement.settings.description', { currency: currency ?? '' })}
        </CardDescription>
      </CardHeader>
      {settings.isPending ? (
        <CardContent><LoadingState rows={3} label={t('procurement.settings.loading')} /></CardContent>
      ) : settings.error ? (
        <CardContent><ErrorState error={settings.error} onRetry={() => settings.refetch()} /></CardContent>
      ) : (
        <form onSubmit={onSubmit} noValidate>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <FormField label={t('procurement.settings.auto', { currency: String(currency) })} error={errors.auto_approve_limit?.message} hint={t('procurement.settings.autoHint')}>
              <Input inputMode="decimal" {...form.register('auto_approve_limit')} />
            </FormField>
            <FormField label={t('procurement.settings.manager', { currency: String(currency) })} error={errors.manager_limit?.message} hint={t('procurement.settings.managerHint')}>
              <Input inputMode="decimal" {...form.register('manager_limit')} />
            </FormField>
            <FormField label={t('procurement.settings.tolerance')} error={errors.price_tolerance_percent?.message} hint={t('procurement.settings.toleranceHint')}>
              <Input inputMode="decimal" {...form.register('price_tolerance_percent')} />
            </FormField>
            <div className="flex items-start gap-3 sm:col-span-2">
              <Controller
                control={form.control}
                name="require_po_approval"
                render={({ field }) => <Switch id="require-po-approval" checked={field.value} onCheckedChange={field.onChange} />}
              />
              <Label htmlFor="require-po-approval" className="flex flex-col items-start gap-0.5 font-normal">
                <span>{t('procurement.settings.requirePo')}</span>
                <span className="text-xs text-muted-foreground">
                  {t('procurement.settings.requirePoHint', { amount: money(autoLimit || '0', currency) })}
                </span>
              </Label>
            </div>
            <div className="flex items-start gap-3 sm:col-span-2">
              <Controller
                control={form.control}
                name="inspection_required"
                render={({ field }) => <Switch id="inspection-required" checked={field.value} onCheckedChange={field.onChange} />}
              />
              <Label htmlFor="inspection-required" className="flex flex-col items-start gap-0.5 font-normal">
                <span>{t('procurement.settings.inspection')}</span>
                <span className="text-xs text-muted-foreground">
                  {t('procurement.settings.inspectionHint')}
                </span>
              </Label>
            </div>
          </CardContent>
          <CardFooter className="justify-end pt-4">
            <Button type="submit" disabled={save.isPending || !isDirty}>
              {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
              {t('procurement.settings.save')}
            </Button>
          </CardFooter>
        </form>
      )}
    </Card>
  )
}
