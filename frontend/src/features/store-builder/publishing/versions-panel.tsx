import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { BookmarkPlusIcon, CalendarClockIcon, ClipboardCheckIcon, ColumnsIcon, ExternalLinkIcon, HistoryIcon, Loader2Icon, PencilIcon, Trash2Icon, XIcon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ApiError } from '@/lib/api/client'
import { cn } from '@/lib/utils'
import type { CanvasSurroundings } from '@/storefront/builder/canvas/protocol'
import type { CanvasThemeSettings } from '@/storefront/builder/canvas/theme-override'
import type { StorefrontBootstrap } from '@/storefront/types'
import { useCurrentUserQuery } from '@/features/auth/api'
import { errorMessage } from '@/i18n/api-errors'
import { translate, useT } from '@/i18n/use-i18n'
import { designKey, useAppDesign, useDesignT } from '../app-design-context'
import { formatStoreTime } from './schedule-time'
import {
  CHECKPOINT_LIMIT,
  VERSION_LIMIT,
  deleteCheckpoint,
  fetchCompare,
  fetchLiveRender,
  fetchVersionRender,
  publishingKeys,
  renameVersion,
  saveCheckpoint,
  useVersionEntries,
  VERSION_NAME_MAX,
  type CompareSide,
  type RenderPayload,
  type VersionEntry,
} from '../publishing-api'
import { SideBySide, type ChangesState, type Side } from './side-by-side'
import { entryTitle } from './version-names'
import { ActivityList } from '../collab/activity-list'

/*
 * B11 version history: published versions and the draft's named copies ("checkpoints"), newest
 * first. Each can be renamed, compared side by side with the draft (or anything else) and restored
 * into the draft. "Save a named copy" keeps the draft as it is now without publishing it.
 */

/** What compare and restore need from the editor. */
export type CompareSupport = {
  /** U1: the page the compared canvases run on (default: the store's canvas). */
  src?: string
  bootstrap: StorefrontBootstrap
  surroundings: CanvasSurroundings
  emptyText?: string
  theme?: CanvasThemeSettings | null
  /** The draft as the editor draws it now. */
  draft: () => RenderPayload
  typeLabel: (type: string) => string
}

type Props = {
  documentId: string
  open: boolean
  onOpenChange: (open: boolean) => void
  liveVersionId: string | null
  /** The live page on the store, or null without a store address. */
  liveUrl: string | null
  canRestore: boolean
  /** Rename and save named copies. */
  canManage?: boolean
  onRestore: (entry: VersionEntry) => Promise<void>
  /** Saves the editor's latest changes first (named copies and compares use the saved draft). */
  flush?: () => Promise<boolean>
  compare?: CompareSupport
  /** B16: an Activity tab (what happened to the page, in plain words). */
  activity?: boolean
}

function RenameForm({ entry, onDone, documentId }: { entry: VersionEntry; onDone: () => void; documentId: string }) {
  const queryClient = useQueryClient()
  const [value, setValue] = useState(entry.name ?? '')
  const [busy, setBusy] = useState(false)
  const id = useId()
  const t = useT()
  const save = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    try {
      await renameVersion(documentId, entry.id, value.trim() || null)
      await queryClient.invalidateQueries({ queryKey: publishingKeys.versions(documentId) })
      toast.success(t(value.trim() ? 'builderPanels.versions.nameSaved' : 'builderPanels.versions.nameRemoved'))
      onDone()
    } catch (error) {
      toast.error(error instanceof Error ? errorMessage(error) : t('builderPanels.versions.nameFailed'))
    } finally {
      setBusy(false)
    }
  }
  return (
    <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => void save(e)}>
      <Label htmlFor={id} className="sr-only">
        {t('builderPanels.versions.nameFor', { subject: entry.kind === 'version' && entry.number !== null ? t('builderPanels.versions.version', { number: String(entry.number) }) : t('builderPanels.versions.thisCopy') })}
      </Label>
      <Input
        id={id}
        value={value}
        maxLength={VERSION_NAME_MAX}
        autoFocus
        className="h-8 w-56"
        placeholder={t('builderPanels.versions.namePlaceholder')}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            onDone()
          }
        }}
      />
      <Button type="submit" size="sm" disabled={busy}>
        {busy && <Loader2Icon className="animate-spin" aria-hidden />} {t('builderPanels.versions.saveName')}
      </Button>
      <Button type="button" size="sm" variant="ghost" onClick={onDone}>
        {t('common.cancel')}
      </Button>
    </form>
  )
}

