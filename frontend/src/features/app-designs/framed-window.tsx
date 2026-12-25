import type { ReactNode } from 'react'
import { AppWindow } from './app-page'
import { appPage } from './registry'

/** U5b: a window drawn by its design; `children`: the window's content as it was built. Loaded only for a window that has one (./window-frame.tsx). */
export default function FramedWindow({ id, version, waiting, children }: { id: string; version?: number; waiting?: ReactNode; children: ReactNode }) {
  const page = appPage(id)
  if (!page) return children
  return (
    <AppWindow page={page} version={version} waiting={waiting}>
      {children}
    </AppWindow>
  )
}
