import { use } from 'react'
import { cn } from '@/lib/utils'
import { useIsCanvas } from '../elements/canvas-sample'
import type { RenderElement } from '../types'
import { AppPartsCtx } from './app-parts'

/**
 * U1: a block of the application page, drawn by the page itself. `b-picks` on the canvas: its
 * columns, inputs and buttons can be clicked one by one, as a checkout part's fields. A block that
 * has nothing to show right now takes no room (app-design.css).
 */
export function AppPartContent({ element }: { element: RenderElement }) {
  const draw = use(AppPartsCtx)
  const canvas = useIsCanvas()
  if (!draw) return null
  return (
    <div data-b={element.id} className={cn('b-app-part', canvas && 'b-picks')}>
      {draw(element)}
    </div>
  )
}
