import { lazy, Suspense } from 'react'
import { Outlet } from 'react-router'
import { LoadingState } from '@/components/common/state-views'
import { usePublishedVersion } from './published-version'

/** If its files cannot be loaded, the page shows as it was built. */
const FramedPage = lazy(() => import('./framed-page').catch(() => ({ default: () => <Outlet /> })))

/**
 * U2: around every admin page (app/routes.tsx). Without a published design it is only the page:
 * no request and no code more. With one, the page stands where the design puts it, with the
 * design's words and extra content. Pages that hand over their own parts do this themselves (./app-page.tsx).
 */
export function DesignFrame({ page }: { page: string }) {
  if (usePublishedVersion(page) === undefined) return <Outlet />
  return (
    <Suspense fallback={<LoadingState rows={5} />}>
      <FramedPage key={page} id={page} />
    </Suspense>
  )
}
