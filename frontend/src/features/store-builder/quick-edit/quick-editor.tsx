import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useBlocker } from 'react-router'
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeftIcon, ChevronRightIcon, ExternalLinkIcon, ImageIcon, MonitorIcon, Redo2Icon, RocketIcon, SendIcon, Undo2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useCurrentUserQuery } from '@/features/auth/api'
import { useCan } from '@/features/auth/use-auth'
import { useBannersQuery } from '@/features/storefront/api'
import { errorMessage } from '@/i18n/api-errors'
import { translate, useI18n, useT } from '@/i18n/use-i18n'
import { ApiError } from '@/lib/api/client'
import type { BuilderMedia } from '@/storefront/builder/types'
import { builderAdminKeys, fetchDocument, publishDocument, resolvePreview, saveDraft, type CanvasContext, type ElementsMetadata } from '../api'
import { Autosave, problemCount, problemsByNode } from '../autosave'
import { replaceBanner } from '../banner-refs'
import type { NodeUpload } from '../canvas-frame'
import { PresenceBanner } from '../collab/presence-ui'
import { usePresence } from '../collab/use-presence'
import { ConflictDialog, LeaveDialog, PublishDialog } from '../dialogs'
import { elementContext, kindInfo } from '../document-kind'
import { globalKeys, useGlobalsQuery } from '../global-api'
import { referencedGlobals } from '../global-sections'
import { EDIT_LOCALES } from '../inline-edit'
import { publishInOrder, usePublishDependencies, withRun, type DependencyStatus, type PublishDependency } from '../publishing/dependencies'
import { SubmitReviewDialog } from '../publishing/review-dialogs'
import { formatStoreTime } from '../publishing/schedule-time'
import { schedulePublish, submitForReview } from '../publishing-api'
import { mediaIds } from '../render-tree'
import { useEditor, useEditorStoreApi } from '../store'
import { SaveStatus } from '../toolbar'
import { findNode } from '../tree'
import { useFileDrop } from '../use-file-drop'
import { usePageCheck } from '../use-page-check'
import { useSiteStyles } from '../use-site-styles'
import { sectionRows, type SectionRow } from './quick-model'
import { SectionSheet, TAP } from './section-sheet'

/*
 * B24d: the page builder on a phone (below 768 px) — the everyday edits to an existing page
 * without the canvas: the sections in order (show / hide, show on, show until, move, their texts
 * and pictures) and Publish. It runs on the desktop editor's machinery: the same store (undo,
 * one step per change), autosave (revision, 409 conflict, 423 lock), presence and edit lock,
 * page check, "Also publish" and approval. Designing a page stays a computer task.
 */

type Props = {
  registry: ElementsMetadata
  canvasContext: CanvasContext
  /** Opens the desktop editor in this window (after the latest changes are saved). */
  onOpenFull: () => void
  /** Tests: a different save / fetch. */
  autosaveOverrides?: { save?: typeof saveDraft; fetchDocument?: typeof fetchDocument; delay?: number }
}

const NO_RUN: { items: PublishDependency[]; status: Record<string, DependencyStatus> } = { items: [], status: {} }

