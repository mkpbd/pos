import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import { createBrowserRouter, RouterProvider } from 'react-router'
import { createQueryClient } from '@/lib/query-client'
import { applySavedScheme } from './color-scheme'
import { openPreviewLink } from './preview-link'
import { storefrontRoutes } from './routes'
import './storefront.css'

// D1: a shopper's saved light / dark choice (toggle stores) before anything renders.
applySavedScheme()

// B23a: a phone preview link keeps showing drafts while the shopper clicks around (memory only).
openPreviewLink(window.location.search)

const queryClient = createQueryClient()
const router = createBrowserRouter(storefrontRoutes)

const root = document.getElementById('root')
if (!root) throw new Error('Root element #root not found')

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
)
