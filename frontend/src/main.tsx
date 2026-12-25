import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider } from 'react-router'
import { AppProviders } from '@/app/providers'
import { routes } from '@/app/routes'
import { adminRequestHeaders } from '@/app/request-headers'
import { appCanvasPage } from '@/features/app-designs/canvas/address'
import { initAdminLocale } from '@/i18n/runtime'
import { setContextHeaderProvider } from '@/lib/api/client'
import './index.css'

// Every API request carries the active branch and the admin's language.
setContextHeaderProvider(adminRequestHeaders)

// The back office lives under /admin; the storefront (storefront.html) owns every other path.
const ADMIN_BASENAME = '/admin'

const root = document.getElementById('root')
if (!root) throw new Error('Root element #root not found')

// U1: this window is the page builder's canvas of an application page (an iframe of the editor), not the admin.
const canvasPage = appCanvasPage(window.location.pathname)
if (canvasPage !== null) {
  void import('@/features/app-designs/canvas/start').then(({ startAppCanvas }) => startAppCanvas(root, routes, canvasPage))
} else {
  const router = createBrowserRouter(routes, { basename: ADMIN_BASENAME })
  // BN1: a device last used in Bangla loads that dictionary before the first paint.
  void initAdminLocale().then(() =>
    createRoot(root).render(
      <StrictMode>
        <AppProviders>
          <RouterProvider router={router} />
        </AppProviders>
      </StrictMode>,
    ),
  )
}
