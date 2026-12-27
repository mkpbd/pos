import { useState, type FormEvent } from 'react'
import { KeyRoundIcon, Loader2Icon, ShieldCheckIcon, ShieldOffIcon } from 'lucide-react'
import { toast } from 'sonner'
import { FormField } from '@/components/common/form-field'
import { PageItem, PageItems } from '@/components/common/page-part'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { RecoveryCodesPanel } from '@/features/auth/components/recovery-codes-panel'
import { TwoFactorSetupFlow } from '@/features/auth/components/two-factor-setup-flow'
import { serverMessage } from '@/features/auth/two-factor'
import {
  useDisableTwoFactorMutation,
  useRefreshTwoFactor,
  useRegenerateRecoveryCodesMutation,
  useTwoFactorStatusQuery,
} from '@/features/auth/two-factor-api'
import { ApiError } from '@/lib/api/client'
import { errorMessage } from '@/i18n/api-errors'
import { useI18n } from '@/i18n/use-i18n'

type Open = 'setup' | 'codes' | 'disable' | null

/** Setup and new recovery codes must not be dismissed by a stray click while codes are on screen. */
const STICKY = {
  onInteractOutside: (event: Event) => event.preventDefault(),
  onEscapeKeyDown: (event: KeyboardEvent) => event.preventDefault(),
}

const DIALOG_CLASS = 'max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-md'

function FormAlert({ message }: { message?: string }) {
  return message ? (
    <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">{message}</p>
  ) : null
}

function SetupDialog({ onClose }: { onClose: () => void }) {
  const { t } = useI18n()
  const refresh = useRefreshTwoFactor()
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className={DIALOG_CLASS} showCloseButton={false} {...STICKY}>
        <DialogHeader>
          <DialogTitle>{t('profile.twoFactor.setupTitle')}</DialogTitle>
          <DialogDescription>{t('profile.twoFactor.setupText')}</DialogDescription>
        </DialogHeader>
        <TwoFactorSetupFlow
          doneLabel={t('common.done')}
          onCancel={onClose}
          onDone={() => {
            refresh()
            toast.success(t('profile.twoFactor.turnedOn'))
            onClose()
          }}
        />
      </DialogContent>
    </Dialog>
  )
}