export function QuickEditor({ registry, canvasContext, onOpenFull, autosaveOverrides }: Props) {
  const t = useT()
  const store = useEditorStoreApi()
  const queryClient = useQueryClient()
  const can = useCan()
  const canPublish = can('storefront.publish')
  const canManage = can('storefront.manage')
  // B11: people who may edit but not publish send the draft for approval.
  const canSubmit = canManage && !canPublish
  const me = useCurrentUserQuery().data
  const timeZone = me?.organization?.timezone

  /* ---------------------------------------------------------------- saving, lock, leaving -- */
  const autosave = useMemo(
    () =>
      new Autosave(store, {
        save: autosaveOverrides?.save ?? ((id, revision, content) => saveDraft(id, revision, content)),
        fetchDocument: autosaveOverrides?.fetchDocument ?? fetchDocument,
        delay: autosaveOverrides?.delay,
      }),
    [store, autosaveOverrides],
  )
  useEffect(() => {
    autosave.start()
    return () => autosave.stop()
  }, [autosave])
  // Phones put a browser away without warning: save when the page is hidden.
  useEffect(() => {
    const onHide = () => void autosave.flush()
    const onVisibility = () => document.visibilityState === 'hidden' && onHide()
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!autosave.pending) return
      onHide()
      event.preventDefault()
      event.returnValue = ''
    }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', onHide)
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', onHide)
      window.removeEventListener('beforeunload', onBeforeUnload)
    }
  }, [autosave])
  const [leaveOpen, setLeaveOpen] = useState(false)
  const blocker = useBlocker(({ currentLocation, nextLocation }) => autosave.pending && currentLocation.pathname !== nextLocation.pathname)
  useEffect(() => {
    if (blocker.state !== 'blocked') return
    let active = true
    void autosave.flush().then((saved) => {
      if (!active) return
      if (saved) blocker.proceed()
      else setLeaveOpen(true)
    })
    return () => {
      active = false
    }
  }, [blocker, autosave])
  // B16: one editor at a time — a phone and a computer never overwrite each other silently.
  const presence = usePresence({ store, autosave, org: me?.organization?.id ?? '', canManage, canPublish })
  const saveStatus = useEditor((s) => s.saveState.status)
  const [conflictPending, setConflictPending] = useState(false)
  const chooseConflict = (choice: 'theirs' | 'mine') => {
    setConflictPending(true)
    autosave
      .resolveConflict(choice)
      .catch((error: unknown) => toast.error(error instanceof Error ? errorMessage(error) : translate('builderEditor.load.failed')))
      .finally(() => setConflictPending(false))
  }

  /* ---------------------------------------------------------------- the page ---------------- */
  const content = useEditor((s) => s.content)
  const documentInfo = useEditor((s) => s.document)
  const localMedia = useEditor((s) => s.localMedia)
  const editLocale = useEditor((s) => s.editLocale)
  const setEditLocale = useEditor((s) => s.setEditLocale)
  const canUndo = useEditor((s) => s.history.past.length > 0)
  const canRedo = useEditor((s) => s.history.future.length > 0)
  const bangla = canvasContext.locales.includes('bn')
  const context = elementContext(documentInfo)
  const info = kindInfo(documentInfo)
  const refs = useMemo(() => referencedGlobals(content), [content])
  const globals = useGlobalsQuery(refs.length > 0)
  const globalTitle = useCallback((id: string) => globals.data?.find((g) => g.id === id)?.title, [globals.data])
  const rows = useMemo(() => sectionRows(content, globalTitle), [content, globalTitle])
  const banners = useBannersQuery()
  const bannerMedia = useCallback((bannerId: string) => banners.data?.find((b) => b.id === bannerId)?.desktop_media_id ?? null, [banners.data])
  // Pictures of the page and its banners, as the canvas would resolve them (thumbnails, page check).
  const pictureIds = useMemo(() => {
    const ids = new Set(mediaIds(content))
    for (const row of rows) for (const id of row.banners) if (bannerMedia(id)) ids.add(bannerMedia(id)!)
    return [...ids].filter((id) => !localMedia[id]).sort().slice(0, 200)
  }, [content, rows, bannerMedia, localMedia])
  const resolved = useQuery({
    queryKey: [...builderAdminKeys.all, 'quick-media', pictureIds],
    queryFn: ({ signal }) => resolvePreview({ elements: [], media_ids: pictureIds }, signal).then((r) => r.media),
    enabled: pictureIds.length > 0,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  })
  const media = useMemo<Record<string, BuilderMedia>>(() => ({ ...(resolved.data ?? {}), ...localMedia }), [resolved.data, localMedia])
  const mediaUrl = useCallback((id: string | null | undefined) => (id ? (media[id]?.url ?? null) : null), [media])

  const [openId, setOpenId] = useState<string | null>(null)
  const [uploads, setUploads] = useState<Record<string, NodeUpload>>({})
  // A banner saved as a copy (other pages show it) replaces the original in this draft.
  const bannerEdited = useCallback(
    (_bannerId: string, replaced: { old_id: string; new_id: string } | null) => {
      if (replaced) store.getState().apply((c) => replaceBanner(c, replaced.old_id, replaced.new_id))
    },
    [store],
  )
  const dropFiles = useFileDrop({ store, registry, context, setUploads, documentId: documentInfo.id, onBannerEdited: bannerEdited })
  const showProblem = () => {
    const state = store.getState()
    const found = Object.keys(state.errors)
      .map((id) => (id === '' ? null : findNode(state.content, id)))
      .find((node) => node !== null)
    if (found) setOpenId(found.sectionId)
  }

  const openPreview = async () => {
    const url = store.getState().document.preview_url
    if (!url) return
    // Opened before the save so the browser does not block it as a pop-up.
    const win = window.open('', '_blank')
    if (!(await autosave.flush())) toast.warning(translate('builderEditor.preview.unsaved'))
    if (win) {
      win.opener = null
      win.location.href = url
    } else window.open(url, '_blank', 'noopener')
  }
  const openFull = async () => {
    await autosave.flush()
    // The full editor fetches the draft as saved now (not the one this page opened with).
    queryClient.removeQueries({ queryKey: builderAdminKeys.document(documentInfo.id), exact: true })
    onOpenFull()
  }

  /* ---------------------------------------------------------------- publish (as the desktop) */
  const checkTheme = useMemo(() => {
    const colors = canvasContext.bootstrap.theme.colors as Record<string, string | null | undefined>
    const layout = canvasContext.bootstrap.theme.layout
    return { colors, container_width: layout?.container_width, full_width: layout?.full_width === true }
  }, [canvasContext.bootstrap.theme])
  const check = usePageCheck({
    content,
    documentId: documentInfo.id,
    document: { kind: documentInfo.kind, key: documentInfo.key },
    theme: checkTheme,
    media,
    bangla: bangla ? (canvasContext.bootstrap.store.default_locale === 'bn' ? 'main' : 'extra') : undefined,
  })
  const [publishOpen, setPublishOpen] = useState(false)
  const [pending, setPending] = useState(false)
  const [publishError, setPublishError] = useState<string | null>(null)
  const [submitOpen, setSubmitOpen] = useState(false)
  const siteStyles = useSiteStyles()
  const themeDraft = siteStyles.draft
  const dependencies = usePublishDependencies({
    open: publishOpen && canPublish,
    kind: documentInfo.kind,
    theme: themeDraft ? { changed: themeDraft.has_unpublished_changes === true, planned: siteStyles.schedule?.status === 'pending' } : null,
    referenced: refs,
  })
  const [run, setRun] = useState(NO_RUN)
  const shown = useMemo(() => withRun(dependencies, run.items), [dependencies, run.items])
  const refreshList = () => {
    void queryClient.invalidateQueries({ queryKey: builderAdminKeys.documents })
    void queryClient.invalidateQueries({ queryKey: globalKeys.list })
  }
  const openPublish = (submit: boolean) => {
    setPublishError(null)
    if (submit) setSubmitOpen(true)
    else setPublishOpen(true)
    void check.runServer(store.getState().content)
  }
  /** Saves the latest changes first; null when saved, else why not. */
  const saveFirst = async (verb: 'publish' | 'schedule' | 'submit'): Promise<string | null> => {
    if (await autosave.flush()) return null
    const state = store.getState()
    if (state.saveState.status === 'invalid') return translate(`builderEditor.save.invalid.${verb}` as const, { count: problemCount(state.errors) })
    if (state.saveState.status === 'conflict') return translate('builderEditor.save.conflict')
    if (state.saveState.status === 'locked' || state.readOnly) return translate('builderEditor.save.locked')
    return translate('builderEditor.save.failed')
  }
  const refusal = (error: unknown, fallback: string): string => {
    if (error instanceof ApiError && error.status === 422) {
      if (error.code === 'DOCUMENT_INVALID') store.getState().setErrors(problemsByNode(error))
      return error.code === 'DOCUMENT_EMPTY' ? translate('builderEditor.publish.emptyPublish', { noun: info.noun }) : errorMessage(error)
    }
    return error instanceof Error ? errorMessage(error) : fallback
  }
  /** B24b: the ticked items go live first, one by one; the first failure stops everything after it. */
  const publishAlso = async (ids: readonly string[], note: string | null): Promise<boolean> => {
    const chosen = shown.filter((item) => ids.includes(item.id))
    if (chosen.length === 0) return true
    setRun((r) => ({ ...r, items: withRun(chosen, r.items) }))
    const result = await publishInOrder(
      chosen,
      async (item) => {
        if (item.kind === 'theme') {
          if (!(await siteStyles.publish(note))) throw new Error(translate('builderEditor.ss.publishFailed'))
        } else await publishDocument(item.id, note)
      },
      (id, status) => setRun((r) => ({ ...r, status: { ...r.status, [id]: status } })),
    )
    refreshList()
    if (result.ok) return true
    setPublishError(translate('builderEditor.publish.alsoFailed', { reason: result.error instanceof Error ? errorMessage(result.error) : translate('builderEditor.publish.failed') }))
    return false
  }
  const busy = async (work: () => Promise<void>, onError: (error: unknown) => void) => {
    setPending(true)
    setPublishError(null)
    try {
      await work()
    } catch (error) {
      onError(error)
    } finally {
      setPending(false)
    }
  }
  const publish = (note: string | null, options: { cancelSchedule?: boolean } = {}, also: string[] = []) =>
    busy(
      async () => {
        const unsaved = await saveFirst('publish')
        if (unsaved) return void setPublishError(unsaved)
        if (!(await publishAlso(also, note))) return
        const detail = await publishDocument(documentInfo.id, note, options)
        store.getState().setDocument({
          published: detail.published,
          preview_url: detail.preview_url ?? store.getState().document.preview_url,
          ...('schedule' in detail ? { schedule: detail.schedule ?? null } : {}),
          ...('review' in detail ? { review: detail.review ?? null } : {}),
        })
        setPublishOpen(false)
        setRun(NO_RUN)
        const head = detail.published ? translate('builderEditor.publish.headVersion', { number: String(detail.published.number) }) : translate('builderEditor.publish.head')
        toast.success(detail.published ? translate('builderEditor.publish.live', { head }) : translate('builderEditor.publish.done'))
        refreshList()
      },
      (error) => setPublishError(refusal(error, translate('builderEditor.publish.failed'))),
    )
  const scheduleLater = (publishAt: string, note: string | null, also: string[] = []) =>
    busy(
      async () => {
        const unsaved = await saveFirst('schedule')
        if (unsaved) return void setPublishError(unsaved)
        if (!(await publishAlso(also, note))) return
        const detail = await schedulePublish(documentInfo.id, { publish_at: publishAt, note })
        const schedule = detail?.schedule ?? null
        store.getState().setDocument({ schedule })
        setPublishOpen(false)
        setRun(NO_RUN)
        toast.success(translate('builderEditor.schedule.done', { noun: info.noun, time: formatStoreTime(schedule?.publish_at ?? publishAt, timeZone) }))
        refreshList()
      },
      (error) => setPublishError(refusal(error, translate('builderEditor.schedule.failed'))),
    )
  const submitReview = (note: string | null) =>
    busy(
      async () => {
        const unsaved = await saveFirst('submit')
        if (unsaved) return void setPublishError(unsaved)
        const review = await submitForReview(documentInfo.id, note)
        store.getState().setDocument({ review })
        setSubmitOpen(false)
        toast.success(translate('builderEditor.review.submitted'))
        refreshList()
      },
      (error) => setPublishError(refusal(error, translate('builderEditor.review.submitFailed'))),
    )

  return (
    <div className="flex min-h-svh flex-col bg-background" data-testid="quick-editor">
      <header className="sticky top-0 z-10 flex flex-col gap-2 border-b bg-background px-3 py-2">
        <div className="flex items-center gap-2">
          <Button variant="ghost" className={TAP} asChild>
            <Link to="/storefront/pages" aria-label={t('builderChecks.editor.back')}>
              <ArrowLeftIcon />
            </Link>
          </Button>
          <h1 className="min-w-0 flex-1 truncate font-heading text-base font-semibold">{documentInfo.title}</h1>
          {documentInfo.preview_url && (
            <Button type="button" variant="outline" className={TAP} onClick={() => void openPreview()}>
              <ExternalLinkIcon /> {t('builderChecks.quick.preview')}
            </Button>
          )}
        </div>
        {bangla && (
          <div role="group" aria-label={t('builderEditor.locale.group')} className="flex items-center gap-1 self-start rounded-lg border p-0.5" data-testid="edit-locale">
            <span className="px-2 text-xs text-muted-foreground">{t('builderEditor.locale.group')}</span>
            {EDIT_LOCALES.map(({ value, label, lang }) => (
              <Button key={value} type="button" variant={editLocale === value ? 'secondary' : 'ghost'} lang={lang} aria-pressed={editLocale === value} className="h-10 min-w-11" onClick={() => setEditLocale(value)}>
                {label}
              </Button>
            ))}
          </div>
        )}
      </header>
      <PresenceBanner ui={presence} />

      <main className="flex flex-1 flex-col gap-3 p-3 pb-28">
        <p className="text-sm text-muted-foreground">{t('builderChecks.quick.intro')}</p>
        <h2 className="text-sm font-semibold">{t('builderChecks.quick.sections')}</h2>
        {rows.length === 0 ? (
          <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">{t('builderChecks.quick.empty')}</p>
        ) : (
          <ol className="flex flex-col gap-2" aria-label={t('builderChecks.quick.sections')}>
            {rows.map((row) => (
              <li key={row.id}>
                <SectionRowView row={row} picture={mediaUrl(row.picture ?? (row.banners[0] ? bannerMedia(row.banners[0]) : null))} onOpen={() => setOpenId(row.id)} />
              </li>
            ))}
          </ol>
        )}
        <div className="mt-4 flex flex-col items-start gap-1 border-t pt-3">
          <Button type="button" variant="link" className="h-11 px-0" onClick={() => void openFull()}>
            <MonitorIcon /> {t('builderChecks.quick.fullEditor')}
          </Button>
          <p className="text-xs text-muted-foreground">{t('builderChecks.quick.fullEditorHint')}</p>
        </div>
      </main>

      <footer className="fixed inset-x-0 bottom-0 z-10 flex items-center gap-1 border-t bg-background px-2 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]" data-testid="quick-bar">
        <Button type="button" variant="ghost" className={TAP} aria-label={t('builderChecks.quick.undo')} disabled={!canUndo} onClick={() => store.getState().undo()}>
          <Undo2Icon />
        </Button>
        <Button type="button" variant="ghost" className={TAP} aria-label={t('builderChecks.quick.redo')} disabled={!canRedo} onClick={() => store.getState().redo()}>
          <Redo2Icon />
        </Button>
        <div className="min-w-0 flex-1 px-1">
          <SaveStatus onShowProblem={showProblem} />
        </div>
        {canPublish && (
          <Button type="button" className="h-11" disabled={presence.readOnly} onClick={() => openPublish(false)}>
            <RocketIcon /> {t('builderEditor.cmd.publish')}
          </Button>
        )}
        {canSubmit && (
          <Button type="button" className="h-11" disabled={presence.readOnly} onClick={() => openPublish(true)}>
            <SendIcon /> {t('builderEditor.cmd.submit')}
          </Button>
        )}
      </footer>

      <SectionSheet
        id={openId}
        onClose={() => setOpenId(null)}
        dropFiles={dropFiles}
        uploads={uploads}
        mediaUrl={mediaUrl}
        bangla={bangla}
        context={context}
        documentId={documentInfo.id}
        onBannerEdited={bannerEdited}
        bannerPicture={(id) => mediaUrl(bannerMedia(id))}
      />
      <PublishDialog
        open={publishOpen}
        onOpenChange={(next) => {
          setPublishOpen(next)
          if (!next) setRun(NO_RUN)
        }}
        pending={pending}
        error={publishError}
        onPublish={(note, options, also) => void publish(note, options, also)}
        check={check}
        later={{ timeZone, current: documentInfo.schedule, onSchedule: (at, note, also) => void scheduleLater(at, note, also) }}
        also={{ items: shown, status: run.status }}
      />
      {canSubmit && <SubmitReviewDialog open={submitOpen} onOpenChange={setSubmitOpen} pending={pending} error={publishError} onSubmit={(note) => void submitReview(note)} noun={info.noun} current={documentInfo.review} check={check} />}
      <ConflictDialog open={saveStatus === 'conflict'} pending={conflictPending} onChoose={chooseConflict} />
      <LeaveDialog
        open={leaveOpen}
        onStay={() => {
          setLeaveOpen(false)
          if (blocker.state === 'blocked') blocker.reset()
        }}
        onLeave={() => {
          setLeaveOpen(false)
          if (blocker.state === 'blocked') blocker.proceed()
        }}
      />
    </div>
  )
}

