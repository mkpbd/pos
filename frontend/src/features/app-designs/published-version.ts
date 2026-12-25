import { useState } from 'react'
import { useSearchParams } from 'react-router'
import { useAuth } from '@/features/auth/use-auth'

/**
 * The version of the design a page is drawn by, or undefined for the page as it was built (no
 * design, or `?original=1`). Decided when the page is opened: a design that goes live meanwhile
 * shows the next time, so nothing a person has typed on the page is lost.
 */
export function usePublishedVersion(page: string): number | undefined {
  const published = useAuth().app_designs?.[page]
  const [params] = useSearchParams()
  const now = { page, version: params.get('original') === '1' ? undefined : published }
  const [opened, setOpened] = useState(now)
  if (opened.page === page) return opened.version
  setOpened(now)
  return now.version
}
