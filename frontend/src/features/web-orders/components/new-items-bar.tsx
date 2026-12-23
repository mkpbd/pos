import { useState } from 'react'
import { BellRingIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useT } from '@/i18n/use-i18n'

/**
 * WO3 / WR1: "3 new orders — Show" when the newest record changed since the list was opened
 * (or Show was last pressed). It counts from the total seen then; the newest record already on
 * screen means nothing new to point at.
 */
export function NewItemsBar({ latest, shownIds, label, onShow }: { latest: { id: string | null; total: number } | undefined; shownIds: string[]; label: (count: number) => string; onShow: () => void }) {
  const t = useT()
  const [base, setBase] = useState<{ id: string | null; total: number } | null>(null)
  if (latest && base === null) setBase(latest)
  if (latest && base && latest.id !== base.id && latest.id && shownIds.includes(latest.id)) setBase(latest)
  if (!latest || !base || latest.id === base.id || !latest.id) return null
  const count = Math.max(1, latest.total - base.total)
  return (
    <div role="status" className="flex flex-wrap items-center gap-2 rounded-md border border-primary/30 bg-primary/5 px-3 py-2 text-sm" data-testid="new-items">
      <BellRingIcon className="size-4 text-primary" aria-hidden />
      <span className="font-medium">{label(count)}</span>
      <Button
        size="sm"
        variant="outline"
        className="ms-auto"
        onClick={() => {
          setBase(latest)
          onShow()
        }}
      >
        {t('webOrders.list.showNew')}
      </Button>
    </div>
  )
}
