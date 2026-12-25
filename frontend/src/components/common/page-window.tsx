import type { ReactNode } from 'react'
import { PageHeadCtx } from './page-head'
import { PagePlacesCtx, PartFormCtx, PartViewCtx } from './page-part-context'
import { windowDesigns } from './page-window-designs'

/**
 * U5b: what a dialog or a sheet shows (./page-window-designs.ts). It is never a piece of the page's
 * part it happens to be drawn in: an input in it with the name of one on the page stays the window's
 * own, and so do marks that a shared window carries for the pages that give it an id. `id`: its own
 * design, if it has one.
 */
export function WindowContent({ id, children }: { id: string | null; children: ReactNode }) {
  const designs = windowDesigns()
  return (
    <PagePlacesCtx value={null}>
      <PartViewCtx value={null}>
        <PartFormCtx value={null}>
          <PageHeadCtx value={null}>{id !== null && designs ? designs.draw(id, children) : children}</PageHeadCtx>
        </PartFormCtx>
      </PartViewCtx>
    </PagePlacesCtx>
  )
}
