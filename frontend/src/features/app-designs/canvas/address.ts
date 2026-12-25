/** U1: where the canvas of an application page is (the admin's own index.html, see main.tsx), next to the store's /admin/builder-canvas. */
export const APP_CANVAS_PATH = '/admin/app-canvas/'

export const appCanvasUrl = (page: string) => `${APP_CANVAS_PATH}${encodeURIComponent(page)}`

/** The application page a window's address is the canvas of, or null for the admin itself. */
export function appCanvasPage(pathname: string): string | null {
  if (!pathname.startsWith(APP_CANVAS_PATH)) return null
  try {
    return decodeURIComponent(pathname.slice(APP_CANVAS_PATH.length).replace(/\/$/, ''))
  } catch {
    return ''
  }
}
