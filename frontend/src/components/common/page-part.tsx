import { use, type ComponentProps, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { PageHeadCtx } from './page-head'
import { PagePlacesCtx, PartViewCtx, type Words } from './page-part-context'

/*
 * U4: a page marks, where it draws them, its blocks (`PagePart`) and their buttons and inputs
 * (`PageItem`); a table's columns have a `column` id on their heading and cells. `PageHeader`,
 * `SectionTabs` and `ListFilterBar` mark themselves. The ids are those of the page's definition
 * (`<page>.design.ts`). Without a design the marks add nothing to the
 * page: no element, no request, no code. With one, features/app-designs draws the page around them.
 */

const own: Words = (standard) => standard

/** A block of the page. Keep a `<form>` inside one part, and give a part all of its content in one place. */
export function PagePart({ id, children }: { id: string; children: ReactNode }): ReactNode {
  const design = use(PagePlacesCtx)
  if (!design?.knows(id)) return children
  const place = design.at(id)
  if (!place) return null
  return createPortal(
    <PartViewCtx value={place.view}>
      <PageHeadCtx value={place.view.head}>{children}</PageHeadCtx>
    </PartViewCtx>,
    place.element,
  )
}

/** A row of `PageItem`s: a design can put them in another order. */
export function PageItems({ children, ...props }: ComponentProps<'div'>) {
  return (
    <div {...props}>
      <InDesignOrder>{children}</InDesignOrder>
    </div>
  )
}

/** The same for a row that has its own element around it. */
export function InDesignOrder({ children }: { children: ReactNode }): ReactNode {
  const view = use(PartViewCtx)
  return view ? view.items(children) : children
}

/** A button or an input of a part. With words of its own: `{(words) => <Button>{words(t('…'))}</Button>}`. */
export function PageItem({ id, children }: { id: string; children: ReactNode | ((words: Words) => ReactNode) }): ReactNode {
  const view = use(PartViewCtx)
  const draw = (words: Words) => (typeof children === 'function' ? children(words) : children)
  return view ? view.item(id, draw) : draw(own)
}
