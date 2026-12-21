import { useCallback, useState } from 'react'
import { useCurrentUserQuery } from '@/features/auth/api'
import { effectivePermissions } from '@/features/auth/permissions'
import type { CurrentUser } from '@/features/auth/types'
import { useSessionStore } from '@/stores/session-store'

/**
 * Current user for components rendered inside RequireAuth (session guaranteed).
 *
 * Signing out clears the session synchronously while the navigation to /login still renders as a
 * transition, so for one render the signed-in screens (e.g. the account menu) can see no user
 * before RequireAuth unmounts them. They keep the last user for that render instead of throwing
 * (which React reported as "an error during concurrent rendering"). Permission checks (`useCan`)
 * always read the live session.
 */
export function useAuth(): CurrentUser {
  const { data } = useCurrentUserQuery()
  // "Storing information from previous renders" (react.dev): remember the last signed-in user.
  const [last, setLast] = useState<CurrentUser | null>(data ?? null)
  if (data && data !== last) setLast(data)
  const user = data ?? last
  if (!user) throw new Error('useAuth() used outside an authenticated route')
  return user
}

/**
 * Permission check mirroring the backend Gate: platform admins pass everything; AC1: permissions of
 * roles held in a specific branch count while that branch is the active one.
 * UI hiding only — the API enforces every permission independently.
 */
export function useCan(): (permission: string) => boolean {
  const { data } = useCurrentUserQuery()
  const activeBranchId = useSessionStore((s) => s.activeBranchId)

  return useCallback(
    (permission: string) => !!data && (data.user.is_platform_admin || effectivePermissions(data, activeBranchId).includes(permission)),
    [data, activeBranchId],
  )
}

/**
 * MK-01: the user acts for every branch, mirroring the backend's `accessibleBranchIds() === null`:
 * a platform admin, or org-wide `branches.access_all` (it never comes from a branch role) unless a
 * branch role narrows the user to the active branch. UI hiding only — the API enforces it.
 */
export function useHasAllBranches(): boolean {
  const { data } = useCurrentUserQuery()
  const activeBranchId = useSessionStore((s) => s.activeBranchId)
  if (!data) return false
  if (data.user.is_platform_admin) return true
  const narrowed = !!activeBranchId && Object.keys(data.branch_permissions ?? {}).length > 0
  return data.permissions.includes('branches.access_all') && !narrowed
}
