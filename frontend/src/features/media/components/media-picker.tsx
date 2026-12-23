import { useState } from 'react'
import { CheckIcon, CropIcon, ImageIcon, SearchIcon, XIcon } from 'lucide-react'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { useCan } from '@/features/auth/use-auth'
import { isEditable, NO_FOLDER, useCanBrowseMedia, useMediaFoldersQuery, useMediaLookup, useMediaQuery, type MediaItem } from '@/features/media/api'
import { ImageEditorDialog } from '@/features/media/components/image-editor-dialog'
import { FolderFilter } from '@/features/media/components/media-folders'
import { UploadZone } from '@/features/media/components/upload-zone'
import { useT } from '@/i18n/use-i18n'
import { useDebouncedValue } from '@/lib/use-debounced-value'
import { cn } from '@/lib/utils'

type PickerProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  multiple?: boolean
  /** Currently chosen ids (pre-selected when the dialog opens). */
  selected: string[]
  /** Upper bound for multiple selection. */
  max?: number
  onConfirm: (ids: string[]) => void
}

/** Choose one or several images from the media library, or upload new ones on the spot (AC0: uploading and editing need `media.manage`). */
export function MediaPicker({ open, onOpenChange, title, multiple = false, selected, max, onConfirm }: PickerProps) {
  const t = useT()
  const canManage = useCan()('media.manage')
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const debounced = useDebouncedValue(search, 300)
  const [chosen, setChosen] = useState<string[]>(selected)
  const [wasOpen, setWasOpen] = useState(open)
  // MF1: filter by folder once the library has folders; uploads go into the chosen folder.
  const [folder, setFolder] = useState<string | undefined>(undefined)
  const folders = useMediaFoldersQuery()
  const folderList = folders.data?.folders ?? []
  const media = useMediaQuery({ page, search: debounced || undefined, per_page: 24, folder })

  // Re-seed the selection each time the dialog opens.
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) setChosen(selected)
  }

  const toggle = (id: string) => {
    if (!multiple) {
      setChosen([id])
      return
    }
    setChosen((current) => (current.includes(id) ? current.filter((x) => x !== id) : max && current.length >= max ? current : [...current, id]))
  }

  // B11: "Edit picture" for the one chosen image; a saved copy takes its place in the selection.
  const [editing, setEditing] = useState<MediaItem | null>(null)
  const lookup = useMediaLookup(open && chosen.length === 1 ? chosen : [])
  const chosenId = chosen.length === 1 ? chosen[0] : undefined
  const chosenItem = chosenId ? (media.data?.items.find((m) => m.id === chosenId) ?? lookup.byId.get(chosenId)) : undefined
  const onEdited = (saved: MediaItem, mode: 'copy' | 'replace' | 'focal') => {
    if (mode === 'copy' && editing) setChosen((current) => current.map((id) => (id === editing.id ? saved.id : id)))
  }

  const onUploaded = (items: MediaItem[]) => {
    if (multiple) setChosen((current) => [...current, ...items.map((i) => i.id).filter((id) => !current.includes(id))].slice(0, max ?? Infinity))
    else if (items[0]) setChosen([items[0].id])
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{multiple ? (max ? t('media.picker.selectUpTo', { max }) : t('media.picker.selectMany')) : t('media.picker.selectOne')}</DialogDescription>
        </DialogHeader>

        {canManage && <UploadZone compact onUploaded={onUploaded} folderId={folder && folder !== NO_FOLDER ? folder : undefined} />}

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-48 flex-1">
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
          {folderList.length > 0 && (
            <FolderFilter
              folders={folderList}
              value={folder}
              onChange={(next) => {
                setFolder(next)
                setPage(1)
              }}
            />
          )}
        </div>

        {media.isPending ? (
          <LoadingState rows={2} label={t('media.loading')} />
        ) : media.error ? (
          <ErrorState error={media.error} onRetry={() => media.refetch()} />
        ) : !media.data.items.length ? (
          <EmptyState title={folder ? t('media.empty.folder') : t('media.empty.none')} description={canManage ? t('media.picker.emptyHint') : undefined} />
        ) : (
          <>
            <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6" aria-label={t('media.images')}>
              {media.data.items.map((m) => {
                const isChosen = chosen.includes(m.id)
                return (
                  <li key={m.id}>
                    <button
                      type="button"
                      aria-pressed={isChosen}
                      aria-label={m.alt || m.original_name}
                      onClick={() => toggle(m.id)}
                      className={cn('relative block aspect-square w-full overflow-hidden rounded-md border bg-muted', isChosen && 'ring-2 ring-primary ring-offset-2')}
                    >
                      <img src={m.url} srcSet={m.srcset} sizes="120px" alt="" loading="lazy" className="size-full object-contain" />
                      {isChosen && (
                        <span className="absolute top-1 right-1 rounded-full bg-primary p-0.5 text-primary-foreground">
                          <CheckIcon className="size-3" />
                        </span>
                      )}
                    </button>
                  </li>
                )
              })}
            </ul>
            <PaginationBar pagination={media.data.pagination} onPageChange={setPage} />
          </>
        )}

        <DialogFooter>
          {canManage && chosenItem && isEditable(chosenItem) && (
            <Button type="button" variant="ghost" className="sm:mr-auto" onClick={() => setEditing(chosenItem)}>
              <CropIcon data-icon="inline-start" /> {t('media.picker.editPicture')}
            </Button>
          )}
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
          <Button
            type="button"
            disabled={!multiple && chosen.length === 0}
            onClick={() => {
              onConfirm(chosen)
              onOpenChange(false)
            }}
          >
            {multiple ? t('media.picker.useMany', { count: chosen.length }) : t('media.picker.useOne')}
          </Button>
        </DialogFooter>
        <ImageEditorDialog item={editing} onClose={() => setEditing(null)} onSaved={onEdited} />
      </DialogContent>
    </Dialog>
  )
}