function CheckpointForm({ documentId, count, flush }: { documentId: string; count: number; flush?: () => Promise<boolean> }) {
  const queryClient = useQueryClient()
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const id = useId()
  const t = useDesignT()
  const save = async (event: FormEvent) => {
    event.preventDefault()
    const trimmed = name.trim()
    if (!trimmed) {
      setError(t('builderPanels.versions.copyNameMissing'))
      return
    }
    setBusy(true)
    setError(null)
    try {
      if (flush && !(await flush())) {
        setError(t('builderPanels.versions.notSavedYet'))
        return
      }
      await saveCheckpoint(documentId, trimmed)
      await queryClient.invalidateQueries({ queryKey: publishingKeys.versions(documentId) })
      setName('')
      toast.success(t('builderPanels.versions.copySaved', { name: trimmed }))
    } catch (e) {
      setError(
        e instanceof ApiError && e.code === 'CHECKPOINT_LIMIT'
          ? t('builderPanels.versions.copyLimit', { limit: String(CHECKPOINT_LIMIT) })
          : e instanceof Error
            ? errorMessage(e)
            : t('builderPanels.versions.copyFailed'),
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <form className="flex flex-col gap-1.5 rounded-md border bg-muted/30 p-3" onSubmit={(e) => void save(e)} noValidate>
      <Label htmlFor={id}>{t('builderPanels.versions.copyLabel')}</Label>
      <p id={`${id}-hint`} className="text-xs text-muted-foreground">
        {t('builderPanels.versions.copyHint', { limit: String(CHECKPOINT_LIMIT) })}
        {count >= CHECKPOINT_LIMIT && t('builderPanels.versions.copyHintFull')}
      </p>
      <div className="flex flex-wrap gap-2">
        <Input
          id={id}
          value={name}
          maxLength={VERSION_NAME_MAX}
          placeholder={t('builderPanels.versions.copyPlaceholder')}
          className="h-9 min-w-0 flex-1"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-hint ${id}-error` : `${id}-hint`}
          onChange={(e) => {
            setName(e.target.value)
            setError(null)
          }}
        />
        <Button type="submit" variant="outline" disabled={busy}>
          {busy ? <Loader2Icon className="animate-spin" aria-hidden /> : <BookmarkPlusIcon aria-hidden />} {t('builderPanels.versions.saveCopy')}
        </Button>
      </div>
      {error && (
        <p id={`${id}-error`} role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </form>
  )
}

export function VersionHistoryDialog({ documentId, open, onOpenChange, liveVersionId, liveUrl, canRestore, canManage = true, onRestore, flush, compare, activity = false }: Props) {
  const [tab, setTab] = useState<'versions' | 'activity'>('versions')
  const t = useDesignT()
  // B16: "See version N" from the activity: the versions tab, that row scrolled to and focused.
  const [highlight, setHighlight] = useState<string | null>(null)
  const listRef = useRef<HTMLUListElement | null>(null)
  const focusPending = useRef<string | null>(null)
  /** Focuses the row asked for once the list is there (the tab's content mounts a moment later). */
  const focusRow = (list: HTMLUListElement | null) => {
    listRef.current = list
    const id = focusPending.current
    if (!id || !list) return
    const row = list.querySelector<HTMLElement>(`[data-version-id="${CSS.escape(id)}"]`)
    if (!row) return
    focusPending.current = null
    row.scrollIntoView({ block: 'nearest' })
    // The Activity button goes away under the focus and the dialog's focus trap then focuses the
    // dialog itself: for a moment, put the focus back on the row whenever it lands there or nowhere.
    const dialog = row.closest<HTMLElement>('[role="dialog"]')
    let ticks = 0
    const keep = () => {
      const active = document.activeElement
      if (active === null || active === document.body || active === dialog) row.focus()
      if (++ticks < 10) setTimeout(keep, 30)
    }
    keep()
  }
  useEffect(() => {
    if (tab === 'versions') focusRow(listRef.current)
  })
  const showVersion = (id: string) => {
    focusPending.current = id
    setHighlight(id)
    setTab('versions')
  }
  const versions = useVersionEntries(documentId, open)
  const timeZone = useCurrentUserQuery().data?.organization?.timezone
  const [restoring, setRestoring] = useState<VersionEntry | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<VersionEntry | null>(null)
  const queryClient = useQueryClient()
  const [comparing, setComparing] = useState<{ left: CompareSide; right: CompareSide } | null>(null)
  const [busy, setBusy] = useState(false)
  const entries = versions.data ?? []
  const checkpoints = entries.filter((e) => e.kind === 'checkpoint').length

  const restoreLabel = (entry: VersionEntry) => (entry.kind === 'version' && entry.number !== null ? t('builderPanels.versions.version', { number: String(entry.number) }) : t('builderPanels.versions.quoted', { name: entryTitle(entry) }))

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <HistoryIcon className="size-5" aria-hidden /> {t('builderPanels.versions.title')}
            </DialogTitle>
            <DialogDescription>{t('builderPanels.versions.text', { limit: String(VERSION_LIMIT) })}</DialogDescription>
          </DialogHeader>
          <VersionTabs activity={activity} tab={tab} onTab={setTab} activityPanel={<ActivityList documentId={documentId} enabled={open && tab === 'activity'} timeZone={timeZone} onShowVersion={showVersion} />}>
          {canManage && <CheckpointForm documentId={documentId} count={checkpoints} flush={flush} />}
          {versions.isPending ? (
            <LoadingState rows={3} label={t('builderPanels.versions.loading')} />
          ) : versions.error ? (
            <ErrorState title={t('builderPanels.versions.loadError')} error={versions.error} onRetry={() => void versions.refetch()} />
          ) : entries.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">{t('builderPanels.versions.empty')}</p>
          ) : (
            <ul ref={focusRow} className="max-h-[55vh] divide-y overflow-y-auto" aria-label={t('builderPanels.versions.list')}>
              {entries.map((entry) => {
                const live = entry.kind === 'version' && entry.id === liveVersionId
                const title = entryTitle(entry)
                const numbered = entry.kind === 'version' && entry.number !== null
                const subject = numbered ? t('builderPanels.versions.version', { number: String(entry.number) }) : t('builderPanels.versions.theCopy', { name: title })
                return (
                  <li
                    key={entry.id}
                    tabIndex={-1}
                    data-version-id={entry.id}
                    className={cn('flex flex-wrap items-center gap-3 py-3 outline-none', highlight === entry.id && 'rounded-lg bg-info/10 px-2 ring-2 ring-info/40')}
                    data-testid={numbered ? `version-${entry.number}` : `checkpoint-${entry.id}`}
                  >
                    <div className="min-w-0 flex-1">
                      {renaming === entry.id ? (
                        <RenameForm entry={entry} documentId={documentId} onDone={() => setRenaming(null)} />
                      ) : (
                        <p className="flex flex-wrap items-center gap-2 font-medium">
                          <span className="break-words">{title}</span>
                          {live && <Badge variant="success">{t('builderPanels.versions.live')}</Badge>}
                          {entry.kind === 'checkpoint' && <Badge variant="soft">{t('builderPanels.versions.copyBadge')}</Badge>}
                          {entry.via === 'scheduled' && (
                            <Badge variant="info">
                              <CalendarClockIcon aria-hidden /> {t('builderPanels.versions.onSchedule')}
                            </Badge>
                          )}
                          {entry.via === 'review' && (
                            <Badge variant="info">
                              <ClipboardCheckIcon aria-hidden /> {t('builderPanels.versions.approved')}
                            </Badge>
                          )}
                          {canManage && (
                            <Button type="button" variant="ghost" size="icon-sm" aria-label={t('builderPanels.versions.renameAria', { subject })} title={t('builderPanels.versions.rename')} onClick={() => setRenaming(entry.id)}>
                              <PencilIcon />
                            </Button>
                          )}
                        </p>
                      )}
                      <p className="text-sm text-muted-foreground">
                        {entry.name && numbered && t('builderPanels.versions.numberPrefix', { number: String(entry.number) })}
                        {formatStoreTime(entry.published_at ?? entry.created_at, timeZone)}
                        {entry.created_by?.name && ` · ${entry.created_by.name}`}
                      </p>
                      {entry.note && <p className="mt-0.5 text-sm">{entry.note}</p>}
                    </div>
                    <div className="flex flex-wrap items-center gap-1">
                      {live && liveUrl && (
                        <Button variant="outline" size="sm" asChild>
                          <a href={liveUrl} target="_blank" rel="noopener noreferrer" aria-label={t('builderPanels.versions.viewAria', { number: String(entry.number) })}>
                            <ExternalLinkIcon aria-hidden /> {t('builderPanels.versions.view')}
                          </a>
                        </Button>
                      )}
                      {compare && (
                        <Button
                          variant="outline"
                          size="sm"
                          aria-label={t('builderPanels.versions.compareAria', { subject })}
                          onClick={() => {
                            void flush?.()
                            setComparing({ left: entry.id, right: 'draft' })
                          }}
                        >
                          <ColumnsIcon aria-hidden /> {t('builderPanels.versions.compare')}
                        </Button>
                      )}
                      {canRestore && (
                        <Button variant="outline" size="sm" onClick={() => setRestoring(entry)} aria-label={t('builderPanels.versions.restoreAria', { subject: restoreLabel(entry) })}>
                          {t('builderPanels.versions.restore')}
                        </Button>
                      )}
                      {canManage && entry.kind === 'checkpoint' && (
                        <Button variant="ghost" size="icon-sm" aria-label={t('builderPanels.versions.deleteAria', { subject })} title={t('builderPanels.versions.deleteTitleHint')} onClick={() => setDeleting(entry)}>
                          <Trash2Icon />
                        </Button>
                      )}
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
          </VersionTabs>
        </DialogContent>
      </Dialog>
      {compare && comparing && (
        <CompareDialog
          documentId={documentId}
          entries={entries}
          liveVersionId={liveVersionId}
          initial={comparing}
          support={compare}
          canRestore={canRestore}
          onRestore={(entry) => setRestoring(entry)}
          onClose={() => setComparing(null)}
        />
      )}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(next) => !next && setDeleting(null)}
        title={t('builderPanels.versions.deleteTitle', { name: deleting ? entryTitle(deleting) : '' })}
        description={t('builderPanels.versions.deleteBody')}
        confirmLabel={t('builderPanels.versions.delete')}
        pending={busy}
        onConfirm={() => {
          if (!deleting) return
          setBusy(true)
          void deleteCheckpoint(documentId, deleting.id)
            .then(() => {
              toast.success(translate('builderPanels.versions.deleted'))
              return queryClient.invalidateQueries({ queryKey: publishingKeys.versions(documentId) })
            })
            .catch((error: unknown) => toast.error(error instanceof Error ? errorMessage(error) : translate('builderPanels.versions.deleteFailed')))
            .finally(() => {
              setBusy(false)
              setDeleting(null)
            })
        }}
      />
      <ConfirmDialog
        open={restoring !== null}
        onOpenChange={(next) => !next && setRestoring(null)}
        title={t('builderPanels.versions.restoreTitle', { subject: restoring ? restoreLabel(restoring) : '' })}
        description={t('builderPanels.versions.restoreBody')}
        confirmLabel={t('builderPanels.versions.restoreConfirm')}
        pending={busy}
        onConfirm={() => {
          if (!restoring) return
          setBusy(true)
          void onRestore(restoring).finally(() => {
            setBusy(false)
            setRestoring(null)
            setComparing(null)
          })
        }}
      />
    </>
  )
}

/** B16: "Versions" and "Activity" tabs (just the versions without the activity). */
function VersionTabs({ activity, tab, onTab, activityPanel, children }: { activity: boolean; tab: 'versions' | 'activity'; onTab: (tab: 'versions' | 'activity') => void; activityPanel: ReactNode; children: ReactNode }) {
  const t = useT()
  if (!activity) return <>{children}</>
  return (
    <Tabs value={tab} onValueChange={(value) => onTab(value as 'versions' | 'activity')} className="min-w-0 gap-3">
      <TabsList className="w-full">
        <TabsTrigger value="versions">{t('builderPanels.versions.tabVersions')}</TabsTrigger>
        <TabsTrigger value="activity">{t('builderPanels.versions.tabActivity')}</TabsTrigger>
      </TabsList>
      <TabsContent value="versions" className="flex min-w-0 flex-col gap-4">
        {children}
      </TabsContent>
      <TabsContent value="activity" className="min-w-0">
        {activityPanel}
      </TabsContent>
    </Tabs>
  )
}

/* ---------------------------------------------------------------- compare ------------------- */

function sideName(side: CompareSide, entries: VersionEntry[], liveVersionId: string | null): string {
  if (side === 'draft') return translate('builderPanels.versions.yourDraft')
  if (side === 'live') return translate('builderPanels.versions.liveNow')
  const entry = entries.find((e) => e.id === side)
  if (!entry) return translate('builderPanels.versions.someVersion')
  const live = entry.id === liveVersionId ? translate('builderPanels.versions.liveSuffix') : ''
  return entry.kind === 'version' && entry.number !== null && entry.name ? translate('builderPanels.versions.namedNumber', { name: entry.name, number: String(entry.number), live }) : `${entryTitle(entry)}${live}`
}

/** The render payload of one side: the editor's draft, the live version or a version / copy. */
function useSide(documentId: string, side: CompareSide, draft: () => RenderPayload): Side {
  const query = useQuery({
    queryKey: publishingKeys.render(documentId, side),
    queryFn: ({ signal }) => (side === 'live' ? fetchLiveRender(documentId, signal) : fetchVersionRender(documentId, side, signal)),
    enabled: side !== 'draft',
    staleTime: 5 * 60_000,
  })
  const [draftPayload] = useState(draft)
  const app = useAppDesign()
  if (side === 'draft') return { status: 'ready', payload: draftPayload }
  if (query.isPending) return { status: 'loading' }
  if (query.error) return { status: 'error', error: query.error, retry: () => void query.refetch() }
  if (query.data === null) return { status: 'empty', text: translate(designKey('builderPanels.versions.notLive', app)) }
  return { status: 'ready', payload: query.data }
}

function SidePicker({ label, value, onChange, entries, liveVersionId }: { label: string; value: CompareSide; onChange: (value: CompareSide) => void; entries: VersionEntry[]; liveVersionId: string | null }) {
  const id = useId()
  const t = useT()
  return (
    <div className="flex items-center gap-2">
      <Label htmlFor={id} className="text-sm whitespace-nowrap">
        {label}
      </Label>
      <select
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-8 max-w-64 min-w-0 rounded-md border bg-transparent px-2 text-sm shadow-xs outline-none focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
      >
        <option value="draft">{t('builderPanels.versions.yourDraft')}</option>
        {liveVersionId && <option value="live">{t('builderPanels.versions.liveNow')}</option>}
        {entries.map((entry) => (
          <option key={entry.id} value={entry.id}>
            {sideName(entry.id, entries, liveVersionId)}
            {entry.kind === 'checkpoint' ? t('builderPanels.versions.copySuffix') : ''}
          </option>
        ))}
      </select>
    </div>
  )
}

function CompareDialog({ documentId, entries, liveVersionId, initial, support, canRestore, onRestore, onClose }: {
  documentId: string
  entries: VersionEntry[]
  liveVersionId: string | null
  initial: { left: CompareSide; right: CompareSide }
  support: CompareSupport
  canRestore: boolean
  onRestore: (entry: VersionEntry) => void
  onClose: () => void
}) {
  const t = useT()
  const [left, setLeft] = useState(initial.left)
  const [right, setRight] = useState(initial.right)
  const leftSide = useSide(documentId, left, support.draft)
  const rightSide = useSide(documentId, right, support.draft)
  const changes = useQuery({
    queryKey: publishingKeys.compare(documentId, left, right),
    queryFn: ({ signal }) => fetchCompare(documentId, left, right, signal),
    enabled: left !== right,
    staleTime: 0,
  })
  const changesState: ChangesState =
    left === right
      ? { status: 'ready', result: { added: [], removed: [], changed: [], moved: [], device_moved: [] } }
      : changes.isPending
        ? { status: 'loading' }
        : changes.error
          ? { status: 'error', error: changes.error, retry: () => void changes.refetch() }
          : { status: 'ready', result: changes.data }
  const restorable = entries.find((e) => e.id === left) ?? null

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent showCloseButton={false} className="flex h-[100dvh] max-h-none w-screen max-w-none flex-col gap-0 rounded-none p-0 sm:max-w-none" data-testid="compare-dialog">
        <DialogHeader className="flex flex-row flex-wrap items-center gap-3 border-b px-4 py-2">
          <DialogTitle className="mr-auto flex items-center gap-2 text-base">
            <ColumnsIcon className="size-5" aria-hidden /> {t('builderPanels.versions.compareTitle')}
          </DialogTitle>
          <DialogDescription className="sr-only">{t('builderPanels.versions.compareText')}</DialogDescription>
          <SidePicker label={t('builderPanels.versions.before')} value={left} onChange={setLeft} entries={entries} liveVersionId={liveVersionId} />
          <SidePicker label={t('builderPanels.versions.after')} value={right} onChange={setRight} entries={entries} liveVersionId={liveVersionId} />
          {canRestore && restorable && (
            <Button type="button" variant="outline" size="sm" onClick={() => onRestore(restorable)}>
              {t('builderPanels.versions.restoreBefore')}
            </Button>
          )}
          <Button type="button" variant="ghost" size="icon-sm" aria-label={t('builderPanels.versions.closeCompare')} onClick={onClose}>
            <XIcon />
          </Button>
        </DialogHeader>
        <SideBySide
          src={support.src}
          bootstrap={support.bootstrap}
          surroundings={support.surroundings}
          emptyText={support.emptyText}
          theme={support.theme}
          typeLabel={support.typeLabel}
          left={{ title: <span className="truncate">{t('builderPanels.versions.beforeSide', { name: sideName(left, entries, liveVersionId) })}</span>, label: t('builderPanels.versions.beforeSide', { name: sideName(left, entries, liveVersionId) }), side: leftSide }}
          right={{ title: <span className="truncate">{t('builderPanels.versions.afterSide', { name: sideName(right, entries, liveVersionId) })}</span>, label: t('builderPanels.versions.afterSide', { name: sideName(right, entries, liveVersionId) }), side: rightSide }}
          changes={changesState}
        />
      </DialogContent>
    </Dialog>
  )
}
