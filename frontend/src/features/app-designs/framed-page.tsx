import { Outlet } from 'react-router'
import { PageHeadCtx, type PageHead } from '@/components/common/page-head'
import { AppPage } from './app-page'
import type { AppPageDefinition } from './define-page'
import type { PartView } from './part-view'
import { appPage } from './registry'

/** The page's title and description by the design; null for the page as it was built. */
function headOf(page: AppPageDefinition, view: PartView): PageHead | null {
  if (!view.designed) return null
  const fields = page.parts.page?.fields ?? {}
  return {
    // A live title (an order's number) has no field: it stays the page's own.
    title: (standard) => (fields.title ? view.mark('title', view.label('title', standard)) : standard),
    description: (standard) => (fields.description ? view.shows('description') && view.mark('description', view.label('description', standard)) : standard),
  }
}

/** U2: an admin page as one part of its design (./frames.ts); the route inside is the page itself. */
export default function FramedPage({ id }: { id: string }) {
  const page = appPage(id)
  if (!page) return <Outlet />
  return (
    <AppPage
      page={page}
      parts={{
        page: (view: PartView<never>) => (
          <PageHeadCtx value={headOf(page, view as PartView)}>
            <Outlet />
          </PageHeadCtx>
        ),
      }}
    >
      {(part) => part('page')}
    </AppPage>
  )
}
