import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import type { RouteObject } from 'react-router'
import { setWindowDesigns } from '@/components/common/page-window-designs'
import FramedWindow from '../framed-window'
import { appPage } from '../registry'
import { AppCanvas } from './app-canvas'
import { makeReadOnly } from './read-only-window'

/** U1: main.tsx hands the window over to the builder's canvas of an application page. */
export function startAppCanvas(root: HTMLElement, routes: RouteObject[], id: string): void {
  makeReadOnly()
  const page = appPage(id)
  if (!page) return
  // U5b: the canvas of a window: the page it is opened from, with the window open and drawn by the draft.
  if (page.window) setWindowDesigns({ open: (id) => id === page.id, draw: (id, content) => (id === page.id ? <FramedWindow id={id}>{content}</FramedWindow> : content) })
  const at = new URLSearchParams(window.location.search).get('at')
  createRoot(root).render(
    <StrictMode>
      <AppCanvas routes={routes} page={page} at={at} />
    </StrictMode>,
  )
}
