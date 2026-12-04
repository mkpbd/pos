import { createContext, useContext } from 'react'
import { errorMessage } from '@/i18n/api-errors'
import { translate } from '@/i18n/use-i18n'
import { ApiError } from '@/lib/api/client'
import type { ExperimentAction } from './experiments-api'
import type { ExperimentArm } from './experiments-model'

/*
 * B13: the editor's A/B test state (provided by ./experiments-provider.tsx) — whether the A/B
 * tests panel is open (and which test it points at), the version of each test the canvas shows,
 * and the server actions (start, stop, keep).
 */

/** What the provider needs of the autosave (../autosave.ts). */
export type ExperimentAutosave = { flush: () => Promise<boolean>; reset: () => void }

export type ExperimentsUi = {
  open: boolean
  setOpen: (open: boolean) => void
  /** Opens the panel at a test (null: the list). */
  openTest: (experimentId: string | null) => void
  /** The test the panel scrolls to (set by openTest). */
  focusId: string | null
  /** What runs whenever the panel opens: the editor puts away the panels it replaces (Check page, Insights). */
  setBeforeOpen: (run: (() => void) | null) => void
  /** The version picked for each test on the canvas (absent: the default). */
  picked: Readonly<Record<string, ExperimentArm>>
  pick: (experimentId: string, arm: ExperimentArm) => void
  /** Runs a server action; resolves true when the draft was replaced. */
  run: (experimentId: string, action: ExperimentAction) => Promise<boolean>
  /** The action in flight (`<id>:<kind>`), for busy buttons. */
  pending: string | null
}

export const ExperimentsContext = createContext<ExperimentsUi | null>(null)

/** The A/B test state; null outside the editor's provider (menus then offer nothing). */
export function useExperimentsUi(): ExperimentsUi | null {
  return useContext(ExperimentsContext)
}

export function actionError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 409) return translate('builderPanels.ab.error.changed')
    if (error.status === 403) return translate('builderPanels.ab.error.forbidden')
    if (error.code === 'EXPERIMENT_NEEDS_BOTH_ARMS') return translate('builderPanels.ab.error.bothArms')
    if (error.code === 'EXPERIMENT_STATUS') return translate('builderPanels.ab.error.status')
    return errorMessage(error)
  }
  return translate('builderPanels.ab.error.generic')
}
