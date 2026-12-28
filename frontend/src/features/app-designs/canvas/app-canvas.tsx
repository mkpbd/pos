import { useLayoutEffect, useMemo, useState } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { createMemoryRouter, matchPath, matchRoutes, Outlet, RouterProvider, type RouteObject } from 'react-router'
import { TooltipProvider } from '@/components/ui/tooltip'
import { WornStyles } from '@/features/admin-styles/admin-styles'
import { useCurrentUserQuery } from '@/features/auth/api'
import { setAdminLocale } from '@/i18n/runtime'
import { useT } from '@/i18n/use-i18n'
import { createQueryClient } from '@/lib/query-client'
import { CanvasApp, type CanvasFrameView } from '@/storefront/builder/canvas/canvas-app'
import { AppCanvasCtx } from '../app-page'
import { AppDesignRoot } from '../app-design-root'
import type { AppPageDefinition } from '../define-page'
import FramedPage from '../framed-page'
import { needsRecord } from '../record-address'

/*
 * U1: the editor's canvas for an application page: the page itself with the designer's own data,
 * drawn by the draft the editor sends. It speaks the builder canvas's protocol (CanvasApp); only
 * the surroundings differ: the admin's styles, language and dark mode instead of the store's.
 */

/** The page at its place in the admin's content area (the menu is an empty strip, so its width is the real one; there is no top bar, so nothing keeps room for one). */
function PageHost({ page, content, sections, locale, dark }: CanvasFrameView & { page: string }) {
  // The language the editor edits in, not the user's; never remembered for the admin itself.
  useLayoutEffect(() => void setAdminLocale(locale, { remember: false }).catch(() => undefined), [locale])
  // "Preview dark" of the editor's View menu; the page is light otherwise, whatever the admin's theme.
  useLayoutEffect(() => {
    document.documentElement.classList.toggle('dark', dark)
    document.documentElement.style.colorScheme = dark ? 'dark' : 'light'
  }, [dark])
  const drawn = useMemo(() => ({ page, content: <AppDesignRoot sections={sections}>{content}</AppDesignRoot> }), [page, content, sections])

  return (
    <div className="min-h-svh bg-canvas text-foreground [--topbar-height:0px]">
      <div aria-hidden className="fixed inset-y-0 left-0 hidden w-sidebar bg-sidebar opacity-60 shadow-card md:block" />
      <div className="min-w-0 p-4 md:ml-sidebar md:p-6">
        <AppCanvasCtx value={drawn}>
          <Outlet />
        </AppCanvasCtx>
      </div>
    </div>
  )
}

/** The canvas starts once we know who is signed in (the page asks for its permissions). */
function Session({ page }: { page: string }) {
  const { data } = useCurrentUserQuery()
  if (!data) return null
  return (
    <>
      <WornStyles />
      <CanvasApp host={(view) => <PageHost page={page} {...view} />} />
    </>
  )
}

function PageFailed() {
  const t = useT()
  return (
    <p role="alert" className="p-6 text-center text-sm text-muted-foreground">
      {t('appDesigns.canvas.failed')}
    </p>
  )
}

/** U2: in the place of a page of one record while none is chosen; what the design adds around it can be edited. */
function NoRecord() {
  const t = useT()
  return <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">{t('appDesigns.canvas.needsRecord')}</p>
}

const NO_RECORD = '/-'

/** The admin's own route of the page, alone in a router that never leaves it. */
export function canvasRoutes(routes: RouteObject[], page: AppPageDefinition): RouteObject[] {
  const { lazy, element, Component } = matchRoutes(routes, page.route)?.at(-1)?.route ?? {}
  const own = [
    { path: page.route, lazy, element, Component, errorElement: <PageFailed /> } as RouteObject,
    { path: NO_RECORD, element: <NoRecord /> },
  ]
  return [
    {
      element: <Session page={page.id} />,
      // U5b: a window stands on the page it is opened from, which is drawn as people see it.
      children: [{ element: <FramedPage id={page.window?.page ?? page.id} />, children: own }, { path: '*', element: <PageFailed /> }],
    },
  ]
}

/** `at`: the address the page is shown at (a page of one record has none without it). */
export function AppCanvas({ routes, page, at = null }: { routes: RouteObject[]; page: AppPageDefinition; at?: string | null }) {
  const [queryClient] = useState(createQueryClient)
  const [router] = useState(() => {
    const address = at !== null && matchPath(page.route, at) ? at : needsRecord(page) ? NO_RECORD : page.route.replace(/\/:.*$/, '')
    return createMemoryRouter(canvasRoutes(routes, page), { initialEntries: [address] })
  })
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <RouterProvider router={router} />
      </TooltipProvider>
    </QueryClientProvider>
  )
}
