import { Navigate } from 'react-router'
import { homePath } from '@/app/navigation'
import { useAuth } from '@/features/auth/use-auth'
import { useSessionStore } from '@/stores/session-store'

/**
 * "/" lands on the dashboard for roles that have it, the POS terminal for till staff, and
 * otherwise on the first page the user may open.
 */
export function HomeRedirect() {
  const me = useAuth()
  const activeBranchId = useSessionStore((s) => s.activeBranchId)

  return <Navigate to={homePath(me, activeBranchId)} replace />
}
