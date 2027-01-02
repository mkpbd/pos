import { Link } from 'react-router'
import { AlertTriangleIcon } from 'lucide-react'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { useJobsStoppedQuery } from '@/features/system/api'
import { useT } from '@/i18n/use-i18n'

/**
 * OPS1: e-mails and SMS that do not go out look like nothing at all, so the people who run the shop
 * are told on every page. Not shown at the till: a cashier cannot do anything about it.
 */
export function JobsStoppedNotice() {
  const t = useT()
  const me = useAuth()
  const mayAct = useCan()('organization.update')
  const stopped = useJobsStoppedQuery(mayAct)
  if (!mayAct || stopped.data !== true) return null

  return (
    <div role="alert" className="mb-4 flex items-start gap-3 rounded-md border border-warning/40 bg-warning/10 p-3 text-sm md:mb-6">
      <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <p>
        <strong className="font-semibold">{t('system.jobsStopped.title')}</strong> {t('system.jobsStopped.body')}{' '}
        {me.user.is_platform_admin && (
          <Link to="/system-status" className="font-medium underline underline-offset-4">
            {t('system.jobsStopped.link')}
          </Link>
        )}
      </p>
    </div>
  )
}
