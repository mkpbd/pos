import { createContext, use, type ReactNode } from 'react'

/** U2: what a published page design (or the page builder's canvas) puts in place of a page's title and description. */
export type PageHead = { title: (standard: ReactNode) => ReactNode; description: (standard: ReactNode) => ReactNode }

/** Null on every page without a design: its own words. Set by features/app-designs/framed-page.tsx. */
export const PageHeadCtx = createContext<PageHead | null>(null)

/** The title of a page that has its own `<h1>` instead of a `PageHeader`. */
export function PageTitle({ children }: { children: ReactNode }): ReactNode {
  const head = use(PageHeadCtx)
  return head ? head.title(children) : children
}
