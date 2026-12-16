import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

/*
 * The shape of a page while its data loads, so the content does not jump in under a spinner. Read
 * out as one status; the boxes themselves are hidden from assistive technology.
 */

function Box({ className }: { className?: string }) {
  return <Skeleton className={cn('bg-sf-border/60 motion-reduce:animate-none', className)} />
}

/** The front page: a banner and a row of products. */
export function HomeSkeleton({ label }: { label: string }) {
  return (
    <div role="status" data-testid="home-skeleton">
      <span className="sr-only">{label}</span>
      <div aria-hidden>
        <Box className="h-56 w-full rounded-none sm:h-80 lg:h-[28rem]" />
        <div className="mx-auto max-w-sf px-4 py-10">
          <Box className="mx-auto mb-8 h-9 w-56" />
          <div className="grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-3 lg:grid-cols-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className={cn('flex flex-col gap-3', i === 3 && 'md:hidden lg:flex')}>
                <Box className="aspect-square w-full rounded-sf-card" />
                <Box className="h-5 w-4/5" />
                <Box className="h-5 w-1/3" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

/** The product page: the picture beside the name, price and buy buttons. */
export function ProductSkeleton({ label }: { label: string }) {
  return (
    <div role="status" className="mx-auto max-w-sf px-4 py-8" data-testid="product-skeleton">
      <span className="sr-only">{label}</span>
      <div aria-hidden className="grid gap-8 md:grid-cols-2 lg:gap-12">
        <Box className="aspect-square w-full rounded-sf-card" />
        <div className="flex flex-col gap-5">
          <Box className="h-10 w-4/5" />
          <Box className="h-8 w-1/3" />
          <Box className="h-5 w-1/2" />
          <Box className="h-24 w-full" />
          <Box className="h-12 w-full" />
          <Box className="h-12 w-full" />
        </div>
      </div>
    </div>
  )
}