function NewCodesDialog({ onClose }: { onClose: () => void }) {
  const { t } = useI18n()
  const regenerate = useRegenerateRecoveryCodesMutation()
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string>()
  const [formError, setFormError] = useState<string>()
  const [codes, setCodes] = useState<string[] | null>(null)

  const onSubmit = (event: FormEvent) => {
    event.preventDefault()
    setFormError(undefined)
    if (!password) {
      setError(t('auth.twoFactor.enterPassword'))
      return
    }
    setError(undefined)
    regenerate.mutate(
      { password },
      {
        onSuccess: ({ recovery_codes }) => setCodes(recovery_codes),
        onError: (e) => {
          if (e instanceof ApiError && (e.code === 'INVALID_PASSWORD' || e.code === 'VALIDATION_FAILED')) setError(serverMessage(e, 'password'))
          else setFormError(serverMessage(e))
        },
      },
    )
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className={DIALOG_CLASS} showCloseButton={codes === null} {...(codes ? STICKY : {})}>
        <DialogHeader>
          <DialogTitle>{t('profile.twoFactor.newCodes')}</DialogTitle>
          <DialogDescription>{codes ? t('profile.twoFactor.codesOld') : t('profile.twoFactor.codesWarning')}</DialogDescription>
        </DialogHeader>
        {codes ? (
          <RecoveryCodesPanel codes={codes} doneLabel={t('common.done')} onDone={onClose} />
        ) : (
          <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
            <FormAlert message={formError} />
            <FormField label={t('auth.field.password')} error={error}>
              <Input type="password" autoComplete="current-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />
            </FormField>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={regenerate.isPending}>
                {regenerate.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
                {t('profile.twoFactor.makeCodes')}
              </Button>
              <Button type="button" variant="outline" onClick={onClose}>{t('common.cancel')}</Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}

function DisableDialog({ onClose }: { onClose: () => void }) {
  const { t } = useI18n()
  const disable = useDisableTwoFactorMutation()
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [errors, setErrors] = useState<{ password?: string; code?: string; form?: string }>({})

  const onSubmit = (event: FormEvent) => {
    event.preventDefault()
    const next = { password: password ? undefined : t('auth.twoFactor.enterPassword'), code: code.trim() ? undefined : t('profile.twoFactor.enterCode') }
    setErrors(next)
    if (next.password || next.code) return
    disable.mutate(
      { password, code: code.trim().toLowerCase() },
      {
        onSuccess: () => {
          toast.success(t('profile.twoFactor.turnedOff'))
          onClose()
        },
        onError: (e) => {
          if (e instanceof ApiError && e.code === 'INVALID_PASSWORD') setErrors({ password: errorMessage(e) })
          else if (e instanceof ApiError && e.code === 'INVALID_TWO_FACTOR_CODE') setErrors({ code: errorMessage(e) })
          else if (e instanceof ApiError && e.code === 'VALIDATION_FAILED') setErrors({ password: e.fieldErrors.password?.[0], code: e.fieldErrors.code?.[0], form: e.fieldErrors.password || e.fieldErrors.code ? undefined : errorMessage(e) })
          else setErrors({ form: serverMessage(e) })
        },
      },
    )
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className={DIALOG_CLASS}>
        <DialogHeader>
          <DialogTitle>{t('profile.twoFactor.offTitle')}</DialogTitle>
          <DialogDescription>{t('profile.twoFactor.offText')}</DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
          <FormAlert message={errors.form} />
          <FormField label={t('auth.field.password')} error={errors.password}>
            <Input type="password" autoComplete="current-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />
          </FormField>
          <FormField label={t('profile.twoFactor.codeLabel')} error={errors.code} hint={t('profile.twoFactor.codeHint')}>
            <Input autoComplete="one-time-code" autoCapitalize="none" spellCheck={false} className="font-mono" value={code} onChange={(e) => setCode(e.target.value)} />
          </FormField>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant="destructive" disabled={disable.isPending}>
              {disable.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
              {t('profile.twoFactor.turnOff')}
            </Button>
            <Button type="button" variant="outline" onClick={onClose}>{t('common.cancel')}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Profile → "Two-factor sign-in" (G1a): status, set up, new recovery codes, turn off. */
export function TwoFactorCard() {
  const { t, date } = useI18n()
  const { data, error, isPending, refetch } = useTwoFactorStatusQuery()
  const [open, setOpen] = useState<Open>(null)
  const close = () => setOpen(null)

  return (
    <Card>
      <CardHeader>
        <PageItem id="heading">
          {(words) => (
            <CardTitle className="flex flex-wrap items-center gap-2">
              {words(t('profile.twoFactor.title'))}
              {data && (data.enabled ? <Badge variant="success">{t('profile.twoFactor.on')}</Badge> : <Badge variant="outline">{t('profile.twoFactor.off')}</Badge>)}
            </CardTitle>
          )}
        </PageItem>
        <PageItem id="intro">{(words) => <CardDescription>{words(t('profile.twoFactor.description'))}</CardDescription>}</PageItem>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {isPending ? (
          <LoadingState rows={2} label={t('profile.twoFactor.loading')} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : data.enabled ? (
          <>
            <div className="flex flex-col gap-1 text-sm">
              <p className="flex items-center gap-2">
                <ShieldCheckIcon className="size-4 shrink-0 text-success" aria-hidden />
                {data.confirmed_at ? t('profile.twoFactor.onSince', { date: date(data.confirmed_at) }) : t('profile.twoFactor.onShort')}
              </p>
              {data.recovery_codes_left !== null && (
                <p className={data.recovery_codes_left <= 3 ? 'text-warning-soft-foreground' : 'text-muted-foreground'}>
                  {t('profile.twoFactor.codesLeft', { count: data.recovery_codes_left })}
                  {data.recovery_codes_left <= 3 && ` ${t('profile.twoFactor.makeSoon')}`}
                </p>
              )}
              {data.required && <p className="text-muted-foreground">{t('profile.twoFactor.requiredNote')}</p>}
            </div>
            <PageItems className="flex flex-wrap gap-2">
              <PageItem id="new_codes">
                {(words) => (
                  <Button variant="outline" onClick={() => setOpen('codes')}>
                    <KeyRoundIcon data-icon="inline-start" /> {words(t('profile.twoFactor.newCodes'))}
                  </Button>
                )}
              </PageItem>
              {!data.required && (
                <PageItem id="turn_off">
                  {(words) => (
                    <Button variant="outline" onClick={() => setOpen('disable')}>
                      <ShieldOffIcon data-icon="inline-start" /> {words(t('profile.twoFactor.turnOff'))}
                    </Button>
                  )}
                </PageItem>
              )}
            </PageItems>
          </>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">
              {data.required ? t('profile.twoFactor.requiredOff') : t('profile.twoFactor.protects')}
            </p>
            <PageItem id="set_up">
              {(words) => (
                <Button className="self-start" onClick={() => setOpen('setup')}>
                  <ShieldCheckIcon data-icon="inline-start" /> {words(t('profile.twoFactor.setUp'))}
                </Button>
              )}
            </PageItem>
          </>
        )}
      </CardContent>
      {open === 'setup' && <SetupDialog onClose={close} />}
      {open === 'codes' && <NewCodesDialog onClose={close} />}
      {open === 'disable' && <DisableDialog onClose={close} />}
    </Card>
  )
}
