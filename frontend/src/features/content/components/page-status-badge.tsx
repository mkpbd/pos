import { Badge } from '@/components/ui/badge'
import type { CmsPageSummary } from '@/features/content/api'
import { useT } from '@/i18n/use-i18n'

export function PageStatusBadge({ page }: { page: Pick<CmsPageSummary, 'status' | 'is_visible'> }) {
  const t = useT()
  if (page.status === 'draft') return <Badge variant="soft">{t('content.status.draft')}</Badge>
  return page.is_visible ? <Badge variant="success">{t('content.status.published')}</Badge> : <Badge variant="info">{t('content.status.scheduled')}</Badge>
}
