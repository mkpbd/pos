import { useCallback, useEffect, type RefObject } from 'react'
import { useBlocker } from 'react-router'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { useT } from '@/i18n/use-i18n'

/**
 * Asks before the page is left (in the app or the browser) with unsaved edits. The router takes one
 * blocker at a time, so a page renders this once for all its forms. `leavingRef` lets the page's own
 * navigation pass (after saving a new record, or archiving).
 */
export function UnsavedGuard({ when, leavingRef }: { when: boolean; leavingRef: RefObject<boolean> }) {
  const t = useT()
  useEffect(() => {
    if (!when) return
    const onBeforeUnload = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [when])
  const blocker = useBlocker(
    useCallback(({ currentLocation, nextLocation }) => when && !leavingRef.current && currentLocation.pathname !== nextLocation.pathname, [when, leavingRef]),
  )

  return (
    <ConfirmDialog
      open={blocker.state === 'blocked'}
      onOpenChange={(open) => !open && blocker.state === 'blocked' && blocker.reset()}
      title={t('common.unsaved.title')}
      description={t('common.unsaved.text')}
      confirmLabel={t('common.unsaved.leave')}
      onConfirm={() => blocker.state === 'blocked' && blocker.proceed()}
    />
  )
}
