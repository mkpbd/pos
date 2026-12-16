import { Link } from 'react-router'
import { CheckIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useLocale } from '../i18n/locale'
import type { MessageKey } from '../i18n/en'

const STEPS: readonly { key: 'cart' | 'checkout' | 'done'; label: MessageKey }[] = [
  { key: 'cart', label: 'checkout.steps.cart' },
  { key: 'checkout', label: 'checkout.steps.checkout' },
  { key: 'done', label: 'checkout.steps.done' },
]

/** Where the shopper is: Cart → Checkout → Order placed. On the standard cart and checkout pages; a step already done links back. */
export function CheckoutSteps({ current }: { current: 'cart' | 'checkout' }) {
  const { t, formatNumber } = useLocale()
  const at = STEPS.findIndex((step) => step.key === current)

  return (
    <nav aria-label={t('checkout.steps.label')} className="mb-6" data-testid="checkout-steps">
      <ol className="flex items-center gap-2 text-sm sm:gap-3">
        {STEPS.map((step, i) => {
          const done = i < at
          const active = i === at
          const content = (
            <>
              <span
                aria-hidden
                className={cn(
                  'grid size-7 shrink-0 place-items-center rounded-full border-2 text-xs font-bold',
                  done || active ? 'border-sf-accent bg-sf-accent text-sf-accent-foreground' : 'border-sf-border text-sf-text',
                )}
              >
                {done ? <CheckIcon className="size-4" /> : formatNumber(String(i + 1))}
              </span>
              <span className={active ? 'font-bold text-sf-heading' : 'font-medium'}>{t(step.label)}</span>
            </>
          )
          return (
            <li key={step.key} className="flex items-center gap-2 sm:gap-3" aria-current={active ? 'step' : undefined}>
              {i > 0 && <span aria-hidden className={cn('h-0.5 w-4 shrink-0 sm:w-12', i <= at ? 'bg-sf-accent' : 'bg-sf-border')} />}
              {done ? (
                <Link to="/cart" className="flex items-center gap-2 hover:text-sf-accent">
                  {content}
                </Link>
              ) : (
                <span className="flex items-center gap-2">{content}</span>
              )}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
