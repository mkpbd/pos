import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { useCan } from '@/features/auth/use-auth'

/** SC6: a batch number that opens the batch trace (plain text without inventory.view). */
export function BatchLink({ id, children, className }: { id: string | null | undefined; children: ReactNode; className?: string }) {
  const can = useCan()
  if (!id || !can('inventory.view')) return <span className={className}>{children}</span>
  return <Link to={`/inventory/batches/${id}`} className={`underline-offset-4 hover:underline ${className ?? ''}`}>{children}</Link>
}
