import { use, type ReactNode } from 'react'
import { PageHeadCtx, PageTitle } from './page-head'

export function PageHeader({ title, description, actions }: { title: ReactNode; description?: ReactNode; actions?: ReactNode }) {
  const head = use(PageHeadCtx)
  const about = head ? head.description(description) : description
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="font-heading text-2xl font-semibold tracking-tight">
          <PageTitle>{title}</PageTitle>
        </h1>
        {about && <p className="text-sm text-muted-foreground">{about}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}
