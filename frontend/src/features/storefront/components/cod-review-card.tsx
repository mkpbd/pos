import { useId, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { FormField } from '@/components/common/form-field'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { useCan } from '@/features/auth/use-auth'
import { useSaveStorefrontSettingsMutation, type CodReviewMode, type StorefrontSettings } from '@/features/storefront/api'
import { fieldErrorMap } from '@/lib/forms'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'
import { useReportDirty } from '@/lib/dirty-parts'

const MODES: CodReviewMode[] = ['off', 'risky', 'all']

/** Whole percent 0–100, or null. */
function parsePercent(value: string): number | null {
  const v = value.trim()
  if (!/^\d{1,3}$/.test(v)) return null
  const n = Number(v)
  return n <= 100 ? n : null
}

function MinRateForm({ settings, canManage }: { settings: StorefrontSettings; canManage: boolean }) {
  const t = useT()
  const save = useSaveStorefrontSettingsMutation()
  const current = String(settings.cod_review_min_success_rate ?? 70)
  const [value, setValue] = useState(current)
  useReportDirty('cod-review-rate', value.trim() !== current)
  const [error, setError] = useState<string | null>(null)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const rate = parsePercent(value)
    if (rate === null) {
      setError(t('storeAdmin.codReview.rateCheck'))
      return
    }
    setError(null)
    save.mutate(
      { cod_review_min_success_rate: rate },
      {
        onSuccess: (s) => toast.success(t('storeAdmin.codReview.rateSaved', { rate: s.cod_review_min_success_rate ?? rate })),
        onError: (err) => setError(fieldErrorMap(err).cod_review_min_success_rate ?? errorMessage(err)),
      },
    )
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-wrap items-end gap-3">
      <FormField label={t('storeAdmin.codReview.rate')} error={error ?? undefined} hint={t('storeAdmin.codReview.rateHint')} className="w-64">
        <Input inputMode="numeric" value={value} disabled={!canManage} onChange={(e) => setValue(e.target.value)} />
      </FormField>
      {canManage && (
        <Button type="submit" variant="outline" disabled={save.isPending || value.trim() === current}>
          {t('storeAdmin.codReview.saveRate')}
        </Button>
      )}
    </form>
  )
}

/** BD1b: which cash-on-delivery orders wait for a confirmation call before they can be processed. */
export function CodReviewCard({ settings, canManage }: { settings: StorefrontSettings; canManage: boolean }) {
  const id = useId()
  const t = useT()
  const can = useCan()
  const save = useSaveStorefrontSettingsMutation()
  const [error, setError] = useState<string | null>(null)
  const mode = settings.cod_review ?? 'off'
  const newNumbers = settings.cod_review_new_numbers ?? false

  const change = (input: { cod_review: CodReviewMode } | { cod_review_new_numbers: boolean }) => {
    setError(null)
    save.mutate(input, {
      onSuccess: () => toast.success(t('storeAdmin.codReview.saved')),
      onError: (e) => {
        const map = fieldErrorMap(e)
        setError(map.cod_review ?? map.cod_review_new_numbers ?? map.form ?? errorMessage(e))
      },
    })
  }

  return (
    <Card data-testid="cod-review-card">
      <CardHeader>
        <CardTitle>{t('storeAdmin.codReview.title')}</CardTitle>
        <CardDescription>
          {t('storeAdmin.codReview.description')}{' '}
          {can('web_orders.view') ? <Link to="/web-orders?status=pending_confirmation" className="text-primary underline-offset-4 hover:underline">{t('storeAdmin.codReview.webOrders')}</Link> : t('storeAdmin.codReview.webOrders')}
          {t('storeAdmin.codReview.descriptionEnd')}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-mode`}>{t('storeAdmin.codReview.hold')}</Label>
          <Select value={mode} onValueChange={(v) => change({ cod_review: v as CodReviewMode })} disabled={!canManage || save.isPending}>
            <SelectTrigger id={`${id}-mode`} className="w-full sm:w-64" aria-describedby={`${id}-mode-hint`}><SelectValue /></SelectTrigger>
            <SelectContent>
              {MODES.map((m) => <SelectItem key={m} value={m}>{t(`storeAdmin.codAdvance.mode.${m}`)}</SelectItem>)}
            </SelectContent>
          </Select>
          <p id={`${id}-mode-hint`} className="text-sm text-muted-foreground">{t(`storeAdmin.codReview.modeHint.${mode}`)}</p>
        </div>
        {mode === 'risky' && (
          <>
            {/* Keyed by the saved value, so the field resets when the setting changes. */}
            <MinRateForm key={settings.cod_review_min_success_rate ?? 70} settings={settings} canManage={canManage} />
            <div className="flex items-start gap-2">
              <Switch id={`${id}-new`} checked={newNumbers} disabled={!canManage || save.isPending} onCheckedChange={(on) => change({ cod_review_new_numbers: on })} aria-describedby={`${id}-new-hint`} />
              <div className="flex flex-col gap-0.5">
                <Label htmlFor={`${id}-new`}>{t('storeAdmin.codReview.newNumbers')}</Label>
                <p id={`${id}-new-hint`} className="text-sm text-muted-foreground">{t('storeAdmin.codReview.newNumbersHint')}</p>
              </div>
            </div>
          </>
        )}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      </CardContent>
    </Card>
  )
}
