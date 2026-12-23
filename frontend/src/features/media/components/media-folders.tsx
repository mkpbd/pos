import { useId, useState } from 'react'
import { FolderIcon, FolderPlusIcon, ImagesIcon, InboxIcon, Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { FormField } from '@/components/common/form-field'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { MEDIA_FOLDER_NAME_MAX, NO_FOLDER, useMoveMediaMutation, useSaveMediaFolderMutation, type MediaFolder, type MediaFolders } from '@/features/media/api'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'
import { cn } from '@/lib/utils'

const selectClass =
  'h-9 w-full min-w-0 rounded-md border border-input bg-background px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50'

/**
 * MF1: the folder list of the library page — All images, Not in a folder, then each folder with
 * its count. A row on small screens, a column beside the images on large ones.
 */
export function FolderNav({ data, value, onChange, onNew }: { data: MediaFolders | undefined; value: string | undefined; onChange: (folder: string | undefined) => void; onNew?: () => void }) {
  const t = useT()
  const items: { key: string | undefined; label: string; count: number | undefined; icon: typeof FolderIcon }[] = [
    { key: undefined, label: t('media.folders.all'), count: data?.total, icon: ImagesIcon },
    { key: NO_FOLDER, label: t('media.folders.none'), count: data?.unfiled, icon: InboxIcon },
    ...(data?.folders ?? []).map((f) => ({ key: f.id, label: f.name, count: f.media_count, icon: FolderIcon })),
  ]

  return (
    <nav aria-label={t('media.folders.label')} className="flex flex-col gap-2">
      <ul className="flex flex-wrap gap-1 lg:flex-col">
        {items.map((item) => {
          const active = item.key === value
          const Icon = item.icon
          return (
            <li key={item.key ?? 'all'} className="min-w-0">
              <button
                type="button"
                aria-current={active ? 'true' : undefined}
                onClick={() => onChange(item.key)}
                className={cn(
                  'flex w-full min-w-0 items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none',
                  active && 'bg-muted font-medium',
                )}
              >
                <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="truncate" title={item.label}>{item.label}</span>
                {item.count !== undefined && <span className="ml-auto pl-2 text-xs text-muted-foreground tabular-nums">{item.count}</span>}
              </button>
            </li>
          )
        })}
      </ul>
      {onNew && (
        <Button type="button" variant="outline" size="sm" className="self-start" onClick={onNew}>
          <FolderPlusIcon data-icon="inline-start" /> {t('media.folders.new')}
        </Button>
      )}
    </nav>
  )
}

/** MF1: the picker's folder filter (shown once the library has folders). */
export function FolderFilter({ folders, value, onChange }: { folders: MediaFolder[]; value: string | undefined; onChange: (folder: string | undefined) => void }) {
  const t = useT()
  const id = useId()
  return (
    <div className="flex items-center gap-2">
      <label htmlFor={id} className="text-sm text-muted-foreground">{t('media.folders.filter')}</label>
      <select id={id} className={cn(selectClass, 'w-auto max-w-56')} value={value ?? ''} onChange={(e) => onChange(e.target.value || undefined)}>
        <option value="">{t('media.folders.allFolders')}</option>
        <option value={NO_FOLDER}>{t('media.folders.none')}</option>
        {folders.map((f) => (
          <option key={f.id} value={f.id}>{f.name}</option>
        ))}
      </select>
    </div>
  )
}

/** MF1: create (no `folder`) or rename a folder. */
export function FolderNameDialog({ open, folder, onClose, onSaved }: { open: boolean; folder?: MediaFolder; onClose: () => void; onSaved?: (folder: MediaFolder) => void }) {
  const t = useT()
  const save = useSaveMediaFolderMutation()
  const [name, setName] = useState('')
  const [seededFor, setSeededFor] = useState<string | null>(null)
  const seed = open ? (folder?.id ?? 'new') : null
  if (seed !== seededFor) {
    setSeededFor(seed)
    setName(folder?.name ?? '')
    save.reset()
  }

  const submit = () => {
    const value = name.trim()
    if (!value) return
    save.mutate(
      { id: folder?.id, name: value },
      {
        onSuccess: (saved) => {
          toast.success(folder ? t('media.folders.renamed', { name: saved.name }) : t('media.folders.created', { name: saved.name }))
          onSaved?.(saved)
          onClose()
        },
      },
    )
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{folder ? t('media.folders.renameTitle') : t('media.folders.newTitle')}</DialogTitle>
          <DialogDescription>{t('media.folders.nameDescription')}</DialogDescription>
        </DialogHeader>
        <form
          id="media-folder-form"
          onSubmit={(e) => {
            e.preventDefault()
            submit()
          }}
        >
          <FormField label={t('media.folders.name')} hint={`${name.length}/${MEDIA_FOLDER_NAME_MAX}`} error={save.error ? errorMessage(save.error) : undefined}>
            <Input autoFocus maxLength={MEDIA_FOLDER_NAME_MAX} value={name} onChange={(e) => setName(e.target.value)} />
          </FormField>
        </form>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" form="media-folder-form" disabled={save.isPending || !name.trim()}>
            {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            {folder ? t('common.save') : t('media.folders.create')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** MF1: move one or more pictures to a folder, or out of every folder. */
export function MoveToFolderDialog({ ids, current, folders, onClose, onMoved }: { ids: string[]; current?: string | null; folders: MediaFolder[]; onClose: () => void; onMoved?: () => void }) {
  const t = useT()
  const id = useId()
  const move = useMoveMediaMutation()
  const open = ids.length > 0
  const [target, setTarget] = useState('')
  const [seededFor, setSeededFor] = useState<string | null>(null)
  const seed = open ? ids.join(',') : null
  if (seed !== seededFor) {
    setSeededFor(seed)
    // Default: another folder than the one the picture is in.
    setTarget(folders.find((f) => f.id !== current)?.id ?? NO_FOLDER)
  }

  const submit = () => {
    const folderId = target === NO_FOLDER ? null : target
    const name = folders.find((f) => f.id === folderId)?.name ?? t('media.folders.none')
    move.mutate(
      { ids, folderId },
      {
        onSuccess: () => {
          toast.success(t('media.move.done', { count: ids.length, folder: name }))
          onMoved?.()
          onClose()
        },
        onError: (e) => toast.error(errorMessage(e)),
      },
    )
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('media.move.title', { count: ids.length })}</DialogTitle>
          <DialogDescription>{t('media.move.description')}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          <label htmlFor={id} className="text-sm font-medium">{t('media.move.to')}</label>
          <select id={id} className={selectClass} value={target} onChange={(e) => setTarget(e.target.value)}>
            {folders.map((f) => (
              <option key={f.id} value={f.id}>{f.name}</option>
            ))}
            <option value={NO_FOLDER}>{t('media.folders.none')}</option>
          </select>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="button" disabled={move.isPending} onClick={submit}>
            {move.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            {t('media.move.confirm')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
