import { useEffect, useRef } from 'react'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { FormField } from '@/components/common/form-field'
import { InDesignOrder, PageItem, PagePart } from '@/components/common/page-part'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { UnsavedGuard } from '@/components/common/unsaved-guard'
import { DirtyPartsContext, useDirtyParts, useReportDirty } from '@/lib/dirty-parts'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { useAuth } from '@/features/auth/use-auth'
import { usePaymentGatewaysQuery, useSavePaymentGatewayMutation, type PaymentGateway } from '@/features/online-payments/api'
import {
  accountTypeLabel,
  ACCOUNT_TYPES,
  DISPLAY_NAME_MAX,
  flattenSettingsErrors,
  GATEWAY_FIELDS,
  gatewayCopy,
  gatewaySchema,
  INSTRUCTIONS_MAX,
  isSendMoneyCode,
  OFFLINE_CODES,
  SEND_MONEY_CODES,
  toGatewayInput,
  toGatewayValues,
  type ConfiguredCode,
  type GatewayValues,
} from '@/features/online-payments/gateway-form'
import { StorefrontHeader } from '@/features/storefront/components/storefront-header'
import { BanglaTranslations } from '@/features/translations/components/bangla-translations'
import { handleTranslatedFormError, rhfBnErrors } from '@/features/translations/translations'
import { useT } from '@/i18n/use-i18n'

function GatewayCard({ gateway, currency }: { gateway: PaymentGateway; currency: string | undefined }) {
  const t = useT()
  const save = useSavePaymentGatewayMutation()
  const code = gateway.code as ConfiguredCode
  const copy = gatewayCopy(code)
  const sendMoney = isSendMoneyCode(code)
  const name = copy.name
  const form = useForm<GatewayValues>({ resolver: zodResolver(gatewaySchema), defaultValues: toGatewayValues(gateway) })
  const { errors, isDirty } = form.formState
  useReportDirty(`gateway-${gateway.code}`, isDirty)
  const [enabled, displayName, instructions] = useWatch({ control: form.control, name: ['is_enabled', 'display_name', 'instructions'] })
  const switchId = `gateway-${code}-enabled`

  useEffect(() => {
    form.reset(toGatewayValues(gateway))
  }, [gateway, form])

  const onSubmit = form.handleSubmit((values) =>
    save.mutate(
      { code: gateway.code, input: toGatewayInput(gateway, values) },
      {
        onSuccess: (saved) => toast.success(t(saved.is_enabled ? 'onlinePayments.saved.offered' : 'onlinePayments.saved.notOffered', { method: copy.title })),
        onError: (error) => handleTranslatedFormError(flattenSettingsErrors(error), form.setError, GATEWAY_FIELDS),
      },
    ),
  )

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          {copy.title}
          <Badge variant={gateway.is_enabled ? 'success' : 'outline'}>{gateway.is_enabled ? t('onlinePayments.enabled') : t('onlinePayments.disabled')}</Badge>
        </CardTitle>
        <CardDescription>{copy.description}</CardDescription>
      </CardHeader>
      <CardContent>
        <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4" aria-label={t('onlinePayments.settings', { method: copy.title })}>
          <div className="flex items-center gap-2">
            <Switch id={switchId} checked={enabled} onCheckedChange={(v) => form.setValue('is_enabled', v, { shouldDirty: true })} />
            <Label htmlFor={switchId}>{t('onlinePayments.offer', { method: name })}</Label>
          </div>
          {/* UX2: a method that is off shows only its switch; its details open with it. */}
          {(enabled || Object.keys(errors).length > 0) && (
            <InDesignOrder>
              <FormField name="display_name" label={t('onlinePayments.displayName')} error={errors.display_name?.message}>
                <Input maxLength={DISPLAY_NAME_MAX} {...form.register('display_name')} />
              </FormField>
              {sendMoney && (
                <>
                  <FormField name="account_number" label={t('onlinePayments.accountNumber')} error={errors.account_number?.message} hint={t('onlinePayments.accountNumberHint')}>
                    <Input inputMode="tel" autoComplete="off" className="w-48 font-mono" maxLength={20} placeholder="01XXXXXXXXX" {...form.register('account_number')} />
                  </FormField>
                  <PageItem id="account_type">
                    {(words, help) => (
                      <fieldset className="flex flex-col gap-1.5">
                        <legend className="mb-1.5 text-sm font-medium">{words(t('onlinePayments.accountTypeLabel'))}</legend>
                        <div className="flex flex-wrap gap-4">
                          {ACCOUNT_TYPES.map((type) => (
                            <label key={type} className="flex cursor-pointer items-center gap-2 text-sm">
                              <input type="radio" value={type} className="size-4 accent-primary" {...form.register('account_type')} />
                              {accountTypeLabel(type)}
                            </label>
                          ))}
                        </div>
                        <p className="text-sm text-muted-foreground">{help(t('onlinePayments.accountTypeHint'))}</p>
                      </fieldset>
                    )}
                  </PageItem>
                </>
              )}
              {code !== 'on_account' && (
                <FormField name="instructions" label={t('onlinePayments.instructions')} error={errors.instructions?.message} hint={copy.instructionsHint}>
                  <Textarea rows={code === 'bank_transfer' ? 5 : 3} maxLength={INSTRUCTIONS_MAX} {...form.register('instructions')} />
                </FormField>
              )}
              {(code === 'bank_transfer' || sendMoney) && (
                <FormField name="hold_hours" label={t('onlinePayments.holdHours')} error={errors.hold_hours?.message} hint={t('onlinePayments.holdHoursHint')}>
                  <Input inputMode="numeric" className="w-32" {...form.register('hold_hours')} />
                </FormField>
              )}
              {code === 'cod' && (
                <FormField name="max_order_total" label={currency ? t('onlinePayments.maxOrderTotalWithCurrency', { currency }) : t('onlinePayments.maxOrderTotal')} error={errors.max_order_total?.message} hint={t('onlinePayments.maxOrderTotalHint')}>
                  <Input inputMode="decimal" className="w-40 font-mono" {...form.register('max_order_total')} />
                </FormField>
              )}
              <PageItem id="translations">
                <Controller control={form.control} name="translations.bn" render={({ field }) => (
                  <BanglaTranslations
                    fields={[
                      { name: 'display_name', label: t('onlinePayments.displayName'), base: displayName, max: DISPLAY_NAME_MAX },
                      ...(code === 'on_account' ? [] : [{ name: 'instructions', label: t('onlinePayments.instructions'), base: instructions, kind: 'textarea' as const, rows: code === 'bank_transfer' ? 5 : 3, max: INSTRUCTIONS_MAX }]),
                    ]}
                    value={field.value}
                    onChange={field.onChange}
                    errors={rhfBnErrors(errors.translations)}
                  />
                )} />
              </PageItem>
            </InDesignOrder>
          )}
          {(enabled || isDirty) && (
            <Button type="submit" className="self-start" disabled={save.isPending || !isDirty}>
              {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
              {t('onlinePayments.save', { method: name })}
            </Button>
          )}
        </form>
      </CardContent>
    </Card>
  )
}

