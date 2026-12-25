import { Outlet } from 'react-router'
import { AppPage } from './app-page'
import { appPage } from './registry'

/** U2: an admin page drawn by its design; the route inside is the page itself. */
export default function FramedPage({ id }: { id: string }) {
  const page = appPage(id)
  if (!page) return <Outlet />
  return (
    <AppPage page={page}>
      <Outlet />
    </AppPage>
  )
}
