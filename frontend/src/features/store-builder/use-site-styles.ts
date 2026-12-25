import { useCallback, useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { storefrontKeys, useSaveThemeDraftMutation, useThemeDraftQuery, type ThemeDraft, type ThemeSettings } from '@/features/storefront/api'
import { themeScheduleOf, useThemePublishing, type DocumentSchedule } from './publishing-api'
import { errorMessage } from '@/i18n/api-errors'
import { translate } from '@/i18n/use-i18n'
import { ApiError } from '@/lib/api/client'

/*
 * Site styles in the store builder (B3): the theme draft (GET /storefront/theme/draft). Every
 * change shows on the canvas at once (the editor sends the settings with the `theme` canvas
 * message) and is saved to the theme draft 800 ms later (PUT with the revision; a 409 loads the
 * other version). The live store changes only when the site styles are published.
 */

export const SITE_STYLES_SAVE_DELAY = 800

export type SiteStylesStatus = 'idle' | 'saving' | 'saved' | 'error'

export type SiteStyles = {
  /** The settings to show (unsaved edits first), or null until the draft is loaded. */
  settings: ThemeSettings | null
  draft: ThemeDraft | undefined
  loading: boolean
  loadError: boolean
  status: SiteStylesStatus
  message: string | null
  errors: Record<string, string>
  change: (next: ThemeSettings) => void
  flush: () => Promise<boolean>
  /** B11: `cancelSchedule` also cancels a pending planned publish. */
  publish: (note?: string | null, options?: { cancelSchedule?: boolean }) => Promise<boolean>
  publishing: boolean
  /** B11: the theme's planned publish (null: none). */
  schedule: DocumentSchedule | null
  /** B11: the saved draft goes live at `publishAt`. */
  scheduleLater: (publishAt: string, note: string | null) => Promise<boolean>
  cancelSchedule: () => Promise<boolean>
}

/** Validation errors `settings.colors.primary` → `colors.primary` (the panel's paths), first message each. */
function fieldErrors(error: ApiError): Record<string, string> {
  return Object.fromEntries(Object.entries(error.fieldErrors).map(([key, messages]) => [key.replace(/^settings\./, ''), messages[0] ?? translate('builderEditor.ss.invalidValue')]))
}

/** U1 `enabled` false: a document without the store's theme (nothing is loaded; the settings stay null). */
export function useSiteStyles(delay = SITE_STYLES_SAVE_DELAY, enabled = true): SiteStyles {
  const queryClient = useQueryClient()
  const query = useThemeDraftQuery(enabled)
  const save = useSaveThemeDraftMutation()
  const { publish: publishMutation, schedule: scheduleMutation, cancel: cancelMutation } = useThemePublishing()
  const [local, setLocal] = useState<ThemeSettings | null>(null)
  const [status, setStatus] = useState<SiteStylesStatus>('idle')
  const [message, setMessage] = useState<string | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const pending = useRef<ThemeSettings | null>(null)
  const inFlight = useRef<Promise<boolean> | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const mutate = save.mutateAsync

  const flush = useCallback(async (): Promise<boolean> => {
    if (timer.current) {
      clearTimeout(timer.current)
      timer.current = null
    }
    if (inFlight.current) await inFlight.current
    const next = pending.current
    if (!next) return true
    const run = (async () => {
      setStatus('saving')
      const revision = queryClient.getQueryData<ThemeDraft>(storefrontKeys.themeDraft)?.draft_revision ?? 0
      try {
        await mutate({ revision, settings: next })
        if (pending.current === next) {
          pending.current = null
          // The saved (normalized) draft from the server takes over again.
          setLocal(null)
        }
        setErrors({})
        setMessage(null)
        setStatus('saved')
        return true
      } catch (error) {
        if (error instanceof ApiError && error.status === 409) {
          pending.current = null
          setLocal(null)
          setStatus('error')
          setMessage(translate('builderEditor.ss.changedMsg'))
          toast.warning(translate('builderEditor.ss.changedToast'))
          await queryClient.invalidateQueries({ queryKey: storefrontKeys.themeDraft })
        } else if (error instanceof ApiError && error.status === 422) {
          setErrors(fieldErrors(error))
          setStatus('error')
          setMessage(translate('builderEditor.ss.notAllowed'))
        } else {
          setStatus('error')
          setMessage(error instanceof Error ? errorMessage(error) : translate('builderEditor.ss.saveFailed'))
        }
        return false
      }
    })()
    inFlight.current = run
    try {
      return await run
    } finally {
      inFlight.current = null
    }
  }, [mutate, queryClient])

  const change = useCallback(
    (next: ThemeSettings) => {
      setLocal(next)
      pending.current = next
      setStatus('idle')
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => void flush(), delay)
    },
    [delay, flush],
  )

  useEffect(
    () => () => {
      // Leaving the editor: save what is still waiting.
      if (timer.current) clearTimeout(timer.current)
      if (pending.current) void flush()
    },
    [flush],
  )

  const publishAsync = publishMutation.mutateAsync
  const publish = useCallback(async (note: string | null = null, options: { cancelSchedule?: boolean } = {}) => {
    const saved = await flush()
    if (!saved) return false
    try {
      const result = await publishAsync({ note, ...options })
      toast.success(result?.published ? translate('builderEditor.ss.published', { number: String(result.published.number) }) : translate('builderEditor.ss.publishedPlain'))
      return true
    } catch (error) {
      toast.error(error instanceof Error ? errorMessage(error) : translate('builderEditor.ss.publishFailed'))
      return false
    }
  }, [flush, publishAsync])

  const scheduleAsync = scheduleMutation.mutateAsync
  const scheduleLater = useCallback(
    async (publishAt: string, note: string | null) => {
      if (!(await flush())) return false
      try {
        await scheduleAsync({ publish_at: publishAt, note })
        return true
      } catch (error) {
        toast.error(error instanceof Error ? errorMessage(error) : translate('builderEditor.ss.scheduleFailed'))
        return false
      }
    },
    [flush, scheduleAsync],
  )
  const cancelAsync = cancelMutation.mutateAsync
  const cancelSchedule = useCallback(async () => {
    try {
      await cancelAsync()
      return true
    } catch (error) {
      if (error instanceof ApiError && error.code === 'NOTHING_SCHEDULED') toast.info(translate('builderEditor.schedule.nothing'))
      else toast.error(error instanceof Error ? errorMessage(error) : translate('builderEditor.schedule.cancelFailed'))
      return false
    }
  }, [cancelAsync])

  return {
    settings: local ?? query.data?.settings ?? null,
    draft: query.data,
    loading: query.isPending,
    loadError: query.isError,
    status,
    message,
    errors,
    change,
    flush,
    publish,
    publishing: publishMutation.isPending || scheduleMutation.isPending,
    schedule: themeScheduleOf(query.data),
    scheduleLater,
    cancelSchedule,
  }
}
