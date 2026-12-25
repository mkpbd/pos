import { lazy, Suspense, use, useState, type ReactNode } from 'react'
import { QueryClientContext } from '@tanstack/react-query'
import { LoadingState } from '@/components/common/state-views'
import { DialogTitle } from '@/components/ui/dialog'
import { authKeys } from '@/features/auth/api'
import type { CurrentUser } from '@/features/auth/types'
import { useT } from '@/i18n/use-i18n'

/** If its files cannot be loaded, the window shows as it was built. */
const FramedWindow = lazy(() => import('./framed-window').catch(() => ({ default: ({ children }: { children: ReactNode }) => children })))

/** In the window until its design is there: a window always has a title. */
function Waiting() {
  const t = useT()
  return (
    <>
      <DialogTitle className="sr-only">{t('common.loading')}</DialogTitle>
      <LoadingState rows={3} />
    </>
  )
}

/**
 * U5b: around what a window shows in the admin (./admin-windows.ts, components/common/page-window.tsx). Without a published design
 * it is only that: no request and no code more. Which design it is drawn by is decided when the
 * window opens, from what the signed-in user came with (`auth/me`); one that goes live meanwhile
 * shows the next time it opens. `?original=1` on the page asks for the window as it was built.
 */
export function WindowFrame({ id, children }: { id: string; children: ReactNode }) {
  const client = use(QueryClientContext)
  const [version] = useState(() =>
    new URLSearchParams(window.location.search).get('original') === '1' ? undefined : (client?.getQueryData<CurrentUser | null>(authKeys.me)?.app_designs?.[id] ?? undefined),
  )
  if (version === undefined) return children
  return (
    <Suspense fallback={<Waiting />}>
      <FramedWindow id={id} version={version} waiting={<Waiting />}>
        {children}
      </FramedWindow>
    </Suspense>
  )
}
