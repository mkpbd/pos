import { useState } from 'react'
import { CropIcon, FolderInputIcon, Loader2Icon, PencilIcon, SearchIcon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { FormField } from '@/components/common/form-field'
import { PageHeader } from '@/components/common/page-header'
import { PageItem, PagePart } from '@/components/common/page-part'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import {
  formatBytes,
  isEditable,
  MEDIA_MOVE_MAX,
  NO_FOLDER,
  useDeleteMediaFolderMutation,
  useDeleteMediaMutation,
  useMediaFoldersQuery,
  useMediaQuery,
  useUpdateMediaAltMutation,
  type MediaFolder,
  type MediaItem,
} from '@/features/media/api'
import { ImageEditorDialog } from '@/features/media/components/image-editor-dialog'
import { FolderNameDialog, FolderNav, MoveToFolderDialog } from '@/features/media/components/media-folders'
import { UploadZone } from '@/features/media/components/upload-zone'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'
import { useDebouncedValue } from '@/lib/use-debounced-value'
import { cn } from '@/lib/utils'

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
  // MF1: undefined = all images, NO_FOLDER = not in a folder, else a folder id.
  const [folder, setFolder] = useState<string | undefined>(undefined)
  const folders = useMediaFoldersQuery()
  const folderList = folders.data?.folders ?? []
  const activeFolder = folderList.find((f) => f.id === folder)
  const media = useMediaQuery({ page, search: debounced || undefined, per_page: 24, folder })
  const remove = useDeleteMediaMutation()
  const removeFolder = useDeleteMediaFolderMutation()
  const [editing, setEditing] = useState<MediaItem | null>(null)
  const [deleting, setDeleting] = useState<MediaItem | null>(null)
  const [picture, setPicture] = useState<MediaItem | null>(null)
  const [naming, setNaming] = useState<{ folder?: MediaFolder } | null>(null)
  const [deletingFolder, setDeletingFolder] = useState<MediaFolder | null>(null)
  const [selected, setSelected] = useState<string[]>([])
  const [moving, setMoving] = useState<{ ids: string[]; current?: string | null } | null>(null)
  const canMove = folderList.length > 0
  // The open folder was deleted (here or elsewhere): back to all images.
  if (folder && folder !== NO_FOLDER && folders.data && !activeFolder) {
    setFolder(undefined)
    setSelected([])
  }

  const openFolder = (next: string | undefined) => {
    setFolder(next)
    setPage(1)
    setSelected([])
  }
  const toggle = (id: string) => {
    if (selected.includes(id)) setSelected(selected.filter((x) => x !== id))
    else if (selected.length >= MEDIA_MOVE_MAX) toast.error(t('media.move.limit', { max: MEDIA_MOVE_MAX }))
    else setSelected([...selected, id])
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('media.title')} description={t('media.description')} />

      <PagePart id="table">
        <div className="grid gap-6 lg:grid-cols-[14rem_minmax(0,1fr)]">
          <FolderNav data={folders.data} value={folder} onChange={openFolder} onNew={() => setNaming({})} />

          <div className="flex min-w-0 flex-col gap-6">
            {activeFolder && (
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="mr-auto truncate text-lg font-semibold" title={activeFolder.name}>{activeFolder.name}</h2>
                <Button type="button" variant="outline" size="sm" onClick={() => setNaming({ folder: activeFolder })}><PencilIcon data-icon="inline-start" /> {t('media.folders.rename')}</Button>
                <Button type="button" variant="outline" size="sm" onClick={() => setDeletingFolder(activeFolder)}><Trash2Icon data-icon="inline-start" /> {t('media.folders.delete')}</Button>
              </div>
            )}

            <PageItem id="upload"><UploadZone folderId={activeFolder?.id} /></PageItem>

            <PageItem id="search">
              {(words) => (
                <div className="relative max-w-sm">
                  <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    className="pl-8"
                    placeholder={words(t('media.search.placeholder'))}
                    aria-label={words(t('media.search.label'))}
                    value={search}
                    onChange={(e) => {
                      setSearch(e.target.value)
                      setPage(1)
                    }}
                  />
                </div>
              )}
            </PageItem>

            {media.isPending ? (
              <LoadingState rows={4} label={t('media.loading')} />
            ) : media.error ? (
              <ErrorState error={media.error} onRetry={() => media.refetch()} />
            ) : !media.data.items.length ? (
              debounced ? (
                <EmptyState title={t('media.empty.noMatch')} />
              ) : folder ? (
                <EmptyState title={t('media.empty.folder')} description={t('media.empty.folderHint')} />
              ) : (
                <EmptyState title={t('media.empty.none')} description={t('media.empty.upload')} />
              )
            ) : (
              <>
                {selected.length > 0 && (
                  <div role="region" aria-label={t('media.move.selected', { count: selected.length })} className="flex flex-wrap items-center gap-2 rounded-md border bg-muted/50 px-3 py-2 text-sm">
                    <span className="mr-auto font-medium">{t('media.move.selected', { count: selected.length })}</span>
                    <Button type="button" size="sm" onClick={() => setMoving({ ids: selected, current: folder === NO_FOLDER ? null : folder })}>
                      <FolderInputIcon data-icon="inline-start" /> {t('media.move.action')}
                    </Button>
                    <Button type="button" variant="ghost" size="sm" onClick={() => setSelected([])}>{t('media.move.clear')}</Button>
                  </div>
                )}
                <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6" aria-label={t('media.images')}>
                  {media.data.items.map((m) => (
                    <li key={m.id} className={cn('relative flex flex-col overflow-hidden rounded-md border bg-card', selected.includes(m.id) && 'ring-2 ring-primary')}>
                      {canMove && (
                        <Checkbox
                          className="absolute top-2 left-2 z-10 bg-background"
                          checked={selected.includes(m.id)}
                          onCheckedChange={() => toggle(m.id)}
                          aria-label={t('media.move.selectOf', { name: m.original_name })}
                        />
                      )}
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
                          {canMove && (
                            <Button variant="ghost" size="icon-sm" aria-label={t('media.move.of', { name: m.original_name })} onClick={() => setMoving({ ids: [m.id], current: m.folder_id ?? null })}><FolderInputIcon /></Button>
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
          </div>
        </div>
      </PagePart>

      <AltTextDialog item={editing} onClose={() => setEditing(null)} />
      <ImageEditorDialog item={picture} onClose={() => setPicture(null)} />
      <FolderNameDialog open={naming !== null} folder={naming?.folder} onClose={() => setNaming(null)} onSaved={(saved) => !naming?.folder && openFolder(saved.id)} />
      <MoveToFolderDialog ids={moving?.ids ?? []} current={moving?.current} folders={folderList} onClose={() => setMoving(null)} onMoved={() => setSelected([])} />

      <ConfirmDialog
        open={deletingFolder !== null}
        onOpenChange={(open) => !open && setDeletingFolder(null)}
        title={t('media.folders.deleteTitle', { name: deletingFolder?.name ?? '' })}
        description={t('media.folders.deleteDescription', { count: deletingFolder?.media_count ?? 0 })}
        confirmLabel={t('media.folders.delete')}
        pending={removeFolder.isPending}
        onConfirm={() =>
          deletingFolder &&
          removeFolder.mutate(deletingFolder.id, {
            onSuccess: () => {
              toast.success(t('media.folders.deleted', { name: deletingFolder.name }))
              if (folder === deletingFolder.id) openFolder(undefined)
            },
            onError: (e) => toast.error(errorMessage(e)),
            onSettled: () => setDeletingFolder(null),
          })
        }
      />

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
