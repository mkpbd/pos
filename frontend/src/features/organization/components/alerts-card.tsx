import { useEffect, useId } from 'react'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'
import { CardHead } from '@/components/common/card-head'
import { FormField } from '@/components/common/form-field'
import { PageFields, PageItem } from '@/components/common/page-part'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardFooter } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { useAlertSettingsQuery, useSaveAlertSettingsMutation, type AlertSettings, type DueReminderSchedule } from '@/features/organization/api'
import { useT } from '@/i18n/use-i18n'
import { useReportDirty } from '@/lib/dirty-parts'
import { handleFormError } from '@/lib/forms'

const HOURS = Array.from({ length: 24 }, (_, h) => ({ value: String(h), label: `${String(h).padStart(2, '0')}:00` }))
const WEEKDAYS = ['1', '2', '3', '4', '5', '6', '7'] as const
const SCHEDULES: DueReminderSchedule[] = ['off', 'weekly', 'monthly', 'pay_by']

const whole = (max: number, message: string) => z.string().trim().regex(/^\d{1,4}$/, message).refine((v) => Number(v) <= max, message)

const schema = z.object({
  daily_summary: z.boolean(),
  daily_summary_hour: z.string(),
  expiry_alert_days: whole(365, 'organization.alerts.validation.days365'),
  register_open_hours: whole(168, 'organization.alerts.validation.hours168'),
  due_reminders: z.enum(['off', 'weekly', 'monthly', 'pay_by']),
  due_reminder_weekday: z.string(),
  due_reminder_min: z.string().trim().regex(/^\d{1,10}(\.\d{1,2})?$/, 'organization.alerts.validation.amount'),
  supplier_bills_due: z.boolean(),
  supplier_bills_days_ahead: whole(14, 'organization.alerts.validation.days14').refine((v) => Number(v) >= 1, 'organization.alerts.validation.days14'),
  purchase_orders_overdue: z.boolean(),
  write_offs_pending: z.boolean(),
})
type Values = z.infer<typeof schema>

const toValues = (s: AlertSettings | undefined): Values => ({
  daily_summary: s?.daily_summary ?? true,
  daily_summary_hour: String(s?.daily_summary_hour ?? 21),
  expiry_alert_days: String(s?.expiry_alert_days ?? 30),
  register_open_hours: String(s?.register_open_hours ?? 14),
  due_reminders: s?.due_reminders ?? 'off',
  due_reminder_weekday: String(s?.due_reminder_weekday ?? 6),
  due_reminder_min: String(s?.due_reminder_min ?? '100'),
  supplier_bills_due: s?.supplier_bills_due ?? true,
  supplier_bills_days_ahead: String(s?.supplier_bills_days_ahead ?? 3),
  purchase_orders_overdue: s?.purchase_orders_overdue ?? true,
  write_offs_pending: s?.write_offs_pending ?? true,
})

const FIELDS = [
  'daily_summary', 'daily_summary_hour', 'expiry_alert_days', 'register_open_hours', 'due_reminders', 'due_reminder_weekday', 'due_reminder_min',
  'supplier_bills_due', 'supplier_bills_days_ahead', 'purchase_orders_overdue', 'write_offs_pending',
] as const

function ChoiceField({ label, value, options, onChange, disabled }: { label: string; value: string; options: { value: string; label: string }[]; onChange: (v: string) => void; disabled?: boolean }) {
  const id = useId()
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Select value={value} onValueChange={onChange} disabled={disabled}>
        <SelectTrigger id={id} className="w-full"><SelectValue /></SelectTrigger>
        <SelectContent>{options.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
      </Select>
    </div>
  )
}

/**
 * Organization → Alerts & reminders (R1, organization.update): the daily summary to owners, batch
 * expiry and open-register alerts (in-app), and scheduled SMS reminders to customers who owe money.
 * Hours and days are in the organization's timezone.
 */
