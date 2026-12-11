import { Loader2Icon, PaintbrushIcon } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import type { DocumentSummary } from '@/features/store-builder/api'
import { EditLink } from '@/features/store-builder/pages/page-rows'
import { useStartDocument } from '@/features/store-builder/pages/use-start-document'
import { useT } from '@/i18n/use-i18n'

/*
 * RP CP3: "Design with page builder" from Content → Pages. A content page's design is the builder
 * document `cms:<page id>` (B4), the same one the builder's Pages screen starts and edits; the
 * store shows its published version instead of the page text. Only for people who may use the
 * builder (storefront.manage, the editor's route guard); others see nothing of it.
 */

const CMS_PREFIX = 'cms:'

export type DesignStarter = ReturnType<typeof useStartDocument>

export function DesignedBadge() {
  const t = useT()
  return <Badge variant="soft">{t('content.pages.design.badge')}</Badge>
}

/** "Edit design" (opens the builder) when the page has a design, else "Design with page builder" (creates it, then opens it). */
export function PageDesignAction({ page, design, starter }: { page: { id: string; title: string }; design: DocumentSummary | undefined; starter: DesignStarter }) {
  const t = useT()
  if (design) return <EditLink summary={design} label={t('content.pages.design.edit')} name={page.title} />
  const key = `${CMS_PREFIX}${page.id}`
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      disabled={starter.pending}
      aria-label={t('content.pages.design.startAria', { name: page.title })}
      onClick={() => starter.start({ kind: 'page', key, title: page.title, from: 'cms' })}
    >
      {starter.pendingKey === key ? <Loader2Icon className="animate-spin" data-icon="inline-start" /> : <PaintbrushIcon data-icon="inline-start" />}
      {t('content.pages.design.start')}
    </Button>
  )
}
