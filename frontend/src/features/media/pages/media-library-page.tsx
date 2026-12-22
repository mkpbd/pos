import { useState } from 'react'
import { CropIcon, Loader2Icon, PencilIcon, SearchIcon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { FormField } from '@/components/common/form-field'
import { PageHeader } from '@/components/common/page-header'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { formatBytes, isEditable, useDeleteMediaMutation, useMediaQuery, useUpdateMediaAltMutation, type MediaItem } from '@/features/media/api'
import { ImageEditorDialog } from '@/features/media/components/image-editor-dialog'
import { UploadZone } from '@/features/media/components/upload-zone'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'
import { useDebouncedValue } from '@/lib/use-debounced-value'

function AltTextDialog({ item, onClose }: { item: MediaItem | null; onClose: () => void }) {
  const t = useT()
  const update = useUpdateMediaAltMutation()
  const [alt, setAlt] = useState('')
  const [seededFor, setSeededFor] = useState<string | null>(null)
  if (item && seededFor !== item.id) {
    setSeededFor(item.id)
    setAlt(item.alt ?? '')
  }

  const save = () => {
    if (!item) return
    update.mutate(
      { id: item.id, alt: alt.trim() || null },
      {
        onSuccess: () => {
          toast.success(t('media.alt.saved'))
          onClose()
        },
        onError: (e) => toast.error(errorMessage(e)),
      },
    )
  }

  return (
    <Dialog open={item !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{t('media.alt.title')}</DialogTitle>
          <DialogDescription>{t('media.alt.description')}</DialogDescription>
        </DialogHeader>
        <form
          id="alt-form"
          onSubmit={(e) => {
            e.preventDefault()
            save()
          }}
        >
          <FormField label={t('media.alt.title')} hint={`${alt.length}/200`}>
            <Input autoFocus maxLength={200} value={alt} onChange={(e) => setAlt(e.target.value)} />
          </FormField>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" form="alt-form" disabled={update.isPending}>
            {update.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            {t('common.save')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function MediaLibraryPage() {
  const t = useT()
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const debounced = useDebouncedValue(search, 300)
  const media = useMediaQuery({ page, search: debounced || undefined, per_page: 24 })
  const remove = useDeleteMediaMutation()
  const [editing, setEditing] = useState<MediaItem | null>(null)
  const [deleting, setDeleting] = useState<MediaItem | null>(null)
  const [picture, setPicture] = useState<MediaItem | null>(null)

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('media.title')} description={t('media.description')} />

      <UploadZone />

      <div className="relative max-w-sm">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          className="pl-8"
          placeholder={t('media.search.placeholder')}
          aria-label={t('media.search.label')}
          value={search}
          onChange={(e) => {
            setSearch(e.target.value)
            setPage(1)
          }}
        />
      </div>

      {media.isPending ? (
        <LoadingState rows={4} label={t('media.loading')} />
      ) : media.error ? (
        <ErrorState error={media.error} onRetry={() => media.refetch()} />
      ) : !media.data.items.length ? (
        <EmptyState title={debounced ? t('media.empty.noMatch') : t('media.empty.none')} description={debounced ? undefined : t('media.empty.upload')} />
      ) : (
        <>
          <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6" aria-label={t('media.images')}>
            {media.data.items.map((m) => (
              <li key={m.id} className="flex flex-col overflow-hidden rounded-md border bg-card">
                <div className="aspect-square bg-muted">
                  <img src={m.url} srcSet={m.srcset} sizes="(min-width: 1280px) 16vw, (min-width: 640px) 33vw, 50vw" alt={m.alt ?? ''} loading="lazy" className="size-full object-contain" />
                </div>
                <div className="flex flex-col gap-1 p-2 text-xs">
                  <span className="truncate font-medium" title={m.original_name}>{m.original_name}</span>
                  <span className="text-muted-foreground">
                    {m.width}×{m.height} · {formatBytes(m.size)}
                  </span>
                  <span className={m.alt ? 'truncate' : 'text-warning-soft-foreground'} title={m.alt ?? undefined}>{m.alt || t('media.noAlt')}</span>
                  {(m.edited_from_id || m.focal) && (
                    <span className="text-muted-foreground">{[m.edited_from_id && t('media.editedCopy'), m.focal && t('media.focalSet')].filter(Boolean).join(' · ')}</span>
                  )}
                  <div className="flex justify-end">
                    {isEditable(m) && (
                      <Button variant="ghost" size="icon-sm" aria-label={t('media.editPictureOf', { name: m.original_name })} onClick={() => setPicture(m)}><CropIcon /></Button>
                    )}
                    <Button variant="ghost" size="icon-sm" aria-label={t('media.editAltOf', { name: m.original_name })} onClick={() => setEditing(m)}><PencilIcon /></Button>
                    <Button variant="ghost" size="icon-sm" aria-label={t('media.deleteOf', { name: m.original_name })} onClick={() => setDeleting(m)}><Trash2Icon /></Button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
          <PaginationBar pagination={media.data.pagination} onPageChange={setPage} />
        </>
      )}

      <AltTextDialog item={editing} onClose={() => setEditing(null)} />
      <ImageEditorDialog item={picture} onClose={() => setPicture(null)} />

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={t('media.delete.title', { name: deleting?.original_name ?? '' })}
        description={t('media.delete.description')}
        confirmLabel={t('media.delete.confirm')}
        pending={remove.isPending}
        onConfirm={() =>
          deleting &&
          remove.mutate(deleting.id, {
            onSuccess: () => toast.success(t('media.deleted', { name: deleting.original_name })),
            onError: (e) => toast.error(errorMessage(e)),
            onSettled: () => setDeleting(null),
          })
        }
      />
    </div>
  )
}
