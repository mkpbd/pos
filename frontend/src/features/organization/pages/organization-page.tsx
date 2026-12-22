import { useEffect, useRef } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'
import { FormField } from '@/components/common/form-field'
import { PageHeader } from '@/components/common/page-header'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { UnsavedGuard } from '@/components/common/unsaved-guard'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { AiSettingsCard } from '@/features/ai/components/ai-settings-card'
import { useCan } from '@/features/auth/use-auth'
import { AlertsCard } from '@/features/organization/components/alerts-card'
import { SecurityCard } from '@/features/organization/components/security-card'
import { useOrganizationQuery, useUpdateOrganizationMutation, type Organization } from '@/features/organization/api'
import { translate, useT } from '@/i18n/use-i18n'
import { DirtyPartsContext, useDirtyParts, useReportDirty } from '@/lib/dirty-parts'
import { handleFormError } from '@/lib/forms'

const schema = z.object({
  name: z.string().trim().min(1, 'organization.validation.required').max(255),
  legal_name: z.string().trim().max(255),
  tax_number: z.string().trim().max(64),
  email: z.union([z.email('organization.validation.email'), z.literal('')]),
  phone: z.string().trim().max(32),
  address: z.string().trim().max(1000),
  timezone: z.string().trim().min(1, 'organization.validation.required'),
  tax_mode: z.enum(['exclusive', 'inclusive']),
  receipt_header: z.string().max(500),
  receipt_footer: z.string().max(500),
  receipt_language: z.enum(['en', 'bn']),
  cash_rounding: z.enum(['none', '0.50', '1.00']),
  invoice_prefix: z.string().max(10).regex(/^[A-Z0-9-]*$/, 'organization.validation.prefix'),
  invoice_numbering: z.enum(['continuous', 'fiscal_year']),
})
type Values = z.infer<typeof schema>
const FIELDS = ['name', 'legal_name', 'tax_number', 'email', 'phone', 'address', 'timezone', 'tax_mode'] as const

function toValues(o: Organization): Values {
  return {
    name: o.name,
    legal_name: o.legal_name ?? '',
    tax_number: o.tax_number ?? '',
    email: o.email ?? '',
    phone: o.phone ?? '',
    address: o.address ?? '',
    timezone: o.timezone,
    tax_mode: o.tax_mode,
    receipt_header: o.settings.receipt_header ?? '',
    receipt_footer: o.settings.receipt_footer ?? '',
    receipt_language: o.settings.receipt_language === 'bn' ? 'bn' : 'en',
    cash_rounding: o.settings.cash_rounding ?? 'none',
    invoice_prefix: o.settings.invoice_prefix ?? '',
    invoice_numbering: o.settings.invoice_numbering ?? 'continuous',
  }
}

