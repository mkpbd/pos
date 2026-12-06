/*
 * B24b "Translate with AI" for the whole page (the page check's Bangla fix): saves the page,
 * then translates its texts without Bangla section by section (./ai-writer-page.ts) with progress
 * and Cancel. When all are done they are applied as one undo step; when a request fails (AI off,
 * budget, rate limit …) the reason is shown and the texts translated so far can be kept or left.
 * Cancel applies nothing.
 */

import { useEffect, useRef, useState } from 'react'
import { LanguagesIcon, Loader2Icon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import type { BuilderContent } from '@/storefront/builder/types'
import { useT } from '@/i18n/use-i18n'
import { describeWriteError, type AiWriteError } from './ai-writer-api'
import type { Proposal } from './ai-writer-model'
import { translateJobs, translatePage } from './ai-writer-page'

type Phase =
  | { step: 'saving' }
  | { step: 'working'; done: number; total: number }
  | { step: 'nothing' }
  | { step: 'error'; error: AiWriteError; proposals: Proposal[] }

export function TranslatePageDialog({ documentId, content, flush, onApply, onClose, write }: {
  documentId: string
  /** The draft as it is now (read after saving). */
  content: () => BuilderContent
  /** Saves the draft (the writer reads the saved sections); false when it could not. */
  flush: () => Promise<boolean>
  /** Applies the translations (one undo step). */
  onApply: (proposals: Proposal[]) => void
  onClose: () => void
  /** Tests: the writer. */
  write?: Parameters<typeof translatePage>[1]['write']
}) {
  const t = useT()
  const [phase, setPhase] = useState<Phase>({ step: 'saving' })
  const abort = useRef<AbortController | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    abort.current = controller
    void (async () => {
      const saved = await flush()
      if (controller.signal.aborted) return
      if (!saved) {
        setPhase({ step: 'error', error: { title: t('builderInspector.ai.err.notSavedTitle'), message: t('builderInspector.ai.err.notSaved'), off: false }, proposals: [] })
        return
      }
      const jobs = translateJobs(content())
      if (jobs.length === 0) return setPhase({ step: 'nothing' })
      const result = await translatePage(jobs, { documentId, signal: controller.signal, write, onProgress: (done, total) => !controller.signal.aborted && setPhase({ step: 'working', done, total }) })
      if (controller.signal.aborted) return
      if (result.error === null) {
        onApply(result.proposals)
        onClose()
        return
      }
      setPhase({ step: 'error', error: describeWriteError(result.error), proposals: result.proposals })
    })()
    return () => controller.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per dialog
  }, [])

  const cancel = () => {
    abort.current?.abort()
    onClose()
  }

  return (
    <Dialog open onOpenChange={(open) => !open && cancel()}>
      <DialogContent className="sm:max-w-md" data-testid="translate-page-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <LanguagesIcon className="size-4 text-primary" aria-hidden /> {t('builderInspector.ai.page.title')}
          </DialogTitle>
          <DialogDescription>{t('builderInspector.ai.page.describe')}</DialogDescription>
        </DialogHeader>

        {(phase.step === 'saving' || phase.step === 'working') && (
          <div className="flex flex-col gap-2 py-2">
            <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground" data-testid="translate-page-progress">
              <Loader2Icon className="size-4 animate-spin motion-reduce:animate-none" aria-hidden />
              {phase.step === 'saving' ? t('builderInspector.ai.page.saving') : t('builderInspector.ai.page.progress', { current: String(Math.min(phase.done + 1, phase.total)), total: String(phase.total) })}
            </p>
            {phase.step === 'working' && <progress className="h-1.5 w-full accent-primary" max={phase.total} value={phase.done} aria-hidden />}
          </div>
        )}

        {phase.step === 'nothing' && <p role="status" className="text-sm text-muted-foreground">{t('builderInspector.ai.page.nothing')}</p>}

        {phase.step === 'error' && (
          <div role="alert" className="flex flex-col gap-1 rounded-md border border-destructive/50 bg-destructive/5 p-3 text-sm" data-testid="translate-page-error">
            <p className="font-medium">{phase.error.title}</p>
            <p>{phase.error.message}</p>
            {phase.proposals.length > 0 && <p className="text-muted-foreground">{t('builderInspector.ai.page.stopped', { count: phase.proposals.length })}</p>}
          </div>
        )}

        <DialogFooter>
          <Button type="button" variant="ghost" onClick={cancel}>
            {t(phase.step === 'saving' || phase.step === 'working' ? 'builderInspector.ai.cancel' : 'builderInspector.ai.page.close')}
          </Button>
          {phase.step === 'error' && phase.proposals.length > 0 && (
            <Button
              type="button"
              onClick={() => {
                onApply(phase.proposals)
                onClose()
              }}
            >
              {t('builderInspector.ai.page.keep', { count: phase.proposals.length })}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
