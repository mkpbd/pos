import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { EyeIcon, LockIcon, PencilIcon, PlusIcon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { PageHeader } from '@/components/common/page-header'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useCan } from '@/features/auth/use-auth'
import { useDeleteRoleMutation, usePermissionCatalogQuery, useRolesQuery, type Role } from '@/features/roles/api'
import { PermissionMatrix } from '@/features/roles/components/permission-matrix'
import { RoleFormDialog } from '@/features/roles/components/role-form-dialog'
import { roleDescription, roleName } from '@/features/roles/labels'
import { errorMessage } from '@/i18n/api-errors'
import { useI18n } from '@/i18n/use-i18n'

export function RolesPage() {
  const can = useCan()
  const i18n = useI18n()
  const { t } = i18n
  const canManage = can('roles.manage')
  const roles = useRolesQuery()
  const catalog = usePermissionCatalogQuery()
  const deleteRole = useDeleteRoleMutation()
  const [editing, setEditing] = useState<Role | null | undefined>(undefined)
  const [deleting, setDeleting] = useState<Role | null>(null)
  // AC2: the cards and the permission matrix are two views of the same roles; the view lives in the address.
  const [search, setSearch] = useSearchParams()
  const view = search.get('view') === 'matrix' ? 'matrix' : 'cards'
  // The matrix stays mounted once opened so unsaved ticks survive a look at the cards.
  const [matrixOpened, setMatrixOpened] = useState(view === 'matrix')

  const selectView = (next: string) => {
    const params = new URLSearchParams(search)
    if (next === 'matrix') params.set('view', 'matrix')
    else params.delete('view')
    setSearch(params, { replace: true })
    if (next === 'matrix') setMatrixOpened(true)
  }

  const error = roles.error ?? catalog.error
  const loading = roles.isPending || catalog.isPending

  const confirmDelete = () => {
    if (!deleting) return
    deleteRole.mutate(deleting.id, {
      onSuccess: () => toast.success(t('roles.deleted', { name: deleting.name })),
      onError: (e) => toast.error(errorMessage(e)),
      onSettled: () => setDeleting(null),
    })
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('roles.title')}
        description={t('roles.description')}
        actions={
          canManage && (
            <Button onClick={() => setEditing(null)} disabled={!catalog.data}>
              <PlusIcon data-icon="inline-start" /> {t('roles.new')}
            </Button>
          )
        }
      />

      {loading ? (
        <LoadingState rows={4} label={t('roles.loading')} />
      ) : error ? (
        <ErrorState error={error} onRetry={() => { void roles.refetch(); void catalog.refetch() }} />
      ) : (
        <Tabs value={view} onValueChange={selectView}>
          <TabsList aria-label={t('roles.tabs')}>
            <TabsTrigger value="cards">{t('roles.tab.cards')}</TabsTrigger>
            <TabsTrigger value="matrix">{t('roles.tab.matrix')}</TabsTrigger>
          </TabsList>
          <TabsContent value="cards" className="pt-3">
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {roles.data?.map((role) => (
                <Card key={role.id}>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2">
                      {role.is_system && <LockIcon className="size-3.5 text-muted-foreground" aria-label={t('roles.builtIn')} />}
                      {roleName(i18n, role)}
                    </CardTitle>
                    <CardDescription>{roleDescription(i18n, role) ?? t('roles.noDescription')}</CardDescription>
                    <CardAction className="flex gap-1">
                      {role.is_system || !canManage ? (
                        <Button variant="ghost" size="icon-sm" aria-label={t('roles.view', { name: roleName(i18n, role) })} onClick={() => setEditing(role)}>
                          <EyeIcon />
                        </Button>
                      ) : (
                        <>
                          <Button variant="ghost" size="icon-sm" aria-label={t('roles.edit', { name: role.name })} onClick={() => setEditing(role)}>
                            <PencilIcon />
                          </Button>
                          <Button variant="ghost" size="icon-sm" aria-label={t('roles.delete', { name: role.name })} onClick={() => setDeleting(role)}>
                            <Trash2Icon />
                          </Button>
                        </>
                      )}
                    </CardAction>
                    <div className="col-span-full flex flex-wrap gap-2 pt-2">
                      <Badge variant="secondary">{t('roles.users', { count: role.users_count })}</Badge>
                      <Badge variant="outline">{t('roles.permissionCount', { count: role.permissions.length })}</Badge>
                    </div>
                  </CardHeader>
                </Card>
              ))}
            </div>
          </TabsContent>
          {(matrixOpened || view === 'matrix') && roles.data && catalog.data && (
            <TabsContent value="matrix" forceMount className="pt-3 data-[state=inactive]:hidden">
              <PermissionMatrix roles={roles.data} catalog={catalog.data} canManage={canManage} />
            </TabsContent>
          )}
        </Tabs>
      )}

      {catalog.data && (
        <RoleFormDialog
          open={editing !== undefined}
          onOpenChange={(open) => !open && setEditing(undefined)}
          role={editing ?? null}
          catalog={catalog.data}
          readOnly={!!editing && (editing.is_system || !canManage)}
        />
      )}

      <AlertDialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('roles.confirm.delete', { name: deleting?.name ?? '' })}</AlertDialogTitle>
            <AlertDialogDescription>
              {deleting && deleting.users_count > 0
                ? t('roles.confirm.inUse', { count: deleting.users_count })
                : t('roles.confirm.final')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={confirmDelete} disabled={deleteRole.isPending || (deleting?.users_count ?? 0) > 0}>
              {t('roles.confirm.action')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
