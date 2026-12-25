import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import type { RouteObject } from 'react-router'
import { appPage } from '../registry'
import { AppCanvas } from './app-canvas'
import { makeReadOnly } from './read-only-window'

/** U1: main.tsx hands the window over to the builder's canvas of an application page. */
export function startAppCanvas(root: HTMLElement, routes: RouteObject[], id: string): void {
  makeReadOnly()
  const page = appPage(id)
  if (!page) return
  const at = new URLSearchParams(window.location.search).get('at')
  createRoot(root).render(
    <StrictMode>
      <AppCanvas routes={routes} page={page} at={at} />
    </StrictMode>,
  )
}
