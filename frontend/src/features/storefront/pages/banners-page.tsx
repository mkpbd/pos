import { useState } from 'react'
import { ArrowDownIcon, ArrowUpIcon, PencilIcon, PlusIcon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { InDesignOrder, PageItem, PagePart } from '@/components/common/page-part'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { useCan } from '@/features/auth/use-auth'
import { useMediaLookup } from '@/features/media/api'
import { MediaThumb } from '@/features/media/components/media-picker'
import {
  BANNER_PLACEMENT_HINTS,
  BANNER_PLACEMENT_LABELS,
  BANNER_PLACEMENTS,
  POPUP_DELAY,
  POPUP_FREQUENCY_LABELS,
  useBannersQuery,
  useDeleteBannerMutation,
  useReorderBannersMutation,
  type Banner,
  type BannerPlacement,
} from '@/features/storefront/api'
import { BannerForm } from '@/features/storefront/components/banner-form'
import { StorefrontHeader } from '@/features/storefront/components/storefront-header'
import { errorMessage } from '@/i18n/api-errors'
import { translate, useT } from '@/i18n/use-i18n'

/** "After 5 s · once a day" for a popup banner's row. */
function popupSummary(b: Banner): string {
  const delay = b.popup_delay_seconds ?? POPUP_DELAY.default
  const frequency = POPUP_FREQUENCY_LABELS[b.popup_frequency ?? 'once_per_day'].toLowerCase()
  return `${delay === 0 ? translate('storeAdmin.banners.rightAway') : translate('storeAdmin.banners.after', { seconds: delay })} · ${frequency}`
}

const BANNER_STATE: Record<Banner['state'], 'success' | 'soft' | 'info' | 'warning'> = { live: 'success', inactive: 'soft', scheduled: 'info', ended: 'warning' }

function BannerStatus({ banner }: { banner: Banner }) {
  const t = useT()
  return <Badge variant={BANNER_STATE[banner.state]}>{t(`storeAdmin.bannerState.${banner.state}`)}</Badge>
}

function PlacementCard({ placement, title, banners, canManage, onEdit, onAdd, onDelete }: {
  placement: BannerPlacement
  title: string
  banners: Banner[]
  canManage: boolean
  onEdit: (b: Banner) => void
  onAdd: () => void
  onDelete: (b: Banner) => void
}) {
  const t = useT()
  const reorder = useReorderBannersMutation()
  const { byId } = useMediaLookup(banners.map((b) => b.desktop_media_id))
  // The storefront shows a single popup: the first live one in this order.
  const shownPopupId = placement === 'popup' ? banners.find((b) => b.is_live)?.id : undefined

  const move = (index: number, direction: -1 | 1) => {
    const ids = banners.map((b) => b.id)
    const [moved] = ids.splice(index, 1)
    if (moved) ids.splice(index + direction, 0, moved)
    reorder.mutate({ placement, ids }, { onError: (e) => toast.error(errorMessage(e)) })
  }

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-2">
        <div>
          <CardTitle>{title}</CardTitle>
          <CardDescription>{BANNER_PLACEMENT_HINTS[placement]}</CardDescription>
        </div>
        {canManage && <Button variant="outline" size="sm" onClick={onAdd}><PlusIcon data-icon="inline-start" /> {t('storeAdmin.banner.add')}</Button>}
      </CardHeader>
      <CardContent>
        {banners.length === 0 ? (
          <EmptyState title={t('storeAdmin.banners.empty')} />
        ) : (
          <ol className="flex flex-col divide-y" aria-label={t('storeAdmin.banners.list', { placement: BANNER_PLACEMENT_LABELS[placement] })}>
            {banners.map((b, i) => (
              <li key={b.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
                <MediaThumb id={b.desktop_media_id} byId={byId} className="h-14 w-24" />
                <div className="min-w-0 flex-1">
                  <p className="font-medium">{b.name}</p>
                  <p className="truncate text-sm text-muted-foreground">{b.title ?? t('storeAdmin.banners.noHeadline')}</p>
                  {placement === 'popup' && <p className="text-sm text-muted-foreground">{popupSummary(b)}</p>}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 max-md:w-full">
                  {placement === 'popup' && b.is_live && b.id !== shownPopupId && <Badge variant="outline">{t('storeAdmin.banners.popupHidden')}</Badge>}
                  <BannerStatus banner={b} />
                  {canManage && (
                    <div className="flex items-center">
                      <Button variant="ghost" size="icon-sm" aria-label={t('storeAdmin.action.moveUp', { name: b.name })} disabled={i === 0 || reorder.isPending} onClick={() => move(i, -1)}><ArrowUpIcon /></Button>
                      <Button variant="ghost" size="icon-sm" aria-label={t('storeAdmin.action.moveDown', { name: b.name })} disabled={i === banners.length - 1 || reorder.isPending} onClick={() => move(i, 1)}><ArrowDownIcon /></Button>
                      <Button variant="ghost" size="icon-sm" aria-label={t('storeAdmin.action.editName', { name: b.name })} onClick={() => onEdit(b)}><PencilIcon /></Button>
                      <Button variant="ghost" size="icon-sm" aria-label={t('storeAdmin.action.delete', { name: b.name })} onClick={() => onDelete(b)}><Trash2Icon /></Button>
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ol>
        )}
      </CardContent>
    </Card>
  )
}

export function BannersPage() {
  const t = useT()
  const can = useCan()
  const canManage = can('storefront.manage')
  const banners = useBannersQuery()
  const remove = useDeleteBannerMutation()
  const [editing, setEditing] = useState<{ placement: BannerPlacement; banner?: Banner } | null>(null)
  const [deleting, setDeleting] = useState<Banner | null>(null)

  return (
    <div className="flex flex-col gap-6">
      <StorefrontHeader />
      <PagePart id="table">
        {banners.isPending ? (
          <LoadingState label={t('storeAdmin.banners.loading')} />
        ) : banners.error ? (
          <ErrorState error={banners.error} onRetry={() => banners.refetch()} />
        ) : (
          <InDesignOrder>
            {BANNER_PLACEMENTS.map((placement) => (
              <PageItem key={placement} id={placement}>
                {(words) => (
                  <PlacementCard
                    placement={placement}
                    title={words(BANNER_PLACEMENT_LABELS[placement])}
                    banners={banners.data.filter((b) => b.placement === placement)}
                    canManage={canManage}
                    onAdd={() => setEditing({ placement })}
                    onEdit={(banner) => setEditing({ placement, banner })}
                    onDelete={setDeleting}
                  />
                )}
              </PageItem>
            ))}
          </InDesignOrder>
        )}
      </PagePart>

      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        {/* UX-OS-02: a stray click outside keeps what was typed; Cancel, × and Esc still close. */}
        <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl" onInteractOutside={(e) => e.preventDefault()}>
          {editing && <BannerForm placement={editing.placement} banner={editing.banner} onDone={() => setEditing(null)} />}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={t('storeAdmin.banners.deleteTitle')}
        description={t('storeAdmin.banners.deleteDescription')}
        confirmLabel={t('storeAdmin.banners.delete')}
        pending={remove.isPending}
        onConfirm={() =>
          deleting &&
          remove.mutate(deleting.id, {
            onSuccess: () => {
              toast.success(t('storeAdmin.banners.deleted'))
              setDeleting(null)
            },
            onError: (e) => {
              setDeleting(null)
              toast.error(errorMessage(e))
            },
          })
        }
      />
    </div>
  )
}
