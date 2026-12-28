import { useQueryClient } from '@tanstack/react-query'
import { StoreIcon } from 'lucide-react'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useAuth } from '@/features/auth/use-auth'
import { authKeys } from '@/features/auth/api'
import { useSessionStore } from '@/stores/session-store'
import { useT } from '@/i18n/use-i18n'

/**
 * Active branch for branch-scoped work. Changing it refetches everything except the session,
 * because every request carries the branch in X-Branch-Id. AC1: permissions of roles held in one
 * branch follow from the session's `branch_permissions` (useCan / navigation), so no session refetch.
 */
export function BranchSwitcher() {
  const me = useAuth()
  const t = useT()
  const queryClient = useQueryClient()
  const activeBranchId = useSessionStore((s) => s.activeBranchId)
  const setActiveBranch = useSessionStore((s) => s.setActiveBranch)
  const branches = me.branches.filter((b) => b.is_active)

  if (branches.length === 0) return null

  return (
    <Select
      value={activeBranchId ?? undefined}
      onValueChange={(id) => {
        setActiveBranch(id)
        void queryClient.invalidateQueries({ predicate: (q) => q.queryKey[0] !== authKeys.me[0] })
      }}
    >
      <SelectTrigger
        size="sm"
        aria-label={t('shell.branch.label')}
        className="max-w-40 min-w-0 border-topbar-line bg-topbar-accent text-topbar-strong hover:bg-white/20 sm:max-w-48 dark:border-input dark:text-topbar-foreground [&_svg]:text-current! [&_svg]:opacity-80 [&_.text-muted-foreground]:text-current [&_.text-muted-foreground]:opacity-75"
      >
        <StoreIcon className="size-4" aria-hidden />
        <SelectValue placeholder={t('shell.branch.placeholder')} />
      </SelectTrigger>
      <SelectContent align="end">
        {branches.map((b) => (
          <SelectItem key={b.id} value={b.id}>
            {b.name} <span className="text-muted-foreground">({b.code})</span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
