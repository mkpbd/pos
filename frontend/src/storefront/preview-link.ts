/*
 * B23a: a phone preview link (`?preview=draft&preview_token=…`, made in the page builder) follows
 * the shopper through the store. The token the store was opened with is kept in memory for this
 * page load only (never stored), sent with every /store/* request (./http.ts) and put back on the
 * address after each in-store navigation and on same-origin links when they are clicked
 * (./components/preview-link-keeper.tsx), so every page shows the drafts of the link's store
 * (the API decides; an expired or stopped link shows the published store). Canonical, og:url and
 * share links are built without query strings, so the token never reaches them; such pages are
 * noindex and count as previews (no visits, pixels or assistant).
 */

export const PREVIEW_TOKEN_PARAM = 'preview_token'

/** The shape of the tokens the API makes (32 random bytes, base64url): only those are carried along. */
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/

let opened: string | null = null

function fromSearch(search: string): string | null {
  return new URLSearchParams(search).get(PREVIEW_TOKEN_PARAM) || null
}

/** At start-up (./main.tsx): the token of the address the store was opened with, if any. */
export function openPreviewLink(search: string): void {
  const token = fromSearch(search)
  if (token && TOKEN_PATTERN.test(token)) opened = token
}

/** The token to send: the address's own, else the one the store was opened with. */
export function previewLinkToken(search: string = typeof window === 'undefined' ? '' : window.location.search): string | null {
  return fromSearch(search) ?? opened
}

/** Whether this page load came from a phone preview link (it stays a preview while clicking around). */
export function previewLinkActive(): boolean {
  return opened !== null
}

/**
 * `href` with the open link's token, when it is an address of this store (same origin, not under
 * /admin or /api) that lacks one; anything else unchanged.
 */
export function withPreviewLink(href: string, origin: string = window.location.origin): string {
  if (opened === null) return href
  let url: URL
  try {
    url = new URL(href, origin)
  } catch {
    return href
  }
  if (url.origin !== origin || url.searchParams.has(PREVIEW_TOKEN_PARAM)) return href
  if (/^\/(admin|api)(\/|$)/.test(url.pathname)) return href
  url.searchParams.set(PREVIEW_TOKEN_PARAM, opened)
  // An absolute address stays absolute; a path stays a path.
  return /^([a-z][a-z0-9+.-]*:|\/\/)/i.test(href) ? url.href : `${url.pathname}${url.search}${url.hash}`
}

/** Tests: forget the link this "page load" was opened with. */
export function resetPreviewLinkForTests(): void {
  opened = null
}
