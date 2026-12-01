import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider } from 'react-router'
import { AppProviders } from '@/app/providers'
import { routes } from '@/app/routes'
import { adminRequestHeaders } from '@/app/request-headers'
import { initAdminLocale } from '@/i18n/runtime'
import { setContextHeaderProvider } from '@/lib/api/client'
import './index.css'

// Every API request carries the active branch and the admin's language.
setContextHeaderProvider(adminRequestHeaders)

// The back office lives under /admin; the storefront (storefront.html) owns every other path.
const ADMIN_BASENAME = '/admin'

const router = createBrowserRouter(routes, { basename: ADMIN_BASENAME })

const root = document.getElementById('root')
if (!root) throw new Error('Root element #root not found')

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
