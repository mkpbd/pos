import { useState } from 'react'
import { PencilIcon, PlusIcon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { PageItem, PageItems, PagePart } from '@/components/common/page-part'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useCouriersQuery, useDeleteCourierMutation, useSaveCourierMutation, type Courier } from '@/features/shipping/api'
import { CourierDialog } from '@/features/shipping/components/courier-dialog'
import { courierDeleteError, sortCouriers } from '@/features/shipping/shipping'
import { StorefrontHeader } from '@/features/storefront/components/storefront-header'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'

/** /storefront/shipping/couriers — the delivery companies orders are shipped with. */
export function CouriersPage() {
  const t = useT()
  const couriers = useCouriersQuery()
  const save = useSaveCourierMutation()
  const remove = useDeleteCourierMutation()
  // undefined = closed, null = new.
  const [editing, setEditing] = useState<Courier | null | undefined>(undefined)
  const [deleting, setDeleting] = useState<Courier | null>(null)
  const [toggling, setToggling] = useState<string | null>(null)
  const list = sortCouriers(couriers.data ?? [])

  const toggle = (courier: Courier, active: boolean) => {
    setToggling(courier.id)
    save.mutate(
      { id: courier.id, input: { is_active: active } },
      {
        onSuccess: () => toast.success(t(active ? 'shipping.couriers.offered' : 'shipping.couriers.switchedOff', { name: courier.name })),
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
      onError: (e) => toast.error(courierDeleteError(e, name)),
      onSettled: () => setDeleting(null),
    })
  }

  return (
    <div className="flex flex-col gap-6">
      <StorefrontHeader />
      <PagePart id="intro">
        <PageItems className="flex flex-wrap items-center justify-between gap-3">
          <PageItem id="note">{(words) => <p className="max-w-2xl text-sm text-muted-foreground">{words(t('shipping.couriers.intro'))}</p>}</PageItem>
          <PageItem id="create">{(words) => <Button onClick={() => setEditing(null)}><PlusIcon data-icon="inline-start" /> {words(t('shipping.couriers.new'))}</Button>}</PageItem>
        </PageItems>
      </PagePart>

      <PagePart id="table">
        {couriers.isPending ? (
          <LoadingState rows={3} label={t('shipping.couriers.loading')} />
        ) : couriers.error ? (
          <ErrorState error={couriers.error} onRetry={() => couriers.refetch()} />
        ) : list.length === 0 ? (
          <EmptyState title={t('shipping.couriers.empty')} description={t('shipping.couriers.emptyHint')} />
        ) : (
          <div className="overflow-x-auto rounded-md border bg-card">
            <Table aria-label={t('shipping.couriers.tableLabel')}>
              <TableHeader>
                <TableRow>
                  <TableHead column="courier">{t('shipping.couriers.col.courier')}</TableHead>
                  <TableHead column="tracking" className="hidden md:table-cell">{t('shipping.couriers.col.tracking')}</TableHead>
                  <TableHead column="active">{t('shipping.active')}</TableHead>
                  <TableHead column="actions"><span className="sr-only">{t('shipping.actions')}</span></TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell column="courier">
                      <div className="flex flex-wrap items-center gap-2 font-medium">
                        {c.name}
                        {c.provider && <Badge variant={c.api_connected ? 'success' : 'warning'}>{c.api_connected ? t('shipping.couriers.apiLinked') : t('shipping.couriers.apiMissingKeys')}</Badge>}
                      </div>
                      {c.phone && <div className="text-xs text-muted-foreground">{c.phone}</div>}
                    </TableCell>
                    <TableCell column="tracking" className="hidden max-w-xs truncate text-sm md:table-cell" title={c.tracking_url_template ?? undefined}>
                      {c.tracking_url_template ?? <span className="text-muted-foreground">{t('shipping.none')}</span>}
                    </TableCell>
                    <TableCell column="active">
                      <Switch aria-label={t('shipping.couriers.activeName', { name: c.name })} checked={c.is_active} disabled={toggling === c.id} onCheckedChange={(v) => toggle(c, v)} />
                    </TableCell>
                    <TableCell column="actions" className="text-right whitespace-nowrap">
                      <Button variant="ghost" size="icon-sm" aria-label={t('shipping.edit', { name: c.name })} onClick={() => setEditing(c)}><PencilIcon /></Button>
                      <Button variant="ghost" size="icon-sm" aria-label={t('shipping.deleteName', { name: c.name })} onClick={() => setDeleting(c)}><Trash2Icon /></Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </PagePart>

      {editing !== undefined && <CourierDialog key={editing?.id ?? 'new'} courier={editing} nextSortOrder={list.length} onClose={() => setEditing(undefined)} />}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && !remove.isPending && setDeleting(null)}
        title={t('shipping.deleteTitle', { name: deleting?.name ?? '' })}
        description={t('shipping.couriers.deleteText')}
        confirmLabel={t('shipping.delete')}
        pending={remove.isPending}
        onConfirm={confirmDelete}
      />
    </div>
  )
}
