import { useCallback, useMemo, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { errorMessage } from '@/i18n/api-errors'
import { translate } from '@/i18n/use-i18n'
import { ApiError } from '@/lib/api/client'
import { refreshAppDesigns } from '@/features/app-designs/api'
import { builderAdminKeys, publishDocument } from '../api'
import { problemCount, problemsByNode, type Autosave } from '../autosave'
import { globalKeys, useGlobalsQuery } from '../global-api'
import { referencedGlobals } from '../global-sections'
import { schedulePublish, submitForReview } from '../publishing-api'
import { useEditor, type EditorStore } from '../store'
import type { SiteStyles } from '../use-site-styles'
import { publishInOrder, usePublishDependencies, withRun, type DependencyStatus, type PublishDependency } from './dependencies'
import { formatStoreTime } from './schedule-time'

/*
 * G7: publish, publish later and send for approval, shared by the desktop editor and the phone
 * editor (B24d). Each saves the latest changes first; "Also publish" (B24b) sends the ticked
 * items live one by one before the page, and the first failure stops everything after it.
 */

type Run = { items: PublishDependency[]; status: Record<string, DependencyStatus> }
const NO_RUN: Run = { items: [], status: {} }
type Verb = 'publish' | 'schedule' | 'submit'

type Options = {
  store: EditorStore
  autosave: Autosave
  siteStyles: SiteStyles
  canPublish: boolean
  /** The document's noun in messages ("page", "header", …). */
  noun: string
  timeZone: string | undefined
}

export function usePublishFlow({ store, autosave, siteStyles, canPublish, noun, timeZone }: Options) {
  const queryClient = useQueryClient()
  const documentId = useEditor((s) => s.document.id)
  const kind = useEditor((s) => s.document.kind)
  const content = useEditor((s) => s.content)
  const refs = useMemo(() => referencedGlobals(content), [content])
  const globalsList = useGlobalsQuery(refs.length > 0)

  const [publishOpen, setPublishOpen] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [submitOpen, setSubmitOpen] = useState(false)
  const [submitPending, setSubmitPending] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)

  // B24b: what the publish dialog offers to publish with the page (colours & fonts, header, footer, global sections).
  const themeDraft = siteStyles.draft
  const themeChanged = themeDraft !== undefined && (themeDraft.has_unpublished_changes === true || siteStyles.settings !== themeDraft.settings)
  const dependencies = usePublishDependencies({
    open: publishOpen && canPublish,
    kind,
    theme: themeDraft ? { changed: themeChanged, planned: siteStyles.schedule?.status === 'pending' } : null,
    referenced: refs,
  })
  // The last run while the dialog is open: what was tried (it stays listed with its result) and how each went.
  const [run, setRun] = useState<Run>(NO_RUN)
  const shown = useMemo(() => withRun(dependencies, run.items), [dependencies, run.items])

  // Stable, so the command box (Ctrl/Cmd+K) can keep them in its memo.
  const showPublish = useCallback(() => {
    setError(null)
    setPublishOpen(true)
  }, [])
  const showSubmit = useCallback(() => {
    setSubmitError(null)
    setSubmitOpen(true)
  }, [])

  const refreshList = () => {
    void queryClient.invalidateQueries({ queryKey: builderAdminKeys.documents })
    void queryClient.invalidateQueries({ queryKey: globalKeys.list })
    // U1: which admin pages have a design is part of who is signed in (auth/me).
    if (kind === 'app') refreshAppDesigns(queryClient)
  }

  /** Saves the latest changes first; null when saved, else why not (for the dialog). */
  const saveFirst = async (verb: Verb): Promise<string | null> => {
    if (await autosave.flush()) return null
    const state = store.getState()
    if (state.saveState.status === 'invalid') return translate(`builderEditor.save.invalid.${verb}` as const, { count: problemCount(state.errors) })
    if (state.saveState.status === 'conflict') return translate('builderEditor.save.conflict')
    if (state.saveState.status === 'locked' || state.readOnly) return translate('builderEditor.save.locked')
    return translate('builderEditor.save.failed')
  }

  /** A 422 from publish, schedule or submit: problems go on the page, the message in the dialog. */
  const refusal = (failure: unknown, fallback: string, verb: Verb): string => {
    if (failure instanceof ApiError && failure.status === 422) {
      if (failure.code === 'DOCUMENT_INVALID') store.getState().setErrors(problemsByNode(failure))
      if (failure.code === 'DOCUMENT_EMPTY') return translate(verb === 'publish' ? 'builderEditor.publish.emptyPublish' : 'builderEditor.publish.empty', { noun })
      return errorMessage(failure)
    }
    return failure instanceof Error ? errorMessage(failure) : fallback
  }

  /** B24b: the ticked items go live first, each through its own publish. Answers the ids published, or null when one failed. */
  const publishAlso = async (ids: readonly string[], note: string | null): Promise<Set<string> | null> => {
    const done = new Set<string>()
    const chosen = shown.filter((item) => ids.includes(item.id))
    if (chosen.length === 0) return done
    setRun((r) => ({ ...r, items: withRun(chosen, r.items) }))
    const result = await publishInOrder(
      chosen,
      async (item) => {
        if (item.kind === 'theme') {
          if (!(await siteStyles.publish(note))) throw new Error(translate('builderEditor.ss.publishFailed'))
        } else await publishDocument(item.id, note)
      },
      (id, status) => {
        if (status === 'done') done.add(id)
        setRun((r) => ({ ...r, status: { ...r.status, [id]: status } }))
      },
    )
    refreshList()
    if (result.ok) return done
    setError(translate('builderEditor.publish.alsoFailed', { reason: result.error instanceof Error ? errorMessage(result.error) : translate('builderEditor.publish.failed') }))
    return null
  }

  const closePublish = () => {
    setPublishOpen(false)
    setRun(NO_RUN)
  }

  const publish = async (note: string | null, options: { cancelSchedule?: boolean } = {}, also: string[] = []) => {
    setPending(true)
    setError(null)
    try {
      const unsaved = await saveFirst('publish')
      if (unsaved) return void setError(unsaved)
      const publishedAlso = await publishAlso(also, note)
      if (!publishedAlso) return
      const detail = await publishDocument(documentId, note, options)
      store.getState().setDocument({
        published: detail.published,
        preview_url: detail.preview_url ?? store.getState().document.preview_url,
        ...('schedule' in detail ? { schedule: detail.schedule ?? null } : {}),
        ...('review' in detail ? { review: detail.review ?? null } : {}),
      })
      closePublish()
      const state = store.getState()
      const head = detail.published ? translate('builderEditor.publish.headVersion', { number: String(detail.published.number) }) : translate('builderEditor.publish.head')
      // A popup is live only while it is switched on (B8b).
      if (state.document.kind === 'popup' && !state.document.active) toast.success(translate('builderEditor.publish.popupOff', { head }))
      else if (state.document.kind === 'global') {
        const count = state.document.usage?.usage_count ?? 0
        toast.success(count === 0 ? translate('builderEditor.publish.globalUnused', { head }) : translate('builderEditor.publish.globalUsed', { head, count }))
      } else toast.success(detail.published ? translate('builderEditor.publish.live', { head }) : translate('builderEditor.publish.done'))
      // B9: a page shows a global section only once the global itself is published.
      const unpublished = (globalsList.data ?? []).filter((g) => !g.published && !publishedAlso.has(g.id) && referencedGlobals(state.content).includes(g.id))
      if (unpublished.length > 0) toast.warning(translate('builderEditor.publish.globalsUnpublished', { count: unpublished.length, names: unpublished.map((g) => `“${g.title}”`).join(', ') }))
      refreshList()
    } catch (failure) {
      setError(refusal(failure, translate('builderEditor.publish.failed'), 'publish'))
    } finally {
      setPending(false)
    }
  }

  /** B11 "Publish later": the saved draft goes live at `publishAt` (it replaces a pending plan); the ticked items go live now. */
  const scheduleLater = async (publishAt: string, note: string | null, also: string[] = []) => {
    setPending(true)
    setError(null)
    try {
      const unsaved = await saveFirst('schedule')
      if (unsaved) return void setError(unsaved)
      if (!(await publishAlso(also, note))) return
      const detail = await schedulePublish(documentId, { publish_at: publishAt, note })
      const schedule = detail?.schedule ?? null
      store.getState().setDocument({ schedule, ...('review' in (detail ?? {}) ? { review: detail.review ?? null } : {}) })
      closePublish()
      toast.success(translate('builderEditor.schedule.done', { noun, time: formatStoreTime(schedule?.publish_at ?? publishAt, timeZone) }))
      refreshList()
    } catch (failure) {
      setError(refusal(failure, translate('builderEditor.schedule.failed'), 'schedule'))
    } finally {
      setPending(false)
    }
  }

  /** B11: the saved draft is sent for approval. */
  const submitReview = async (note: string | null) => {
    setSubmitPending(true)
    setSubmitError(null)
    try {
      const unsaved = await saveFirst('submit')
      if (unsaved) return void setSubmitError(unsaved)
      const review = await submitForReview(documentId, note)
      store.getState().setDocument({ review })
      setSubmitOpen(false)
      toast.success(translate('builderEditor.review.submitted'))
      refreshList()
    } catch (failure) {
      setSubmitError(refusal(failure, translate('builderEditor.review.submitFailed'), 'submit'))
    } finally {
      setSubmitPending(false)
    }
  }

  return {
    refreshList,
    publishDialog: {
      open: publishOpen,
      /** Opens the dialog with no message left from last time. */
      show: showPublish,
      onOpenChange: (next: boolean) => {
        setPublishOpen(next)
        if (!next) setRun(NO_RUN)
      },
      pending,
      error,
      also: { items: shown, status: run.status },
      publish,
      scheduleLater,
    },
    submitDialog: {
      open: submitOpen,
      show: showSubmit,
      onOpenChange: setSubmitOpen,
      pending: submitPending,
      error: submitError,
      submit: submitReview,
    },
  }
}
