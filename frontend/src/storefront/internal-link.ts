/** Site-relative paths stay in the SPA; absolute URLs are external links. */
export function isInternalLink(url: string): boolean {
  return url.startsWith('/') && !url.startsWith('//')
}
