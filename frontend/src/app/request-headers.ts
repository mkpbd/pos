import { requestedLocale } from '@/i18n/runtime'
import { useSessionStore } from '@/stores/session-store'

/**
 * Headers on every admin API request: the active branch (validated server-side by the tenant
 * middleware) and the admin's language (BN1: the sign-in and password pages use it for their
 * messages; signed-in requests use the user's stored language whatever is sent).
 */
export function adminRequestHeaders(): Record<string, string> {
  const branchId = useSessionStore.getState().activeBranchId
  return { ...(branchId ? { 'X-Branch-Id': branchId } : {}), 'X-Locale': requestedLocale() }
}
