import { useEffect, useMemo } from 'react'
import { useLocation } from 'react-router'
import { create } from 'zustand'
import { useCurrentUserQuery } from '@/features/auth/api'
import { compileAdminStyles } from './compile'
import type { AdminStyles } from './types'

/** The draft the styles screen tries on: only in this window, only while that screen is open. */
export const useTryOn = create<{ styles: AdminStyles | null }>()(() => ({ styles: null }))

/**
 * U7: the admin wears the published styles of the organization (they come with the session, so
 * nothing is asked for). `?original=1` shows it as it was built, as it does for page designs, and
 * print sheets are paper.
 */
export function WornStyles() {
  const { data } = useCurrentUserQuery()
  const { pathname, search } = useLocation()
  const trying = useTryOn((state) => state.styles)
  const styles = trying ?? data?.app_styles
  const plain = pathname.endsWith('/print') || (!trying && new URLSearchParams(search).get('original') === '1')
  return styles && !plain ? <StyleSheet styles={styles} /> : null
}

/** The styles as a stylesheet of this document. */
export function StyleSheet({ styles }: { styles: AdminStyles }) {
  const css = useMemo(() => compileAdminStyles(styles), [styles])
  const { font } = styles
  useEffect(() => {
    if (font) void import('@/storefront/font-loader').then(({ loadFont }) => loadFont(font))
  }, [font])
  return css ? <style data-admin-styles="">{css}</style> : null
}
