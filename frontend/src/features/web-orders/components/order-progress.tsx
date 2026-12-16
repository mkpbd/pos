import { CheckIcon } from 'lucide-react'
import type { WebOrder } from '@/features/web-orders/api'
import { formatDateTime, orderProgress } from '@/features/web-orders/orders'
import { useT } from '@/i18n/use-i18n'
import { cn } from '@/lib/utils'

/** How far the order is: placed → confirmed → processing → shipped → delivered; nothing for a cancelled order. */
export function OrderProgress({ order, timeZone }: { order: WebOrder; timeZone: string | undefined }) {
  const t = useT()
  const steps = orderProgress(order)
  if (!steps) return null
  return (
    <ol className="grid grid-cols-5 rounded-md border bg-card px-1 py-3" aria-label={t('webOrders.progress.label')}>
      {steps.map((step, i) => (
        <li key={step.key} className="relative flex flex-col items-center gap-1 px-1 text-center text-xs" aria-current={step.state === 'current' ? 'step' : undefined}>
          {i > 0 && <span className={cn('absolute top-[0.6875rem] right-[calc(50%+1rem)] left-[calc(-50%+1rem)] h-0.5', step.state === 'todo' ? 'bg-border' : 'bg-primary')} aria-hidden />}
          <span
            className={cn(
              'relative flex size-6 items-center justify-center rounded-full border-2 text-xs font-medium',
              step.state === 'todo' ? 'border-border bg-card text-muted-foreground' : 'border-primary bg-primary text-primary-foreground',
              step.state === 'current' && 'ring-4 ring-primary/20',
            )}
            aria-hidden
          >
            {step.state === 'todo' ? i + 1 : <CheckIcon className="size-3.5" />}
          </span>
          <span className={cn(step.state === 'current' ? 'font-semibold' : step.state === 'todo' && 'text-muted-foreground')}>{step.label}</span>
          {step.at && <span className="text-muted-foreground max-sm:hidden">{formatDateTime(step.at, timeZone)}</span>}
        </li>
      ))}
    </ol>
  )
}
