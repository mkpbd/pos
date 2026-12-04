import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { translate } from '@/i18n/use-i18n'
import { builderAdminKeys } from '../api'
import { useEditorStoreApi } from '../store'
import { experimentKeys, runExperimentAction, type ExperimentAction } from './experiments-api'
import { actionError, ExperimentsContext, type ExperimentAutosave, type ExperimentsUi } from './experiments-context'
import type { ExperimentArm } from './experiments-model'

/*
 * B13: holds the A/B test state for the editor. A server action saves pending edits first, then
 * the server writes the draft and the editor loads it (like restoring a version: the undo history
 * starts again there).
 */

const DONE = { start: 'builderPanels.ab.done.start', stop: 'builderPanels.ab.done.stop' } as const

export function ExperimentsProvider({ autosave, children }: { autosave: ExperimentAutosave; children: ReactNode }) {
  const store = useEditorStoreApi()
  const queryClient = useQueryClient()
  const [open, setOpenState] = useState(false)
  const [focusId, setFocusId] = useState<string | null>(null)
  const [picked, setPicked] = useState<Record<string, ExperimentArm>>({})
  const [pending, setPending] = useState<string | null>(null)
  const beforeOpen = useRef<(() => void) | null>(null)

  const setOpen = useCallback((next: boolean) => {
    if (next) beforeOpen.current?.()
    else setFocusId(null)
    setOpenState(next)
  }, [])
  const openTest = useCallback((experimentId: string | null) => {
    beforeOpen.current?.()
    setFocusId(experimentId)
    setOpenState(true)
  }, [])
  const setBeforeOpen = useCallback((run: (() => void) | null) => {
    beforeOpen.current = run
  }, [])
  const pick = useCallback((experimentId: string, arm: ExperimentArm) => setPicked((current) => (current[experimentId] === arm ? current : { ...current, [experimentId]: arm })), [])

  const run = useCallback(
    async (experimentId: string, action: ExperimentAction): Promise<boolean> => {
      setPending(`${experimentId}:${action.kind}`)
      try {
        if (!(await autosave.flush())) {
          toast.error(translate('builderPanels.ab.notSaved'))
          return false
        }
        const state = store.getState()
        const detail = await runExperimentAction(state.document.id, experimentId, state.revision, action)
        autosave.reset()
        store.getState().load(detail)
        if (action.kind === 'keep') {
          setPicked(({ [experimentId]: _gone, ...rest }) => rest)
          toast.success(translate('builderPanels.ab.kept', { arm: action.arm }))
        } else toast.success(translate(DONE[action.kind]))
        void queryClient.invalidateQueries({ queryKey: builderAdminKeys.documents })
        void queryClient.invalidateQueries({ queryKey: experimentKeys.all })
        return true
      } catch (error) {
        toast.error(actionError(error))
        return false
      } finally {
        setPending(null)
      }
    },
    [autosave, store, queryClient],
  )

  const value = useMemo<ExperimentsUi>(() => ({ open, setOpen, openTest, focusId, setBeforeOpen, picked, pick, run, pending }), [open, setOpen, openTest, focusId, setBeforeOpen, picked, pick, run, pending])
  return <ExperimentsContext value={value}>{children}</ExperimentsContext>
}
