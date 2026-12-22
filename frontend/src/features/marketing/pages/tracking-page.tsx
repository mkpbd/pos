import { useId, useRef, useState, type FormEvent } from 'react'
import { AlertTriangleIcon, Loader2Icon, SendIcon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { FormField } from '@/components/common/form-field'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { UnsavedGuard } from '@/components/common/unsaved-guard'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { MarketingHeader } from '@/features/marketing/components/marketing-header'
import { useSaveTrackingSettingsMutation, useSendTrackingTestMutation, useTrackingSettingsQuery, type TrackingSettings, type TrackingTestResult } from '@/features/marketing/tracking-api'
import { CODE_MAX, TEST_EVENT_CODE_MAX, toTrackingDraft, trackingChanges, trackingServerErrors, validateTracking, type TrackingDraft, type TrackingErrors } from '@/features/marketing/tracking'
import { formatDateTime } from '@/features/web-orders/orders'
import { ApiError } from '@/lib/api/client'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'
import { fieldErrorMap } from '@/lib/forms'

/** Meta → Send test event: one PageView server event with the saved test event code (Events Manager → Test events). */
function TestEventPanel({ settings, canManage, dirty }: { settings: TrackingSettings; canManage: boolean; dirty: boolean }) {
  const t = useT()
  const send = useSendTrackingTestMutation()
  const [result, setResult] = useState<TrackingTestResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const ready = !!settings.meta_pixel_id && settings.meta_capi_token_set && !!settings.meta_test_event_code

  const run = () => {
    setResult(null)
    setError(null)
    send.mutate(undefined, {
      onSuccess: setResult,
      onError: (e) => {
        if (e instanceof ApiError && e.code === 'VALIDATION_FAILED') setError(Object.values(e.fieldErrors)[0]?.[0] ?? errorMessage(e))
        else if (e instanceof ApiError && e.status === 429) setError(t('marketing.tracking.tooManyTests'))
        else setError(errorMessage(e))
      },
    })
  }

  return (
    <div className="flex flex-col gap-2 rounded-md border p-3" data-testid="capi-test">
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" onClick={run} disabled={!canManage || !ready || send.isPending}>
          {send.isPending ? <Loader2Icon data-icon="inline-start" className="animate-spin" /> : <SendIcon data-icon="inline-start" />} {t('marketing.tracking.sendTest')}
        </Button>
        <span className="text-sm text-muted-foreground">
          {!ready ? t('marketing.tracking.testNotReady') : dirty ? t('marketing.tracking.testDirty') : t('marketing.tracking.testWhere')}
        </span>
      </div>
      {result && (
        <p role="status" className={result.status === 'sent' ? 'text-sm text-success-soft-foreground' : 'text-sm text-destructive'} data-testid="capi-test-result">
          {result.status === 'sent' ? t('marketing.tracking.testSent') : t('marketing.tracking.testRefused', { error: result.error ?? t('marketing.tracking.unknownError') })}
        </p>
      )}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
  )
}

function LastSent({ settings }: { settings: TrackingSettings }) {
  const t = useT()
  const timeZone = useAuth().organization?.timezone
  if (!settings.capi_last_status) return <p className="text-sm text-muted-foreground" data-testid="capi-last">{t('marketing.tracking.noEvents')}</p>
  return (
    <p className="flex flex-wrap items-center gap-2 text-sm" data-testid="capi-last">
      <span className="text-muted-foreground">{t('marketing.tracking.lastEvent')}</span>
      <Badge variant={settings.capi_last_status === 'sent' ? 'success' : 'destructive'}>{settings.capi_last_status === 'sent' ? t('marketing.tracking.sent') : t('marketing.tracking.failed')}</Badge>
      {settings.capi_last_sent_at && <span>{formatDateTime(settings.capi_last_sent_at, timeZone)}</span>}
      {settings.capi_last_status === 'failed' && settings.capi_last_error && <span className="text-destructive">{settings.capi_last_error}</span>}
    </p>
  )
}

function TrackingForm({ settings, canManage }: { settings: TrackingSettings; canManage: boolean }) {
  const id = useId()
  const t = useT()
  const save = useSaveTrackingSettingsMutation()
  const [draft, setDraft] = useState<TrackingDraft>(() => toTrackingDraft(settings))
  const [token, setToken] = useState('')
  const [errors, setErrors] = useState<TrackingErrors>({})
  const [removing, setRemoving] = useState(false)
  const set = <K extends keyof TrackingDraft>(key: K, value: TrackingDraft[K]) => setDraft((d) => ({ ...d, [key]: value }))
  const input = trackingChanges(draft, settings, token)
  const dirty = Object.keys(input).length > 0
  const readOnly = !canManage
  const codeReadOnly = readOnly || !settings.can_edit_code
  // UX-MK-02: typed IDs, token or code are asked about before leaving.
  const leavingRef = useRef(false)

  const onError = (error: unknown) => setErrors(trackingServerErrors(fieldErrorMap(error)))

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const found = validateTracking(draft, settings, token)
    setErrors(found)
    if (Object.keys(found).length > 0 || !dirty) return
    save.mutate(input, {
      onSuccess: (saved) => {
        setToken('')
        setDraft(toTrackingDraft(saved))
        toast.success(t('marketing.tracking.saved'))
      },
      onError,
    })
  }

  const removeToken = () =>
    save.mutate(
      { meta_capi_token: null },
      {
        onSuccess: (saved) => {
          set('meta_capi_enabled', saved.meta_capi_enabled)
          toast.success(t('marketing.tracking.tokenRemoved'))
        },
        onError,
        onSettled: () => setRemoving(false),
      },
    )

  return (
    <>
      <UnsavedGuard when={!readOnly && dirty} leavingRef={leavingRef} />
      <form noValidate onSubmit={submit} className="flex flex-col gap-6" aria-label={t('marketing.tracking.form')}>
        <Card>
          <CardHeader>
            <CardTitle><h2>{t('marketing.tracking.meta.title')}</h2></CardTitle>
            <CardDescription>{t('marketing.tracking.meta.description')}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <FormField label={t('marketing.tracking.pixelId')} error={errors.meta_pixel_id} hint={t('marketing.tracking.pixelIdHint')}>
              <Input inputMode="numeric" spellCheck={false} autoComplete="off" className="w-full font-mono sm:w-72" maxLength={20} disabled={readOnly} value={draft.meta_pixel_id} onChange={(e) => set('meta_pixel_id', e.target.value)} />
            </FormField>
            <div className="flex items-start gap-2">
              <Switch id={`${id}-capi`} checked={draft.meta_capi_enabled} disabled={readOnly} onCheckedChange={(on) => set('meta_capi_enabled', on)} aria-describedby={`${id}-capi-hint`} />
              <div className="flex flex-col gap-0.5">
                <Label htmlFor={`${id}-capi`}>{t('marketing.tracking.capi')}</Label>
                <p id={`${id}-capi-hint`} className={errors.meta_capi_enabled ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}>
                  {errors.meta_capi_enabled ?? t('marketing.tracking.capiHint')}
                </p>
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <Label htmlFor={`${id}-token`}>{t('marketing.tracking.token')}</Label>
                {settings.meta_capi_token_set && <Badge variant="success">{t('marketing.saved')}</Badge>}
                {settings.meta_capi_token_set && canManage && (
                  <Button type="button" variant="ghost" size="sm" className="ml-auto" onClick={() => setRemoving(true)}>{t('marketing.remove')}</Button>
                )}
              </div>
              <Input
                id={`${id}-token`}
                type="password"
                autoComplete="new-password"
                spellCheck={false}
                disabled={readOnly}
                placeholder={settings.meta_capi_token_set ? t('marketing.tracking.tokenSavedPlaceholder') : t('marketing.tracking.tokenPlaceholder')}
                value={token}
                aria-invalid={errors.meta_capi_token ? true : undefined}
                aria-describedby={`${id}-token-help`}
                onChange={(e) => setToken(e.target.value)}
              />
              <p id={`${id}-token-help`} className={errors.meta_capi_token ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}>
                {errors.meta_capi_token ?? t('marketing.tracking.tokenHelp')}
              </p>
            </div>
            <FormField label={t('marketing.tracking.testCode')} error={errors.meta_test_event_code} hint={t('marketing.tracking.testCodeHint')}>
              <Input spellCheck={false} autoComplete="off" className="w-full font-mono sm:w-56" maxLength={TEST_EVENT_CODE_MAX} disabled={readOnly} value={draft.meta_test_event_code} onChange={(e) => set('meta_test_event_code', e.target.value)} />
            </FormField>
            <TestEventPanel settings={settings} canManage={canManage} dirty={dirty} />
            <LastSent settings={settings} />
          </CardContent>
        </Card>

        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle><h2>Google Analytics 4</h2></CardTitle>
              <CardDescription>{t('marketing.tracking.ga4.description')}</CardDescription>
            </CardHeader>
            <CardContent>
              <FormField label={t('marketing.tracking.ga4.id')} error={errors.ga4_measurement_id} hint={t('marketing.tracking.ga4.idHint')}>
                <Input spellCheck={false} autoComplete="off" className="w-full font-mono sm:w-56" maxLength={22} placeholder="G-XXXXXXXXXX" disabled={readOnly} value={draft.ga4_measurement_id} onChange={(e) => set('ga4_measurement_id', e.target.value)} />
              </FormField>
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle><h2>{t('marketing.tracking.tiktok.title')}</h2></CardTitle>
              <CardDescription>{t('marketing.tracking.tiktok.description')}</CardDescription>
            </CardHeader>
            <CardContent>
              <FormField label={t('marketing.tracking.tiktok.id')} error={errors.tiktok_pixel_id} hint={t('marketing.tracking.tiktok.idHint')}>
                <Input spellCheck={false} autoComplete="off" className="w-full font-mono sm:w-72" maxLength={30} disabled={readOnly} value={draft.tiktok_pixel_id} onChange={(e) => set('tiktok_pixel_id', e.target.value)} />
              </FormField>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle><h2>{t('marketing.tracking.code.title')}</h2></CardTitle>
            <CardDescription>{t('marketing.tracking.code.description')}</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <p role="note" className="flex gap-2 rounded-md border border-warning/40 bg-warning/10 p-2 text-sm">
              <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
              <span>{t('marketing.tracking.code.warning')}</span>
            </p>
            {!settings.can_edit_code && (
              <p className="text-sm text-muted-foreground" data-testid="code-read-only">{t('marketing.tracking.code.readOnly')}</p>
            )}
            <FormField label={t('marketing.tracking.code.head')} error={errors.head_code} hint={t('marketing.tracking.code.headHint', { max: CODE_MAX.toLocaleString('en') })}>
              <Textarea rows={6} spellCheck={false} className="font-mono text-xs" maxLength={CODE_MAX} readOnly={codeReadOnly} value={draft.head_code} onChange={(e) => set('head_code', e.target.value)} />
            </FormField>
            <FormField label={t('marketing.tracking.code.body')} error={errors.body_code} hint={t('marketing.tracking.code.bodyHint')}>
              <Textarea rows={6} spellCheck={false} className="font-mono text-xs" maxLength={CODE_MAX} readOnly={codeReadOnly} value={draft.body_code} onChange={(e) => set('body_code', e.target.value)} />
            </FormField>
          </CardContent>
        </Card>

        {errors.form && <p role="alert" className="text-sm text-destructive">{errors.form}</p>}
        {canManage && (
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={!dirty || save.isPending}
              onClick={() => {
                setDraft(toTrackingDraft(settings))
                setToken('')
                setErrors({})
              }}
            >
              {t('marketing.discard')}
            </Button>
            <Button type="submit" disabled={!dirty || save.isPending}>
              {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
              {t('marketing.tracking.save')}
            </Button>
          </div>
        )}
      </form>

      <ConfirmDialog
        open={removing}
        onOpenChange={setRemoving}
        title={t('marketing.tracking.removeToken.title')}
        description={t('marketing.tracking.removeToken.description')}
        confirmLabel={t('marketing.tracking.removeToken.confirm')}
        pending={save.isPending}
        onConfirm={removeToken}
      />
    </>
  )
}

/** /marketing/tracking — ad pixels (Meta, GA4, TikTok), the Meta Conversions API and pasted tracking code for the shop. */
export function TrackingPage() {
  const t = useT()
  const canManage = useCan()('marketing.manage')
  const settings = useTrackingSettingsQuery()

  return (
    <div className="flex flex-col gap-6">
      <MarketingHeader />
      <p className="-mt-2 max-w-3xl text-sm text-muted-foreground">
        {t('marketing.tracking.intro')}
        {!canManage && ` ${t('marketing.tracking.viewOnly')}`}
      </p>
      {settings.isPending ? (
        <LoadingState rows={6} label={t('marketing.tracking.loading')} />
      ) : settings.error ? (
        <ErrorState error={settings.error} onRetry={() => void settings.refetch()} />
      ) : (
        <TrackingForm settings={settings.data} canManage={canManage} />
      )}
    </div>
  )
}