export function PaymentMethodsPage() {
  const t = useT()
  const me = useAuth()
  const gateways = usePaymentGatewaysQuery()
  const find = (codes: readonly string[]) => codes.map((code) => gateways.data?.find((g) => g.code === code)).filter((g): g is PaymentGateway => !!g)
  const offline = find(OFFLINE_CODES)
  const basic = find(['cod', 'bank_transfer', 'on_account'])
  const sendMoney = find(SEND_MONEY_CODES)
  // UX-OS-04: one leave guard for the gateway forms, each with its own Save.
  const unsaved = useDirtyParts()
  const leavingRef = useRef(false)

  return (
    <DirtyPartsContext.Provider value={unsaved.report}>
      <div className="flex flex-col gap-6">
        <UnsavedGuard when={unsaved.dirty} leavingRef={leavingRef} />
        <StorefrontHeader />
        <PagePart id="intro"><PageItem id="text">{(words) => <p className="max-w-2xl text-sm text-muted-foreground">{words(t('onlinePayments.intro'))}</p>}</PageItem></PagePart>
        <PagePart id="methods">
          {gateways.isPending ? (
            <LoadingState rows={4} label={t('onlinePayments.loading')} />
          ) : gateways.error ? (
            <ErrorState error={gateways.error} onRetry={() => gateways.refetch()} />
          ) : offline.length === 0 ? (
            <EmptyState title={t('onlinePayments.empty')} />
          ) : (
            <>
              <div className="grid items-start gap-6 lg:grid-cols-2">
                {basic.map((g) => <GatewayCard key={g.code} gateway={g} currency={me.organization?.base_currency} />)}
              </div>
              {sendMoney.length > 0 && (
                <section aria-labelledby="send-money-heading" className="flex flex-col gap-4">
                  <div>
                    <PageItem id="send_heading">{(words) => <h2 id="send-money-heading" className="text-lg font-semibold">{words(t('onlinePayments.sendMoney.title'))}</h2>}</PageItem>
                    <PageItem id="send_intro">{(words) => <p className="max-w-3xl text-sm text-muted-foreground">{words(t('onlinePayments.sendMoney.intro'))}</p>}</PageItem>
                  </div>
                  <div className="grid items-start gap-6 lg:grid-cols-2">
                    {sendMoney.map((g) => <GatewayCard key={g.code} gateway={g} currency={me.organization?.base_currency} />)}
                  </div>
                </section>
              )}
            </>
          )}
        </PagePart>
      </div>
    </DirtyPartsContext.Provider>
  )
}
