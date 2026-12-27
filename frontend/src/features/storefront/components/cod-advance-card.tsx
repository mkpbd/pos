import { useId, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { AlertTriangleIcon, Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { CardHead } from '@/components/common/card-head'
import { FormField } from '@/components/common/form-field'
import { PageFields, PageItem } from '@/components/common/page-part'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { useSaveStorefrontSettingsMutation, type CodAdvanceAmount, type CodReviewMode, type StorefrontSettings } from '@/features/storefront/api'
import { codAdvanceChanges, toCodAdvanceDraft, validateCodAdvance, type CodAdvanceDraft } from '@/features/storefront/cod-advance'
import { fieldErrorMap } from '@/lib/forms'
import { useT } from '@/i18n/use-i18n'
import { useReportDirty } from '@/lib/dirty-parts'

const MODES: CodReviewMode[] = ['off', 'risky', 'all']

const AMOUNTS: CodAdvanceAmount[] = ['delivery', 'fixed']

/**
 * BD1c: "Advance delivery charge for cash on delivery". Instead of a confirmation call, the shopper
 * pays the delivery charge (or a fixed amount) by bKash / Nagad / Rocket Send Money; the rest is paid
 * on delivery. Needs at least one Send Money method switched on (`cod_advance_ready`).
 */
export function CodAdvanceCard({ settings, canManage }: { settings: StorefrontSettings; canManage: boolean }) {
  const id = useId()
  const t = useT()
  const can = useCan()
  const currency = useAuth().organization?.base_currency
  const save = useSaveStorefrontSettingsMutation()
  const [draft, setDraft] = useState<CodAdvanceDraft>(() => toCodAdvanceDraft(settings))
  const [errors, setErrors] = useState<ReturnType<typeof validateCodAdvance>>({})
  const set = (patch: Partial<CodAdvanceDraft>) => setDraft((d) => ({ ...d, ...patch }))
  const input = codAdvanceChanges(draft, settings)
  const dirty = Object.keys(input).length > 0
  useReportDirty('cod-advance', dirty)
  const ready = settings.cod_advance_ready ?? false
  const disabled = !canManage || save.isPending

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const found = validateCodAdvance(draft)
    setErrors(found)
    if (Object.keys(found).length > 0 || !dirty) return
    save.mutate(input, {
      onSuccess: (saved) => {
        setDraft(toCodAdvanceDraft(saved))
        toast.success(saved.cod_advance === 'off' || !saved.cod_advance ? t('storeAdmin.codAdvance.off') : t('storeAdmin.codAdvance.saved'))
      },
      onError: (error) => {
        const map = fieldErrorMap(error)
        setErrors({
          fixed: map.cod_advance_fixed ?? map.cod_advance_amount,
          hours: map.cod_advance_hold_hours,
          form: map.cod_advance ?? map.form,
        })
      },
    })
  }

  return (
    <Card data-testid="cod-advance-card">
      <CardHead title={t('storeAdmin.codAdvance.title')} description={t('storeAdmin.codAdvance.description')} />
      <CardContent>
        <PageFields as="form" noValidate onSubmit={submit} className="flex flex-col gap-4" aria-label={t('storeAdmin.codAdvance.form')}>
          {!ready && (
            <PageItem id="note">
              <p role="note" className="flex gap-2 rounded-md border border-warning/40 bg-warning/10 p-2 text-sm" data-testid="cod-advance-not-ready">
                <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
                <span>
                  {t('storeAdmin.codAdvance.notReady')}
                  {can('payment_gateways.manage') ? (
                    <>{t('storeAdmin.codAdvance.notReadyIn')}<Link to="/storefront/payments" className="font-medium underline underline-offset-4">{t('storeAdmin.codAdvance.paymentMethods')}</Link></>
                  ) : null}
                  {t('storeAdmin.codAdvance.notReadyEnd')}
                </span>
              </p>
            </PageItem>
          )}
          <PageItem id="cod_advance">
            {(words) => (
              <fieldset className="flex flex-col gap-2" disabled={disabled}>
                <legend className="mb-1.5 text-sm font-medium">{words(t('storeAdmin.codAdvance.ask'))}</legend>
                <div className="flex flex-wrap gap-4">
                  {MODES.map((m) => (
                    <label key={m} className="flex cursor-pointer items-center gap-2 text-sm">
                      <input type="radio" name={`${id}-mode`} className="size-4 accent-primary" checked={draft.mode === m} onChange={() => set({ mode: m })} />
                      {t(`storeAdmin.codAdvance.mode.${m}`)}
                    </label>
                  ))}
                </div>
                <p className="text-sm text-muted-foreground">{t(`storeAdmin.codAdvance.modeHint.${draft.mode}`)}</p>
              </fieldset>
            )}
          </PageItem>
          {draft.mode !== 'off' && (
            <>
              <PageItem id="cod_advance_amount">
                {(words) => (
                  <fieldset className="flex flex-col gap-2" disabled={disabled}>
                    <legend className="mb-1.5 text-sm font-medium">{words(t('storeAdmin.codAdvance.amount'))}</legend>
                    {AMOUNTS.map((a) => (
                      <label key={a} className="flex cursor-pointer items-center gap-2 text-sm">
                        <input type="radio" name={`${id}-amount`} className="size-4 accent-primary" checked={draft.amount === a} onChange={() => set({ amount: a })} />
                        {t(`storeAdmin.codAdvance.amount.${a}`)}
                      </label>
                    ))}
                    <p className="text-sm text-muted-foreground">
                      {draft.amount === 'delivery' ? t('storeAdmin.codAdvance.freeDelivery') : t('storeAdmin.codAdvance.neverMore')}
                    </p>
                  </fieldset>
                )}
              </PageItem>
              {draft.amount === 'fixed' && (
                <FormField name="cod_advance_fixed" label={`${t('storeAdmin.codAdvance.fixed')}${currency ? ` (${currency})` : ''}`} error={errors.fixed}>
                  <Input inputMode="decimal" className="w-40 font-mono" disabled={disabled} value={draft.fixed} onChange={(e) => set({ fixed: e.target.value })} />
                </FormField>
              )}
            </>
          )}
          <FormField name="cod_advance_hold_hours" label={t('storeAdmin.codAdvance.hours')} error={errors.hours} hint={t('storeAdmin.codAdvance.hoursHint')}>
            <Input inputMode="numeric" className="w-32" disabled={disabled} value={draft.hours} onChange={(e) => set({ hours: e.target.value })} />
          </FormField>
          {errors.form && <p role="alert" className="text-sm text-destructive">{errors.form}</p>}
          {canManage && (
            <PageItem id="save">
              {(words) => (
                <Button type="submit" variant="outline" className="self-start" disabled={!dirty || save.isPending}>
                  {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
                  {words(t('storeAdmin.codAdvance.save'))}
                </Button>
              )}
            </PageItem>
          )}
        </PageFields>
      </CardContent>
    </Card>
  )
}
