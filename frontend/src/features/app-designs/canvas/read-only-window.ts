/*
 * U1: the page builder's canvas draws the real application page, signed in as the designer, in a
 * window (iframe) of its own. Nothing there may change anything: every request that is not a read
 * is refused before it leaves the browser, whichever code sends it (the API client, uploads,
 * downloads that post, beacons, plain forms), code can start no download, print or new window, and
 * what the browser keeps for the real pages (the till's cart and lock, U2) is read but never written.
 * Clicks and keys never reach the page either (storefront/builder/canvas); this is the second lock.
 *
 * It holds for the whole life of the window and cannot be taken off; the editor's own window is
 * another one and keeps working.
 */

export class ReadOnlyWindowError extends Error {
  constructor(method: string, url: string) {
    super(`The page builder's canvas is read only: ${method} ${url} was not sent.`)
    this.name = 'ReadOnlyWindowError'
  }
}

const READS: ReadonlySet<string> = new Set(['GET', 'HEAD', 'OPTIONS'])

export function makeReadOnly(target: Window & typeof globalThis = window): void {
  const send = target.fetch.bind(target)
  target.fetch = (input, init) => {
    const request = typeof input === 'object' && 'method' in input ? input : null
    const method = (init?.method ?? request?.method ?? 'GET').toUpperCase()
    return READS.has(method) ? send(input, init) : Promise.reject(new ReadOnlyWindowError(method, request?.url ?? String(input)))
  }

  const xhr = target.XMLHttpRequest.prototype
  const open = xhr.open as (...args: unknown[]) => void
  xhr.open = function (this: XMLHttpRequest, method: string, url: string | URL, ...rest: unknown[]) {
    if (!READS.has(method.toUpperCase())) throw new ReadOnlyWindowError(method.toUpperCase(), String(url))
    open.call(this, method, url, ...rest)
  } as XMLHttpRequest['open']

  Object.defineProperty(target.navigator, 'sendBeacon', { configurable: true, value: () => false })
  target.HTMLFormElement.prototype.submit = () => {}
  // How a file is saved (lib/api/download.ts `saveBlob`) and how a page leaves by code.
  target.HTMLElement.prototype.click = () => {}
  target.open = () => null
  target.print = () => {}

  const storage = target.Storage.prototype
  storage.setItem = () => {}
  storage.removeItem = () => {}
  storage.clear = () => {}
}
