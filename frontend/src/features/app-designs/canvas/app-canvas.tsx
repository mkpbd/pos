import { useLayoutEffect, useMemo, useState } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { createMemoryRouter, matchRoutes, Outlet, RouterProvider, type RouteObject } from 'react-router'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useCurrentUserQuery } from '@/features/auth/api'
import { setAdminLocale } from '@/i18n/runtime'
import { useT } from '@/i18n/use-i18n'
import { createQueryClient } from '@/lib/query-client'
import { CanvasApp, type CanvasFrameView } from '@/storefront/builder/canvas/canvas-app'
import { AppCanvasCtx } from '../app-page'
import { AppDesignRoot } from '../app-design-root'
import type { AppPageDefinition } from '../define-page'

/*
 * U1: the editor's canvas for an application page: the page itself with the designer's own data,
 * drawn by the draft the editor sends. It speaks the builder canvas's protocol (CanvasApp); only
 * the surroundings differ: the admin's styles, language and dark mode instead of the store's.
 */

/** The page at its place in the admin's content area (the menu is an empty strip, so its width is the real one). */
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
    <div className="min-h-svh bg-canvas text-foreground">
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
  return data ? <CanvasApp host={(view) => <PageHost page={page} {...view} />} /> : null
}

function PageFailed() {
  const t = useT()
  return (
    <p role="alert" className="p-6 text-center text-sm text-muted-foreground">
      {t('appDesigns.canvas.failed')}
    </p>
  )
}

/** The admin's own route of the page, alone in a router that never leaves it. */
export function canvasRoutes(routes: RouteObject[], page: AppPageDefinition): RouteObject[] {
  const { lazy, element, Component } = matchRoutes(routes, page.route)?.at(-1)?.route ?? {}
  return [
    {
      element: <Session page={page.id} />,
      children: [
        { path: page.route, lazy, element, Component, errorElement: <PageFailed /> } as RouteObject,
        { path: '*', element: <PageFailed /> },
      ],
    },
  ]
}

export function AppCanvas({ routes, page }: { routes: RouteObject[]; page: AppPageDefinition }) {
  const [queryClient] = useState(createQueryClient)
  const [router] = useState(() => createMemoryRouter(canvasRoutes(routes, page), { initialEntries: [page.route] }))
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <RouterProvider router={router} />
      </TooltipProvider>
    </QueryClientProvider>
  )
}
