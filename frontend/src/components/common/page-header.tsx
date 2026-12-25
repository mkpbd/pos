import { use, type ReactNode } from 'react'
import { PageHeadCtx, PageTitle } from './page-head'
import { InDesignOrder, PagePart } from './page-part'

type Props = { title: ReactNode; description?: ReactNode; actions?: ReactNode }

/** The page's heading, with its buttons (`PageItem`s, so a page design can move them). It is the page's `header` part. */
export function PageHeader(props: Props) {
  return (
    <PagePart id="header">
      <Heading {...props} />
    </PagePart>
  )
}

function Heading({ title, description, actions }: Props) {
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
      {actions && (
        <div className="flex flex-wrap items-center gap-2">
          <InDesignOrder>{actions}</InDesignOrder>
        </div>
      )}
    </div>
  )
}