export function AlertsCard() {
  const t = useT()
  const switchId = useId()
  const settings = useAlertSettingsQuery()
  const save = useSaveAlertSettingsMutation()
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: toValues(undefined) })
  const { errors, isDirty } = form.formState
  useReportDirty('alerts', isDirty)
  const billsSwitchId = useId()
  const overdueSwitchId = useId()
  const writeOffSwitchId = useId()
  const [summaryOn, schedule] = useWatch({ control: form.control, name: ['daily_summary', 'due_reminders'] })

  useEffect(() => {
    if (settings.data) form.reset(toValues(settings.data))
  }, [settings.data, form])

  const onSubmit = form.handleSubmit((v) =>
    save.mutate(
      {
        daily_summary: v.daily_summary,
        daily_summary_hour: Number(v.daily_summary_hour),
        expiry_alert_days: Number(v.expiry_alert_days),
        register_open_hours: Number(v.register_open_hours),
        due_reminders: v.due_reminders,
        due_reminder_weekday: Number(v.due_reminder_weekday),
        due_reminder_min: v.due_reminder_min,
        supplier_bills_due: v.supplier_bills_due,
        supplier_bills_days_ahead: Number(v.supplier_bills_days_ahead),
        purchase_orders_overdue: v.purchase_orders_overdue,
        write_offs_pending: v.write_offs_pending,
      },
      {
        onSuccess: (saved) => {
          form.reset(toValues(saved))
          toast.success(t('organization.alerts.saved'))
        },
        onError: (e) => handleFormError(e, form.setError, [...FIELDS]),
      },
    ),
  )

  return (
    <Card>
      <CardHead title={t('organization.alerts.title')} description={t('organization.alerts.description')} />
      {settings.isPending ? (
        <CardContent><LoadingState rows={3} label={t('organization.alerts.loading')} /></CardContent>
      ) : settings.error ? (
        <CardContent><ErrorState error={settings.error} onRetry={() => settings.refetch()} /></CardContent>
      ) : (
        <form onSubmit={onSubmit} noValidate aria-label={t('organization.alerts.form')}>
          <PageFields as={CardContent} className="grid gap-4 sm:grid-cols-2">
            <PageItem id="daily_summary">
              {(words, help) => (
                <div className="flex flex-col gap-1.5 sm:col-span-2">
                  <div className="flex items-center gap-2">
                    <Controller control={form.control} name="daily_summary" render={({ field }) => <Switch id={switchId} checked={field.value} onCheckedChange={field.onChange} />} />
                    <Label htmlFor={switchId}>{words(t('organization.alerts.dailySummary'))}</Label>
                  </div>
                  <p className="text-sm text-muted-foreground">{help(t('organization.alerts.dailySummaryHelp'))}</p>
                </div>
              )}
            </PageItem>
            <PageItem id="daily_summary_hour">
              {(words) => (
                <Controller
                  control={form.control}
                  name="daily_summary_hour"
                  render={({ field }) => <ChoiceField label={words(t('organization.alerts.summaryTime'))} value={field.value} options={HOURS} onChange={field.onChange} disabled={!summaryOn} />}
                />
              )}
            </PageItem>
            <span className="hidden sm:block" />
            <FormField name="expiry_alert_days" label={t('organization.alerts.expiryDays')} error={errors.expiry_alert_days?.message} hint={t('organization.alerts.expiryHelp')}>
              <Input inputMode="numeric" {...form.register('expiry_alert_days')} />
            </FormField>
            <FormField name="register_open_hours" label={t('organization.alerts.registerHours')} error={errors.register_open_hours?.message} hint={t('organization.alerts.registerHelp')}>
              <Input inputMode="numeric" {...form.register('register_open_hours')} />
            </FormField>
            <PageItem id="due_reminders">
              {(words) => (
                <Controller
                  control={form.control}
                  name="due_reminders"
                  render={({ field }) => <ChoiceField label={words(t('organization.alerts.dueReminders'))} value={field.value} options={SCHEDULES.map((value) => ({ value, label: t(`organization.alerts.schedule.${value}`) }))} onChange={field.onChange} />}
                />
              )}
            </PageItem>
            {schedule === 'weekly' ? (
              <PageItem id="due_reminder_weekday">
                {(words) => (
                  <Controller
                    control={form.control}
                    name="due_reminder_weekday"
                    render={({ field }) => <ChoiceField label={words(t('organization.alerts.weekday'))} value={field.value} options={WEEKDAYS.map((value) => ({ value, label: t(`organization.alerts.weekday.${value}`) }))} onChange={field.onChange} />}
                  />
                )}
              </PageItem>
            ) : (
              <span className="hidden sm:block" />
            )}
            {schedule !== 'off' && (
              <FormField name="due_reminder_min" label={t('organization.alerts.minimum')} error={errors.due_reminder_min?.message} hint={t('organization.alerts.minimumHelp')}>
                <Input inputMode="decimal" {...form.register('due_reminder_min')} />
              </FormField>
            )}
            <PageItem id="supplier_bills_due">
              {(words, help) => (
                <div className="flex flex-col gap-1.5 sm:col-span-2">
                  <div className="flex items-center gap-2">
                    <Controller control={form.control} name="supplier_bills_due" render={({ field }) => <Switch id={billsSwitchId} checked={field.value} onCheckedChange={field.onChange} />} />
                    <Label htmlFor={billsSwitchId}>{words(t('organization.alerts.supplierBills'))}</Label>
                  </div>
                  <p className="text-sm text-muted-foreground">{help(t('organization.alerts.supplierBillsHelp'))}</p>
                </div>
              )}
            </PageItem>
            <FormField name="supplier_bills_days_ahead" label={t('organization.alerts.billsDays')} error={errors.supplier_bills_days_ahead?.message} hint={t('organization.alerts.billsDaysHelp')}>
              <Input inputMode="numeric" {...form.register('supplier_bills_days_ahead')} />
            </FormField>
            <PageItem id="purchase_orders_overdue">
              {(words, help) => (
                <div className="flex flex-col gap-1.5 sm:col-span-2">
                  <div className="flex items-center gap-2">
                    <Controller control={form.control} name="purchase_orders_overdue" render={({ field }) => <Switch id={overdueSwitchId} checked={field.value} onCheckedChange={field.onChange} />} />
                    <Label htmlFor={overdueSwitchId}>{words(t('organization.alerts.overduePos'))}</Label>
                  </div>
                  <p className="text-sm text-muted-foreground">{help(t('organization.alerts.overduePosHelp'))}</p>
                </div>
              )}
            </PageItem>
            <PageItem id="write_offs_pending">
              {(words, help) => (
                <div className="flex flex-col gap-1.5 sm:col-span-2">
                  <div className="flex items-center gap-2">
                    <Controller control={form.control} name="write_offs_pending" render={({ field }) => <Switch id={writeOffSwitchId} checked={field.value} onCheckedChange={field.onChange} />} />
                    <Label htmlFor={writeOffSwitchId}>{words(t('organization.alerts.writeOffs'))}</Label>
                  </div>
                  <p className="text-sm text-muted-foreground">{help(t('organization.alerts.writeOffsHelp'))}</p>
                </div>
              )}
            </PageItem>
          </PageFields>
          <CardFooter className="justify-end pt-4">
            <PageItem id="save">
              {(words) => (
                <Button type="submit" disabled={save.isPending || !isDirty}>
                  {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
                  {words(t('organization.alerts.save'))}
                </Button>
              )}
            </PageItem>
          </CardFooter>
        </form>
      )}
    </Card>
  )
}
