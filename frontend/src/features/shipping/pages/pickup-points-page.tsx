import { useState } from 'react'
import { PencilIcon, PlusIcon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { PageItem, PageItems, PagePart } from '@/components/common/page-part'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useDeletePickupPointMutation, usePickupPointsQuery, useSavePickupPointMutation, type PickupPoint } from '@/features/shipping/api'
import { PickupPointDialog } from '@/features/shipping/components/pickup-point-dialog'
import { pickupPointDeleteError, sortPickupPoints } from '@/features/shipping/shipping'
import { StorefrontHeader } from '@/features/storefront/components/storefront-header'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'

/** /storefront/shipping/pickup-points — BD3: the stores customers collect online orders from. */
export function PickupPointsPage() {
  const t = useT()
  const query = usePickupPointsQuery()
  const save = useSavePickupPointMutation()
  const remove = useDeletePickupPointMutation()
  // undefined = closed, null = new.
  const [editing, setEditing] = useState<PickupPoint | null | undefined>(undefined)
  const [deleting, setDeleting] = useState<PickupPoint | null>(null)
  const [toggling, setToggling] = useState<string | null>(null)
  const list = sortPickupPoints(query.data?.pickup_points ?? [])
  const stores = query.data?.stores ?? []

  const toggle = (point: PickupPoint, active: boolean) => {
    setToggling(point.id)
    save.mutate(
      { id: point.id, input: { is_active: active } },
      {
        onSuccess: () => toast.success(t(active ? 'shipping.pickupPoints.offered' : 'shipping.pickupPoints.switchedOff', { name: point.name })),
        onError: (e) => toast.error(errorMessage(e)),
        onSettled: () => setToggling(null),
      },
    )
  }

  const confirmDelete = () => {
    if (!deleting) return
    const name = deleting.name
    remove.mutate(deleting.id, {
      onSuccess: () => toast.success(t('shipping.deleted', { name })),
      onError: (e) => toast.error(pickupPointDeleteError(e, name)),
      onSettled: () => setDeleting(null),
    })
  }

  return (
    <div className="flex flex-col gap-6">
      <StorefrontHeader />
      <PagePart id="intro">
        <PageItems className="flex flex-wrap items-center justify-between gap-3">
          <PageItem id="note">{(words) => <p className="max-w-2xl text-sm text-muted-foreground">{words(t('shipping.pickupPoints.intro'))}</p>}</PageItem>
          <PageItem id="create">
            {(words) => <Button onClick={() => setEditing(null)} disabled={query.isPending}><PlusIcon data-icon="inline-start" /> {words(t('shipping.pickupPoints.new'))}</Button>}
          </PageItem>
        </PageItems>
      </PagePart>

      <PagePart id="table">
        {query.isPending ? (
          <LoadingState rows={3} label={t('shipping.pickupPoints.loading')} />
        ) : query.error ? (
          <ErrorState error={query.error} onRetry={() => query.refetch()} />
        ) : list.length === 0 ? (
          <EmptyState title={t('shipping.pickupPoints.empty')} description={t('shipping.pickupPoints.emptyHint')} />
        ) : (
          <div className="overflow-x-auto rounded-md border bg-card">
            <Table aria-label={t('shipping.pickupPoints.tableLabel')}>
              <TableHeader>
                <TableRow>
                  <TableHead column="pickup_point">{t('shipping.pickupPoints.col.pickupPoint')}</TableHead>
                  <TableHead column="store">{t('shipping.pickupPoints.col.store')}</TableHead>
                  <TableHead column="instructions" className="hidden md:table-cell">{t('shipping.pickupPoints.col.instructions')}</TableHead>
                  <TableHead column="active">{t('shipping.active')}</TableHead>
                  <TableHead column="actions"><span className="sr-only">{t('shipping.actions')}</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell column="pickup_point" className="font-medium">{p.name}</TableCell>
                    <TableCell column="store">
                      <div>{p.store_name ?? '—'}</div>
                      {p.branch_name && <div className="text-xs text-muted-foreground">{p.branch_name}</div>}
                    </TableCell>
                    <TableCell column="instructions" className="hidden max-w-xs truncate text-sm md:table-cell" title={p.instructions ?? undefined}>
                      {p.instructions ?? <span className="text-muted-foreground">{t('shipping.none')}</span>}
                    </TableCell>
                    <TableCell column="active">
                      <Switch aria-label={t('shipping.pickupPoints.activeName', { name: p.name })} checked={p.is_active} disabled={toggling === p.id} onCheckedChange={(v) => toggle(p, v)} />
                    </TableCell>
                    <TableCell column="actions" className="text-right whitespace-nowrap">
                      <Button variant="ghost" size="icon-sm" aria-label={t('shipping.edit', { name: p.name })} onClick={() => setEditing(p)}><PencilIcon /></Button>
                      <Button variant="ghost" size="icon-sm" aria-label={t('shipping.deleteName', { name: p.name })} onClick={() => setDeleting(p)}><Trash2Icon /></Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </PagePart>

      {editing !== undefined && <PickupPointDialog key={editing?.id ?? 'new'} point={editing} stores={stores} nextSortOrder={list.length} onClose={() => setEditing(undefined)} />}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && !remove.isPending && setDeleting(null)}
        title={t('shipping.deleteTitle', { name: deleting?.name ?? '' })}
        description={t('shipping.pickupPoints.deleteText')}
        confirmLabel={t('shipping.delete')}
        pending={remove.isPending}
        onConfirm={confirmDelete}
      />
    </div>
  )
}
