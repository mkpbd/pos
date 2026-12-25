/** U1: where the canvas of an application page is (the admin's own index.html, see main.tsx), next to the store's /admin/builder-canvas. */
export const APP_CANVAS_PATH = '/admin/app-canvas/'

/** `at`: the address the page is shown at there (one sale of "One sale"); null when it needs a record and none is chosen. */
export const appCanvasUrl = (page: string, at: string | null = null) => `${APP_CANVAS_PATH}${encodeURIComponent(page)}${at === null ? '' : `?at=${encodeURIComponent(at)}`}`

/** The application page a window's address is the canvas of, or null for the admin itself. */
export function appCanvasPage(pathname: string): string | null {
  if (!pathname.startsWith(APP_CANVAS_PATH)) return null
  try {
    return decodeURIComponent(pathname.slice(APP_CANVAS_PATH.length).replace(/\/$/, ''))
  } catch {
    return ''
  }
}
