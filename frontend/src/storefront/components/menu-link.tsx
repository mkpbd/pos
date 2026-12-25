import type { ComponentProps, MouseEvent, ReactNode } from 'react'
import { Link } from 'react-router'
import { isInternalLink } from '../internal-link'

type MenuLinkProps = Omit<ComponentProps<'a'>, 'href' | 'target' | 'rel'> & {
  url: string
  newTab?: boolean
  children: ReactNode
}

/**
 * Site paths navigate inside the SPA; absolute URLs are plain anchors. A new tab never
 * gets access to this window (rel noopener noreferrer).
 */
export function MenuLink({ url, newTab = false, children, ...props }: MenuLinkProps) {
  const tabProps = newTab ? { target: '_blank', rel: 'noopener noreferrer' } : {}

  // B24a: "#order" jumps smoothly to a section of this page, below a sticky header.
  if (url.startsWith('#')) {
    return (
      <a
        href={url}
        {...props}
        onClick={(event) => {
          props.onClick?.(event)
          if (!event.defaultPrevented) scrollToSection(event, url)
        }}
      >
        {children}
      </a>
    )
  }

  if (isInternalLink(url)) {
    return (
      <Link to={url} {...tabProps} {...props}>
        {children}
      </Link>
    )
  }

  return (
    <a href={url} {...(newTab ? tabProps : { rel: 'noopener noreferrer' })} {...props}>
      {children}
    </a>
  )
}

function scrollToSection(event: MouseEvent<HTMLAnchorElement>, hash: string) {
  const target = document.getElementById(hash.slice(1))
  if (!target) return
  event.preventDefault()
  const header = document.querySelector<HTMLElement>('[data-testid="site-header"]')
  const offset = header && getComputedStyle(header).position === 'sticky' ? header.getBoundingClientRect().height : 0
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
  window.scrollTo({ top: target.getBoundingClientRect().top + window.scrollY - offset, behavior: reduce ? 'auto' : 'smooth' })
  window.history.replaceState(window.history.state, '', hash)
}
