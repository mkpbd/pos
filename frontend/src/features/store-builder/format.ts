import { useEffect, useState } from 'react'
import { useI18n } from '@/i18n/use-i18n'

export const IS_MAC = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform ?? '')

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

/** "2 s ago", "3 min ago", else the time; re-rendered every second. */
export function useRelativeTime(at: number | null): string | null {
  const i18n = useI18n()
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (at === null) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [at])
  if (at === null) return null
  const seconds = Math.max(0, Math.round((now - at) / 1000))
  if (seconds < 60) return i18n.t('builderEditor.time.seconds', { count: seconds })
  if (seconds < 3600) return i18n.t('builderEditor.time.minutes', { count: Math.floor(seconds / 60) })
  return i18n.time(at, { hour: '2-digit', minute: '2-digit' })
}