function OrganizationForm({ organization, readOnly }: { organization: Organization; readOnly: boolean }) {
  const update = useUpdateOrganizationMutation()
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: toValues(organization) })
  const { errors, isDirty } = form.formState
  useReportDirty('details', !readOnly && isDirty)
  const t = useT()
  const watchedTaxMode = useWatch({ control: form.control, name: 'tax_mode' })
  const watchedReceiptLanguage = useWatch({ control: form.control, name: 'receipt_language' })
  const watchedRounding = useWatch({ control: form.control, name: 'cash_rounding' })
  const watchedNumbering = useWatch({ control: form.control, name: 'invoice_numbering' })

  useEffect(() => form.reset(toValues(organization)), [organization, form])

  const onSubmit = form.handleSubmit(({ receipt_header, receipt_footer, receipt_language, invoice_prefix, invoice_numbering, cash_rounding, ...v }) =>
    update.mutate(
      {
        ...v,
        legal_name: v.legal_name || null,
        tax_number: v.tax_number || null,
        email: v.email || null,
        phone: v.phone || null,
        address: v.address || null,
        settings: { receipt_header: receipt_header || null, receipt_footer: receipt_footer || null, receipt_language, invoice_prefix: invoice_prefix || null, invoice_numbering, cash_rounding: cash_rounding === 'none' ? null : cash_rounding },
      },
      {
        onSuccess: () => toast.success(translate('organization.saved')),
        onError: (error) => handleFormError(error, form.setError, FIELDS),
      },
    ),
  )

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6">
      <fieldset disabled={readOnly} className="contents">
        <Card>
          <CardHeader>
            <CardTitle>{t('organization.profile.title')}</CardTitle>
            <CardDescription>{t('organization.profile.description')}</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <FormField label={t('organization.field.name')} error={errors.name?.message}><Input {...form.register('name')} /></FormField>
            <FormField label={t('organization.field.legalName')} error={errors.legal_name?.message}><Input {...form.register('legal_name')} /></FormField>
            <FormField label={t('organization.field.taxNumber')} error={errors.tax_number?.message}><Input {...form.register('tax_number')} /></FormField>
            <FormField label={t('organization.field.email')} error={errors.email?.message}><Input type="email" {...form.register('email')} /></FormField>
            <FormField label={t('organization.field.phone')} error={errors.phone?.message}><Input type="tel" {...form.register('phone')} /></FormField>
            <FormField label={t('organization.field.timezone')} error={errors.timezone?.message}><Input {...form.register('timezone')} /></FormField>
            <FormField label={t('organization.field.address')} error={errors.address?.message} className="sm:col-span-2"><Textarea rows={2} {...form.register('address')} /></FormField>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t('organization.pricing.title')}</CardTitle>
            <CardDescription>{t('organization.pricing.description', { currency: organization.base_currency })}</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <FormField label={t('organization.field.taxMode')} error={errors.tax_mode?.message}>
              <Select value={watchedTaxMode} onValueChange={(v) => form.setValue('tax_mode', v as Values['tax_mode'], { shouldDirty: true })} disabled={readOnly}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="exclusive">{t('organization.taxMode.exclusive')}</SelectItem>
                  <SelectItem value="inclusive">{t('organization.taxMode.inclusive')}</SelectItem>
                </SelectContent>
              </Select>
            </FormField>
            <FormField label={t('organization.field.baseCurrency')}><Input value={organization.base_currency} disabled readOnly /></FormField>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t('organization.receipts.title')}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <FormField label={t('organization.field.invoicePrefix')} error={errors.invoice_prefix?.message}><Input className="uppercase" {...form.register('invoice_prefix', { setValueAs: (v: string) => v.toUpperCase() })} /></FormField>
            {/* BR1: invoice numbers per branch, running on or restarting each fiscal year. */}
            <FormField label={t('organization.field.invoiceNumbering')} hint={t('organization.invoiceNumbering.help')} error={errors.invoice_numbering?.message}>
              <Select value={watchedNumbering} onValueChange={(v) => form.setValue('invoice_numbering', v as Values['invoice_numbering'], { shouldDirty: true })} disabled={readOnly}>
                <SelectTrigger className="w-full" aria-label={t('organization.field.invoiceNumbering')}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="continuous">{t('organization.invoiceNumbering.continuous')}</SelectItem>
                  <SelectItem value="fiscal_year">{t('organization.invoiceNumbering.fiscalYear')}</SelectItem>
                </SelectContent>
              </Select>
            </FormField>
            <FormField label={t('organization.field.receiptLanguage')} hint={t('organization.receiptLanguage.help')} error={errors.receipt_language?.message}>
              <Select value={watchedReceiptLanguage} onValueChange={(v) => form.setValue('receipt_language', v as Values['receipt_language'], { shouldDirty: true })} disabled={readOnly}>
                <SelectTrigger className="w-full" aria-label={t('organization.field.receiptLanguage')}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="en">{t('organization.receiptLanguage.en')}</SelectItem>
                  <SelectItem value="bn">{t('organization.receiptLanguage.bn')}</SelectItem>
                </SelectContent>
              </Select>
            </FormField>
            {/* TM1: cash rounding at the till. */}
            <FormField label={t('organization.field.cashRounding')} hint={t('organization.cashRounding.help')} error={errors.cash_rounding?.message}>
              <Select value={watchedRounding} onValueChange={(v) => form.setValue('cash_rounding', v as Values['cash_rounding'], { shouldDirty: true })} disabled={readOnly}>
                <SelectTrigger className="w-full" aria-label={t('organization.field.cashRounding')}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">{t('organization.cashRounding.none')}</SelectItem>
                  <SelectItem value="0.50">{t('organization.cashRounding.half')}</SelectItem>
                  <SelectItem value="1.00">{t('organization.cashRounding.one')}</SelectItem>
                </SelectContent>
              </Select>
            </FormField>
            <FormField label={t('organization.field.receiptHeader')} error={errors.receipt_header?.message}><Textarea rows={3} {...form.register('receipt_header')} /></FormField>
            <FormField label={t('organization.field.receiptFooter')} error={errors.receipt_footer?.message}><Textarea rows={3} {...form.register('receipt_footer')} /></FormField>
          </CardContent>
        </Card>
      </fieldset>

      {!readOnly && (
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" disabled={!isDirty || update.isPending} onClick={() => form.reset(toValues(organization))}>{t('organization.discard')}</Button>
          <Button type="submit" disabled={!isDirty || update.isPending}>
            {update.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            {t('organization.saveSettings')}
          </Button>
        </div>
      )}
    </form>
  )
}

function OrganizationSettings() {
  const can = useCan()
  const t = useT()
  const { data, error, isPending, refetch } = useOrganizationQuery()

  return isPending ? (
    <LoadingState rows={6} label={t('organization.loading')} />
  ) : error ? (
    <ErrorState error={error} onRetry={() => refetch()} />
  ) : (
    <>
      <OrganizationForm organization={data} readOnly={!can('organization.update')} />
      {can('organization.update') && <SecurityCard organization={data} />}
      {can('organization.update') && <AlertsCard />}
    </>
  )
}

/** Organization profile (organization.view), Security (organization.update, G1a), Alerts & reminders (organization.update, R1) and the AI assistant card (ai.manage, Phase 8). */
export function OrganizationPage() {
  const can = useCan()
  const t = useT()
  // UX-AP-02: one leave guard for the page's forms (details, security, alerts, AI), each reporting its own unsaved state.
  const unsaved = useDirtyParts()
  const leavingRef = useRef(false)

  return (
    <DirtyPartsContext.Provider value={unsaved.report}>
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
        <UnsavedGuard when={unsaved.dirty} leavingRef={leavingRef} />
        <PageHeader title={t('organization.title')} description={t('organization.description')} />
        {can('organization.view') && <OrganizationSettings />}
        {can('ai.manage') && <AiSettingsCard />}
      </div>
    </DirtyPartsContext.Provider>
  )
}
