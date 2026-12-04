import { useState } from 'react'
import { EllipsisIcon, KeyRoundIcon, LockOpenIcon, PencilIcon, PlusIcon, SearchIcon, ShieldOffIcon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { ExportMenu } from '@/components/common/export-menu'
import { PageHeader } from '@/components/common/page-header'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { useRolesQuery } from '@/features/roles/api'
import { useClearUserPinMutation, useResetUserTwoFactorMutation, useUnlockUserMutation, useUsersQuery, type ManagedUser, type UserStatus } from '@/features/users/api'
import { UserFormDialog } from '@/features/users/components/user-form-dialog'
import { roleName } from '@/features/roles/labels'
import { errorMessage } from '@/i18n/api-errors'
import { useI18n, type I18n } from '@/i18n/use-i18n'
import { useDebouncedValue } from '@/lib/use-debounced-value'

const ALL = 'all'

function formatDateTime({ t, dateTime }: I18n, iso: string | null): string {
  return iso ? dateTime(iso) : t('users.never')
}

/** "Locked until 14:35" today, with the date otherwise. */
function lockedUntilLabel({ t, time, dateTime }: I18n, iso: string | null | undefined): string {
  if (!iso) return t('users.locked')
  const until = new Date(iso)
  const sameDay = until.toDateString() === new Date().toDateString()
  return t('users.lockedUntil', { time: sameDay ? time(until, { hour: '2-digit', minute: '2-digit' }) : dateTime(until, { dateStyle: 'medium', timeStyle: 'short' }) })
}

type PendingAction = { kind: 'unlock' | 'reset'; user: ManagedUser }

export function UsersPage() {
  const me = useAuth()
  const can = useCan()
  const i18n = useI18n()
  const { t } = i18n
  const canManage = can('users.manage')
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState<UserStatus | typeof ALL>(ALL)
  const [roleId, setRoleId] = useState<string>(ALL)
  const [editing, setEditing] = useState<ManagedUser | null | undefined>(undefined)
  const [pending, setPending] = useState<PendingAction | null>(null)
  const unlock = useUnlockUserMutation()
  const resetTwoFactor = useResetUserTwoFactorMutation()
  const [clearingPin, setClearingPin] = useState<ManagedUser | null>(null)
  const clearPin = useClearUserPinMutation()
  const debouncedSearch = useDebouncedValue(search)

  const roles = useRolesQuery(can('roles.view'))
  const filters = {
    search: debouncedSearch || undefined,
    status: status === ALL ? undefined : status,
    role_id: roleId === ALL ? undefined : roleId,
  }
  const { data, error, isPending, refetch } = useUsersQuery({ page, ...filters })
  const branchNames = new Map(me.branches.map((b) => [b.id, b.name]))

  const canUnlock = (user: ManagedUser) => canManage && user.is_locked === true
  // Not on yourself (use your profile), and an organization admin cannot touch a platform admin.
  const canResetTwoFactor = (user: ManagedUser) =>
    canManage && user.two_factor_enabled === true && user.id !== me.user.id && (!user.is_platform_admin || me.user.is_platform_admin)
  // POS1a: same rule for clearing a till PIN.
  const canClearPin = (user: ManagedUser) => canManage && user.pin_set === true && user.id !== me.user.id && (!user.is_platform_admin || me.user.is_platform_admin)

  const runPending = () => {
    if (!pending) return
    const { kind, user } = pending
    const mutation = kind === 'unlock' ? unlock : resetTwoFactor
    mutation.mutate(user.id, {
      onSuccess: () => {
        toast.success(kind === 'unlock' ? t('users.unlocked', { name: user.name }) : t('users.twoFactorReset', { name: user.name }))
        setPending(null)
      },
      onError: (error) => {
        toast.error(errorMessage(error))
        setPending(null)
      },
    })
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('users.title')}
        description={t('users.description')}
        actions={
          <>
            <ExportMenu list="users" query={filters} disabled={!data?.items.length} />
            {canManage && (
              <Button onClick={() => setEditing(null)} disabled={!roles.data}>
                <PlusIcon data-icon="inline-start" /> {t('users.new')}
              </Button>
            )}
          </>
        }
      />

      <div className="flex flex-wrap gap-2">
        <div className="relative w-full max-w-sm">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            aria-label={t('users.search')}
            placeholder={t('users.searchPlaceholder')}
            className="pl-8"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value)
              setPage(1)
            }}
          />
        </div>
        <Select value={status} onValueChange={(v) => { setStatus(v as UserStatus | typeof ALL); setPage(1) }}>
          <SelectTrigger aria-label={t('users.filter.status')} className="w-36">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>{t('users.filter.allStatuses')}</SelectItem>
            <SelectItem value="active">{t('users.status.active')}</SelectItem>
            <SelectItem value="inactive">{t('users.status.inactive')}</SelectItem>
          </SelectContent>
        </Select>
        {roles.data && (
          <Select value={roleId} onValueChange={(v) => { setRoleId(v); setPage(1) }}>
            <SelectTrigger aria-label={t('users.filter.role')} className="w-48">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>{t('users.filter.allRoles')}</SelectItem>
              {roles.data.map((r) => (
                <SelectItem key={r.id} value={r.id}>{roleName(i18n, r)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>

      {isPending ? (
        <LoadingState rows={5} label={t('users.loading')} />
      ) : error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : data.items.length === 0 ? (
        <EmptyState title={t('users.empty')} description={t('users.emptyHint')} />
      ) : (
        <>
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('users.col.name')}</TableHead>
                  <TableHead>{t('users.col.roles')}</TableHead>
                  <TableHead className="hidden lg:table-cell">{t('users.col.branches')}</TableHead>
                  <TableHead className="hidden md:table-cell">{t('users.col.lastSignIn')}</TableHead>
                  <TableHead>{t('users.col.status')}</TableHead>
                  <TableHead className="w-12 text-right"><span className="sr-only">{t('users.col.actions')}</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((user) => (
                  <TableRow key={user.id}>
                    <TableCell>
                      <div className="font-medium">{user.name}{user.id === me.user.id && <span className="ml-1 text-xs text-muted-foreground">{t('users.you')}</span>}</div>
                      <div className="text-xs text-muted-foreground">{user.email}</div>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        {user.roles.map((r) => <Badge key={r.id} variant="outline">{roleName(i18n, r)}</Badge>)}
                      </div>
                    </TableCell>
                    <TableCell className="hidden text-sm text-muted-foreground lg:table-cell">
                      {user.branch_ids.map((id) => branchNames.get(id) ?? '—').join(', ') || '—'}
                    </TableCell>
                    <TableCell className="hidden text-sm text-muted-foreground md:table-cell">{formatDateTime(i18n, user.last_login_at)}</TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        <Badge variant={user.status === 'active' ? 'success' : 'outline'}>{user.status === 'active' ? t('users.status.active') : t('users.status.inactive')}</Badge>
                        {user.two_factor_enabled && <Badge variant="info" title={t('users.twoFactorTitle')}>2FA</Badge>}
                        {user.pin_set && <Badge variant="secondary" title={t('users.pinTitle')}>{t('users.pinSet')}</Badge>}
                        {user.is_locked && <Badge variant="destructive">{lockedUntilLabel(i18n, user.locked_until)}</Badge>}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-0.5">
                        {canManage && roles.data && (
                          <Button variant="ghost" size="icon-sm" aria-label={t('users.edit', { name: user.name })} onClick={() => setEditing(user)}>
                            <PencilIcon />
                          </Button>
                        )}
                        {(canUnlock(user) || canResetTwoFactor(user) || canClearPin(user)) && (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="icon-sm" aria-label={t('users.moreActions', { name: user.name })}>
                                <EllipsisIcon />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              {canUnlock(user) && (
                                <DropdownMenuItem onSelect={() => setPending({ kind: 'unlock', user })}>
                                  <LockOpenIcon /> {t('users.unlock')}
                                </DropdownMenuItem>
                              )}
                              {canResetTwoFactor(user) && (
                                <DropdownMenuItem variant="destructive" onSelect={() => setPending({ kind: 'reset', user })}>
                                  <ShieldOffIcon /> {t('users.resetTwoFactor')}
                                </DropdownMenuItem>
                              )}
                              {canClearPin(user) && (
                                <DropdownMenuItem variant="destructive" onSelect={() => setClearingPin(user)}>
                                  <KeyRoundIcon /> {t('users.clearPin')}
                                </DropdownMenuItem>
                              )}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <PaginationBar pagination={data.pagination} onPageChange={setPage} />
        </>
      )}

      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(open) => !open && setPending(null)}
        title={pending?.kind === 'unlock' ? t('users.confirm.unlock', { name: pending.user.name }) : t('users.confirm.reset', { name: pending?.user.name ?? '' })}
        description={
          pending?.kind === 'unlock'
            ? t('users.confirm.unlockBody')
            : t('users.confirm.resetBody')
        }
        confirmLabel={pending?.kind === 'unlock' ? t('users.unlock') : t('users.resetTwoFactor')}
        destructive={pending?.kind === 'reset'}
        pending={unlock.isPending || resetTwoFactor.isPending}
        onConfirm={runPending}
      />

      <ConfirmDialog
        open={clearingPin !== null}
        onOpenChange={(open) => !open && setClearingPin(null)}
        title={t('users.confirm.clearPin', { name: clearingPin?.name ?? '' })}
        description={t('users.confirm.clearPinBody')}
        confirmLabel={t('users.clearPin')}
        pending={clearPin.isPending}
        onConfirm={() => {
          if (!clearingPin) return
          const user = clearingPin
          clearPin.mutate(user.id, {
            onSuccess: () => toast.success(t('users.pinCleared', { name: user.name })),
            onError: (error) => toast.error(errorMessage(error)),
            onSettled: () => setClearingPin(null),
          })
        }}
      />

      {canManage && roles.data && (
        <UserFormDialog
          open={editing !== undefined}
          onOpenChange={(open) => !open && setEditing(undefined)}
          user={editing ?? null}
          roles={roles.data}
          branches={me.branches}
          isSelf={editing?.id === me.user.id}
        />
      )}
    </div>
  )
}