function SectionRowView({ row, picture, onOpen }: { row: SectionRow; picture: string | null; onOpen: () => void }) {
  const t = useT()
  const { dateTime } = useI18n()
  const label = row.global ? (row.label ?? t('builderChecks.quick.global')) : (row.label ?? t('builderEditor.node.emptySection'))
  const date = (iso: string) => dateTime(iso, { dateStyle: 'medium' })
  const badges = (
    <span className="flex flex-wrap gap-1">
      {row.global && <Badge variant="secondary">{t('builderChecks.quick.global')}</Badge>}
      {row.hidden && <Badge variant="outline">{t('builderChecks.quick.badge.hidden')}</Badge>}
      {row.showOn === 'phone' && <Badge variant="outline">{t('builderChecks.quick.badge.phones')}</Badge>}
      {row.showOn === 'computer' && <Badge variant="outline">{t('builderChecks.quick.badge.computers')}</Badge>}
      {row.startsAt && <Badge variant="outline">{t('builderChecks.quick.badge.from', { date: date(row.startsAt) })}</Badge>}
      {row.endsAt && <Badge variant="outline">{t('builderChecks.quick.badge.until', { date: date(row.endsAt) })}</Badge>}
    </span>
  )
  const thumb = (
    <span className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-muted text-muted-foreground">
      {picture ? <img src={picture} alt="" className="size-full object-cover" /> : <ImageIcon className="size-5" aria-hidden />}
    </span>
  )
  const body = (
    <span className="flex min-w-0 flex-1 flex-col gap-1 text-left">
      <span className={`truncate text-sm font-medium ${row.hidden ? 'text-muted-foreground' : ''}`}>{label}</span>
      {badges}
      {row.global && <span className="text-xs text-muted-foreground">{t('builderChecks.quick.globalNote')}</span>}
    </span>
  )
  // Global sections show on several pages: read-only here.
  if (row.global) {
    return (
      <div className="flex min-h-16 items-center gap-3 rounded-lg border bg-muted/30 p-2" data-testid="quick-row" data-section-id={row.id}>
        {thumb}
        {body}
        <MonitorIcon className="size-4 shrink-0 text-muted-foreground" aria-label={t('builderChecks.quick.onComputer')} />
      </div>
    )
  }
  return (
    <button type="button" onClick={onOpen} className="flex min-h-16 w-full items-center gap-3 rounded-lg border bg-card p-2 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 active:bg-muted" data-testid="quick-row" data-section-id={row.id}>
      {thumb}
      {body}
      <ChevronRightIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
    </button>
  )
}
