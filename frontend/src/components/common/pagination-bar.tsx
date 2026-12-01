import { ChevronLeftIcon, ChevronRightIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { Pagination } from '@/lib/api/client'
import { useT } from '@/i18n/use-i18n'

export function PaginationBar({ pagination, onPageChange }: { pagination: Pagination; onPageChange: (page: number) => void }) {
  const t = useT()
  const { current_page, last_page, total, per_page } = pagination
  if (total === 0) return null

  const from = (current_page - 1) * per_page + 1
  const to = Math.min(current_page * per_page, total)

  return (
    <nav aria-label={t('common.pagination.label')} className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
      <span>{t('common.pagination.range', { from: String(from), to: String(to), total: String(total) })}</span>
      <div className="flex items-center gap-1">
        <Button variant="outline" size="icon-sm" aria-label={t('common.pagination.previous')} disabled={current_page <= 1} onClick={() => onPageChange(current_page - 1)}>
          <ChevronLeftIcon />
        </Button>
        <span className="px-2">{t('common.pagination.page', { page: String(current_page), last: String(last_page) })}</span>
        <Button variant="outline" size="icon-sm" aria-label={t('common.pagination.next')} disabled={current_page >= last_page} onClick={() => onPageChange(current_page + 1)}>
          <ChevronRightIcon />
        </Button>
      </div>
    </nav>
  )
}
