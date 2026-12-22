import { useId, useRef, useState, type FormEvent } from 'react'
import { CopyIcon, ExternalLinkIcon, Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { FormField } from '@/components/common/form-field'
import { UnsavedGuard } from '@/components/common/unsaved-guard'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { copyText } from '@/features/marketing/clipboard'
import { useSaveSocialSettingsMutation, type SocialMode, type SocialSettings, type SocialSettingsInput } from '@/features/marketing/social-api'
import type { AdminMessageKey } from '@/i18n/types'
import { useT } from '@/i18n/use-i18n'
import { fieldErrorMap } from '@/lib/forms'

const MODES: { value: SocialMode; label: AdminMessageKey; hint: AdminMessageKey }[] = [
  { value: 'sandbox', label: 'marketing.metaApp.mode.sandbox', hint: 'marketing.metaApp.mode.sandbox.hint' },
  { value: 'live', label: 'marketing.metaApp.mode.live', hint: 'marketing.metaApp.mode.live.hint' },
]

type Errors = Partial<Record<'mode' | 'meta_app_id' | 'meta_app_secret' | 'graph_version' | 'form', string>>

/**
 * Social → Meta app (social.manage): practice or live mode, the Meta app id, the write-only app
 * secret and the Graph API version. Changing the mode disconnects the account, so it asks first.
 */
export function MetaAppCard({ settings, connectedPage }: { settings: SocialSettings; connectedPage: string | null }) {
  const id = useId()
  const t = useT()
  const save = useSaveSocialSettingsMutation()
  const [mode, setMode] = useState<SocialMode>(settings.mode)
  const [appId, setAppId] = useState(settings.meta_app_id ?? '')
  const [secret, setSecret] = useState('')
  const [version, setVersion] = useState(settings.graph_version)
  const [errors, setErrors] = useState<Errors>({})
  const [confirming, setConfirming] = useState(false)

  const modeChanged = mode !== settings.mode
  const dirty = modeChanged || appId.trim() !== (settings.meta_app_id ?? '') || secret.trim() !== '' || version.trim() !== settings.graph_version
  // UX-MK-02: the only form on the social page, so it owns the page's leave guard.
  const leavingRef = useRef(false)

  const check = (): Errors => {
    const found: Errors = {}
    const app = appId.trim()
    if (app !== '' && !/^\d{5,20}$/.test(app)) found.meta_app_id = t('marketing.metaApp.appIdInvalid')
    if (!/^v\d{1,2}\.\d$/.test(version.trim())) found.graph_version = t('marketing.metaApp.versionInvalid')
    if (mode === 'live') {
      if (app === '') found.meta_app_id = t('marketing.metaApp.liveNeedsId')
      if (secret.trim() === '' && !settings.secret_set) found.meta_app_secret = t('marketing.metaApp.liveNeedsSecret')
    }
    return found
  }

  const send = () => {
    const input: SocialSettingsInput = {}
    if (modeChanged) input.mode = mode
    if (appId.trim() !== (settings.meta_app_id ?? '')) input.meta_app_id = appId.trim() || null
    if (secret.trim() !== '') input.meta_app_secret = secret.trim()
    if (version.trim() !== settings.graph_version) input.graph_version = version.trim()
    save.mutate(input, {
      onSuccess: (saved) => {
        setSecret('')
        setErrors({})
        toast.success(
          !modeChanged ? t('marketing.metaApp.saved') : saved.mode === 'live' ? t('marketing.metaApp.liveOn') : t('marketing.metaApp.practiceOn'),
        )
      },
      onError: (error) => {
        const map = fieldErrorMap(error)
        setErrors({ mode: map.mode, meta_app_id: map.meta_app_id, meta_app_secret: map.meta_app_secret, graph_version: map.graph_version, form: map.form })
      },
      onSettled: () => setConfirming(false),
    })
  }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    const found = check()
    setErrors(found)
    if (Object.keys(found).length > 0) return
    if (modeChanged && connectedPage) setConfirming(true)
    else send()
  }

  return (
    <Card>
      <UnsavedGuard when={dirty} leavingRef={leavingRef} />
      <CardHeader>
        <CardTitle>
          <h2>{t('marketing.metaApp.title')}</h2>
        </CardTitle>
        <CardDescription>
          {t('marketing.metaApp.description')}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form noValidate onSubmit={onSubmit} aria-label={t('marketing.metaApp.form')} className="flex flex-col gap-5">
          <fieldset className="flex flex-col gap-3" aria-describedby={errors.mode ? `${id}-mode-error` : undefined}>
            <legend className="mb-1 text-sm font-medium">{t('marketing.metaApp.mode')}</legend>
            {MODES.map((m) => (
              <div key={m.value} className="flex items-start gap-2">
                <input
                  type="radio"
                  name={`${id}-mode`}
                  id={`${id}-mode-${m.value}`}
                  value={m.value}
                  checked={mode === m.value}
                  onChange={() => setMode(m.value)}
                  aria-describedby={`${id}-mode-${m.value}-hint`}
                  className="mt-0.5 size-4 accent-primary"
                />
                <div className="flex flex-col">
                  <Label htmlFor={`${id}-mode-${m.value}`}>{t(m.label)}</Label>
                  <span id={`${id}-mode-${m.value}-hint`} className="text-sm text-muted-foreground">{t(m.hint)}</span>
                </div>
              </div>
            ))}
            {errors.mode && <p id={`${id}-mode-error`} className="text-sm text-destructive">{errors.mode}</p>}
          </fieldset>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label={t('marketing.metaApp.appId')} error={errors.meta_app_id} hint={t('marketing.metaApp.appIdHint')}>
              <Input inputMode="numeric" autoComplete="off" spellCheck={false} maxLength={20} value={appId} onChange={(e) => setAppId(e.target.value)} />
            </FormField>
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center gap-2">
                <Label htmlFor={`${id}-secret`}>{t('marketing.metaApp.secret')}</Label>
                {settings.secret_set && <Badge variant="success">{t('marketing.saved')}</Badge>}
              </div>
              <Input
                id={`${id}-secret`}
                type="password"
                autoComplete="new-password"
                spellCheck={false}
                placeholder={settings.secret_set ? t('marketing.metaApp.secretReplace') : t('marketing.metaApp.secretPaste')}
                value={secret}
                aria-invalid={errors.meta_app_secret ? true : undefined}
                aria-describedby={`${id}-secret-help`}
                onChange={(e) => setSecret(e.target.value)}
              />
              <p id={`${id}-secret-help`} className={errors.meta_app_secret ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}>
                {errors.meta_app_secret ?? t('marketing.metaApp.secretHelp')}
              </p>
            </div>
          </div>

          <details className="rounded-md border px-3 py-2 text-sm">
            <summary className="cursor-pointer font-medium">{t('marketing.metaApp.advanced')}</summary>
            <div className="mt-3 max-w-48">
              <FormField label={t('marketing.metaApp.version')} error={errors.graph_version} hint={t('marketing.metaApp.versionHint')}>
                <Input spellCheck={false} maxLength={6} value={version} onChange={(e) => setVersion(e.target.value)} />
              </FormField>
            </div>
          </details>

          <details className="rounded-md border px-3 py-2 text-sm">
            <summary className="cursor-pointer font-medium">{t('marketing.metaApp.how')}</summary>
            <ol className="mt-3 flex list-decimal flex-col gap-1.5 pl-5">
              <li>
                {t('marketing.metaApp.step1Before')}{' '}
                <a href="https://developers.facebook.com/apps" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary underline-offset-4 hover:underline">
                  Meta for Developers <ExternalLinkIcon className="size-3.5" aria-hidden />
                  <span className="sr-only">{t('marketing.opensNewTab')}</span>
                </a>{' '}
                {t('marketing.metaApp.step1After')}
              </li>
              <li>{t('marketing.metaApp.step2')}</li>
              <li>{t('marketing.metaApp.step3')}</li>
              <li>
                {t('marketing.metaApp.step4')}
                {settings.redirect_uri ? (
                  <span className="mt-1 flex flex-wrap items-center gap-2">
                    <code className="rounded bg-muted px-1.5 py-0.5 text-xs break-all" data-testid="social-redirect-uri">{settings.redirect_uri}</code>
                    <Button type="button" variant="ghost" size="sm" onClick={() => void copyText(settings.redirect_uri ?? '', t('marketing.metaApp.addressCopied'))}>
                      <CopyIcon data-icon="inline-start" /> {t('marketing.copy')}
                    </Button>
                  </span>
                ) : null}
              </li>
              <li>{t('marketing.metaApp.step5')}</li>
              <li>{t('marketing.metaApp.step6')}</li>
            </ol>
            <p className="mt-2 text-muted-foreground">
              {t('marketing.metaApp.note')}
            </p>
          </details>

          {errors.form && <p role="alert" className="text-sm text-destructive">{errors.form}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={!dirty || save.isPending}
              onClick={() => {
                setMode(settings.mode)
                setAppId(settings.meta_app_id ?? '')
                setSecret('')
                setVersion(settings.graph_version)
                setErrors({})
              }}
            >
              {t('marketing.discard')}
            </Button>
            <Button type="submit" disabled={!dirty || save.isPending}>
              {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
              {t('marketing.metaApp.save')}
            </Button>
          </div>
        </form>
      </CardContent>

      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={mode === 'live' ? t('marketing.metaApp.toLive.title') : t('marketing.metaApp.toPractice.title')}
        description={t(mode === 'live' ? 'marketing.metaApp.toLive.description' : 'marketing.metaApp.toPractice.description', { page: connectedPage ?? t('marketing.metaApp.connectedPage') })}
        confirmLabel={mode === 'live' ? t('marketing.metaApp.toLive.confirm') : t('marketing.metaApp.toPractice.confirm')}
        destructive={false}
        pending={save.isPending}
        onConfirm={send}
      />
    </Card>
  )
}
