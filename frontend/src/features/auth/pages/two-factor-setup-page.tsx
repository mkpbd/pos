import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { LogOutIcon, ShieldCheckIcon } from 'lucide-react'
import { toast } from 'sonner'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { Button } from '@/components/ui/button'
import { authKeys, useLogoutMutation } from '@/features/auth/api'
import { AuthLayout } from '@/features/auth/components/auth-layout'
import { TwoFactorSetupFlow } from '@/features/auth/components/two-factor-setup-flow'
import { safeRedirect } from '@/features/auth/redirect'
import { useTwoFactorStatusQuery } from '@/features/auth/two-factor-api'
import { useAuth } from '@/features/auth/use-auth'
import { useT } from '@/i18n/use-i18n'

/**
 * /two-factor/setup (G1a) — full screen, outside the admin shell. The only screen open while the
 * organization requires two-factor sign-in and it is off (RequireAuth sends the user here).
 */
export function TwoFactorSetupPage() {
  const me = useAuth()
  const t = useT()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const queryClient = useQueryClient()
  const status = useTwoFactorStatusQuery()
  const logout = useLogoutMutation()
  // Once the flow is showing it stays: confirming turns two-factor on (the status refetches as
  // enabled) while the recovery codes still have to be shown.
  const [flowShown, setFlowShown] = useState(false)
  if (status.data && !status.data.enabled && !flowShown) setFlowShown(true)

  const signOut = () =>
    logout.mutate(undefined, {
      onSettled: () => navigate('/login', { replace: true }),
      onError: () => toast.error(t('shell.user.signOutFailed')),
    })

  const continueToApp = async () => {
    // The fresh session summary (setup no longer required) must be in place before leaving, or the
    // gate would send the user straight back here.
    await queryClient.invalidateQueries({ queryKey: authKeys.me })
    navigate(safeRedirect(params.get('redirect')), { replace: true })
  }

  const required = status.data?.required ?? me.two_factor?.required ?? false
  const organization = me.organization?.name ?? t('auth.setup.yourOrganization')

  return (
    <AuthLayout
      title={t('auth.setup.title')}
      description={required ? t('auth.setup.required', { organization }) : t('auth.setup.optional')}
      languageSwitch={false}
      actions={
        <Button variant="ghost" size="sm" onClick={signOut} disabled={logout.isPending}>
          <LogOutIcon data-icon="inline-start" /> {t('shell.user.signOut')}
        </Button>
      }
    >
      {status.isPending ? (
        <LoadingState rows={3} label={t('auth.setup.loading')} />
      ) : status.error ? (
        <ErrorState error={status.error} onRetry={() => status.refetch()} />
      ) : status.data.enabled && !flowShown ? (
        <AlreadyOn onContinue={() => void continueToApp()} />
      ) : (
        <TwoFactorSetupFlow doneLabel={t('auth.setup.continue')} onDone={() => void continueToApp()} />
      )}
    </AuthLayout>
  )
}

function AlreadyOn({ onContinue }: { onContinue: () => void }) {
  const t = useT()
  return (
    <div className="flex flex-col items-start gap-3">
      <p className="flex items-center gap-2 text-sm">
        <ShieldCheckIcon className="size-4 text-success" aria-hidden /> {t('auth.setup.alreadyOn')}
      </p>
      <Button onClick={onContinue}>{t('auth.setup.continue')}</Button>
    </div>
  )
}
