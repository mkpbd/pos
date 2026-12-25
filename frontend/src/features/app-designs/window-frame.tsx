import { lazy, Suspense, use, useEffect, useState, type ComponentType, type ReactNode } from 'react'
import { QueryClientContext, type QueryClient } from '@tanstack/react-query'
import { LoadingState } from '@/components/common/state-views'
import { DialogTitle } from '@/components/ui/dialog'
import { authKeys } from '@/features/auth/api'
import type { CurrentUser } from '@/features/auth/types'
import { useI18n, useT } from '@/i18n/use-i18n'
import { useAppDesignQuery } from './api'
import { loadDesignedPage } from './designed-page-loader'

type Frame = ComponentType<{ id: string; version?: number; waiting?: ReactNode; children: ReactNode }>

let loaded: Frame | undefined

/** The code of a window with a design (./framed-window.tsx): asked for once, kept for every window after. */
const loadFrame = () =>
  import('./framed-window').then((module) => {
    loaded = module.default
    return module
  })

/** If its files cannot be loaded, the window shows as it was built. */
const LazyFrame = lazy(() => loadFrame().catch(() => ({ default: ({ children }: { children: ReactNode }) => children })))

/** The published design of a window for the signed-in user (`auth/me`); `?original=1` on the page asks for the window as it was built. */
const publishedOf = (client: QueryClient | undefined, id: string): number | undefined =>
  new URLSearchParams(window.location.search).get('original') === '1' ? undefined : (client?.getQueryData<CurrentUser | null>(authKeys.me)?.app_designs?.[id] ?? undefined)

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
  const [version] = useState(() => publishedOf(client, id))
  // With its code there already (WindowReady) nothing is waited for: the window opens with its inputs.
  const [Drawn] = useState<Frame>(() => loaded ?? LazyFrame)
  if (version === undefined) return children
  return (
    <Suspense fallback={<Waiting />}>
      <Drawn id={id} version={version} waiting={<Waiting />}>
        {children}
      </Drawn>
    </Suspense>
  )
}

/**
 * Beside a window that is on its page before it opens (components/ui/dialog.tsx): if the window has
 * a published design, the design and the code that draws it are fetched while the page is open, so
 * the window opens drawn at once and not with grey lines first. Without one: nothing, as ever.
 */
export function WindowReady({ id }: { id: string }) {
  const version = publishedOf(use(QueryClientContext), id)
  return version === undefined ? null : <StandingBy id={id} version={version} />
}

/** Holds the design for as long as the page is open; if it cannot be fetched, the window shows as it was built. */
function StandingBy({ id, version }: { id: string; version: number }) {
  const { locale } = useI18n()
  useAppDesignQuery(id, version, locale)
  useEffect(() => {
    // A failure here is found again, and answered, when the window opens.
    void loadFrame().catch(() => undefined)
    void loadDesignedPage().catch(() => undefined)
  }, [])
  return null
}
