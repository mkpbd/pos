import type { ReactNode } from 'react'
import { AlertTriangleIcon, InboxIcon, RotateCwIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { ApiError } from '@/lib/api/client'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'

export function LoadingState({ rows = 3, label: given }: { rows?: number; label?: string }) {
  const t = useT()
  const label = given ?? t('common.loading')
  return (
    <div role="status" aria-label={label} className="flex flex-col gap-3">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-10 w-full" />
      ))}
      <span className="sr-only">{label}…</span>
    </div>
  )
}

export function ErrorState({ error, onRetry, title }: { error: unknown; onRetry?: () => void; title?: string }) {
  const t = useT()
  const message = error instanceof Error ? errorMessage(error) : t('common.error.unexpected')
  const requestId = error instanceof ApiError ? error.requestId : null

  return (
    <div role="alert" className="flex flex-col items-center gap-3 rounded-lg border border-destructive/30 bg-destructive/5 p-8 text-center">
      <AlertTriangleIcon className="size-8 text-destructive" aria-hidden />
      <div className="space-y-1">
        <p className="font-medium">{title ?? t('common.error.title')}</p>
        <p className="text-sm text-muted-foreground">{message}</p>
        {requestId && <p className="font-mono text-xs text-muted-foreground">{t('common.error.reference', { id: requestId })}</p>}
      </div>
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry}>
          <RotateCwIcon data-icon="inline-start" />
          {t('common.retry')}
        </Button>
      )}
    </div>
  )
}

export function EmptyState({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed p-8 text-center">
      <InboxIcon className="size-8 text-muted-foreground" aria-hidden />
      <div className="space-y-1">
        <p className="font-medium">{title}</p>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      {action}
    </div>
  )
}
