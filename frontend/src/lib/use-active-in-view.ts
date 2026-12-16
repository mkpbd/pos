import { useEffect, useRef } from 'react'

/**
 * A row of links that scrolls sideways shows its current link: on phones the current page would otherwise
 * be out of sight. Put the ref on the row (it must be `relative`); `current` changes when the page does.
 */
export function useActiveInView<T extends HTMLElement>(current: string) {
  const row = useRef<T>(null)
  useEffect(() => {
    const active = row.current?.querySelector<HTMLElement>('[aria-current]')
    if (row.current && active) row.current.scrollLeft = active.offsetLeft - (row.current.clientWidth - active.offsetWidth) / 2
  }, [current])
  return row
}
