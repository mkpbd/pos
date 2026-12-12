import type { CurrentUser } from '@/features/auth/types'

/**
 * AC1: the permissions that apply while working in the active branch. Users with roles in specific
 * branches get a per-branch map from /auth/me, so switching branches re-gates the navigation
 * without refetching the session. Platform admins are handled by the callers (they pass everything).
 */
export function effectivePermissions(me: CurrentUser, activeBranchId: string | null): string[] {
  return (activeBranchId ? me.branch_permissions?.[activeBranchId] : undefined) ?? me.permissions
}