/** Thumbnail for a media id; ids not among the newest items show a neutral tile. */
export function MediaThumb({ id, byId, className }: { id: string; byId: Map<string, MediaItem>; className?: string }) {
  const t = useT()
  const item = byId.get(id)
  return (
    <span className={cn('flex size-16 items-center justify-center overflow-hidden rounded-md border bg-muted', className)}>
      {item ? <img src={item.url} srcSet={item.srcset} sizes="64px" alt={item.alt ?? item.original_name} className="size-full object-contain" /> : <ImageIcon className="size-5 text-muted-foreground" aria-label={t('media.thumb.selected')} />}
    </span>
  )
}

/** A single-image setting: preview, "Choose" (AC0: for those who may browse the library) and "Remove". */
export function MediaField({ value, onChange, title, disabled }: { value: string | null; onChange: (id: string | null) => void; title: string; disabled?: boolean }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const { byId } = useMediaLookup(value ? [value] : [])
  const canBrowse = useCanBrowseMedia()

  return (
    <div className="flex items-center gap-3">
      {value ? <MediaThumb id={value} byId={byId} /> : <span className="flex size-16 items-center justify-center rounded-md border border-dashed text-xs text-muted-foreground">{t('media.field.none')}</span>}
      {!disabled && (
        <div className="flex gap-2">
          {canBrowse && <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>{value ? t('common.change') : t('media.field.choose')}</Button>}
          {value && (
            <Button type="button" variant="ghost" size="sm" onClick={() => onChange(null)}>
              <XIcon data-icon="inline-start" /> {t('common.remove')}
            </Button>
          )}
        </div>
      )}
      <MediaPicker open={open} onOpenChange={setOpen} title={title} selected={value ? [value] : []} onConfirm={(ids) => onChange(ids[0] ?? null)} />
    </div>
  )
}
