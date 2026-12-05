import { useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { PREVIEW_TOKEN_PARAM, previewLinkActive, previewLinkToken, withPreviewLink } from '../preview-link'

/**
 * B23a: while the store was opened with a phone preview link, links inside it keep the token —
 * after an in-store navigation the token goes back on the address (replace, same page), and a
 * clicked same-origin link (also opened in a new tab, or a plain link that reloads the page)
 * gets it on its href first. Nothing happens without a link (../preview-link.ts).
 */
export function PreviewLinkKeeper() {
  const location = useLocation()
  const navigate = useNavigate()
  const active = previewLinkActive()

  useEffect(() => {
    if (!active) return
    const params = new URLSearchParams(location.search)
    const token = previewLinkToken(location.search)
    if (params.has(PREVIEW_TOKEN_PARAM) || !token) return
    params.set(PREVIEW_TOKEN_PARAM, token)
    void navigate({ pathname: location.pathname, search: `?${params.toString()}`, hash: location.hash }, { replace: true, state: location.state, preventScrollReset: true })
  }, [active, location, navigate])

  useEffect(() => {
    if (!active) return
    const keep = (event: MouseEvent) => {
      const anchor = event.target instanceof Element ? event.target.closest('a[href]') : null
      if (!(anchor instanceof HTMLAnchorElement) || anchor.hasAttribute('download')) return
      // A jump on the same page stays a jump.
      if ((anchor.getAttribute('href') ?? '').startsWith('#')) return
      const next = withPreviewLink(anchor.href)
      if (next !== anchor.href) anchor.setAttribute('href', next)
    }
    document.addEventListener('click', keep, true)
    document.addEventListener('auxclick', keep, true)
    return () => {
      document.removeEventListener('click', keep, true)
      document.removeEventListener('auxclick', keep, true)
    }
  }, [active])

  return null
}
