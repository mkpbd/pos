import { useState } from 'react'
import { Link } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { ExternalLinkIcon, LayoutTemplateIcon, Loader2Icon, PaintbrushIcon, PencilIcon, Undo2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { PageHeader } from '@/components/common/page-header'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { useCan } from '@/features/auth/use-auth'
import { lastEdited } from '@/features/store-builder/pages/page-helpers'
import { ListRow, StatusBadges } from '@/features/store-builder/pages/page-rows'
import { useUnpublishTemplateMutation } from '@/features/store-builder/store-pages-api'
import { errorMessage } from '@/i18n/api-errors'
import { useI18n } from '@/i18n/use-i18n'
import { refreshAppDesigns, useAppDesignsQuery, type AppDesignEntry } from '../api'
import { appPage } from '../registry'
import { useDesignPage } from '../use-design-page'

/**
 * /page-designs (U1, `app_design.manage`): the admin pages that can be designed with the page
 * builder. A page without a published design shows as it was built; "Reset to original" takes a
 * design off the page and keeps it and its versions.
 */
export function PageDesignsPage() {
  const { t, locale } = useI18n()
  const can = useCan()
  const queryClient = useQueryClient()
  const { data, error, isPending, refetch } = useAppDesignsQuery()
  const design = useDesignPage()
  const unpublish = useUnpublishTemplateMutation()
  const [resetting, setResetting] = useState<AppDesignEntry | null>(null)

  const nameOf = (entry: AppDesignEntry) => {
    const page = appPage(entry.page)
    return page ? t(page.title) : entry.title
  }
  const reset = (entry: AppDesignEntry) =>
    unpublish.mutate(entry.document!.id, {
      onSuccess: () => {
        toast.success(t('appDesigns.list.resetDone', { name: nameOf(entry) }))
        refreshAppDesigns(queryClient)
        setResetting(null)
      },
      onError: (e) => toast.error(errorMessage(e)),
    })

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <PageHeader title={t('appDesigns.list.title')} description={t('appDesigns.list.description')} />
      {isPending ? (
        <LoadingState rows={3} label={t('appDesigns.list.loading')} />
      ) : error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : data.length === 0 ? (
        <EmptyState title={t('appDesigns.list.empty')} description={t('appDesigns.list.emptyHint')} />
      ) : (
        <Card>
          <CardContent className="flex flex-col gap-3">
            <ul className="divide-y" aria-label={t('appDesigns.list.label')}>
              {data.map((entry) => {
                const name = nameOf(entry)
                const { document } = entry
                const starting = design.isPending && design.variables === entry.page
                return (
                  <ListRow
                    key={entry.page}
                    testId={`page-design-${entry.page}`}
                    title={
                      <span className="flex items-center gap-2">
                        <LayoutTemplateIcon className="size-4 text-muted-foreground" aria-hidden /> {name}
                      </span>
                    }
                    detail={[document?.published ? null : t('appDesigns.list.original'), document && lastEdited(document, locale)].filter(Boolean).join(' ')}
                    status={document ? <StatusBadges summary={document} /> : undefined}
                  >
                    {document ? (
                      <Button variant="outline" size="sm" asChild>
                        <Link to={`/storefront/builder/${document.id}`} aria-label={t('appDesigns.list.editAria', { name })}>
                          <PencilIcon aria-hidden /> {t('appDesigns.list.edit')}
                        </Link>
                      </Button>
                    ) : (
                      <Button variant="outline" size="sm" disabled={design.isPending} aria-label={t('appDesigns.list.designAria', { name })} title={t('appDesigns.list.designHint')} onClick={() => design.mutate(entry.page)}>
                        {starting ? <Loader2Icon className="animate-spin" aria-hidden /> : <PaintbrushIcon aria-hidden />} {t('appDesigns.list.design')}
                      </Button>
                    )}
                    <Button variant="ghost" size="sm" asChild>
                      <Link to={entry.route} aria-label={t('appDesigns.list.openAria', { name })}>
                        <ExternalLinkIcon aria-hidden /> {t('appDesigns.list.open')}
                      </Link>
                    </Button>
                    {document?.published && can('app_design.publish') && (
                      <Button variant="ghost" size="sm" aria-label={t('appDesigns.list.resetAria', { name })} onClick={() => setResetting(entry)}>
                        <Undo2Icon aria-hidden /> {t('appDesigns.list.reset')}
                      </Button>
                    )}
                  </ListRow>
                )
              })}
            </ul>
            <p className="text-xs text-muted-foreground">{t('appDesigns.list.rule')}</p>
          </CardContent>
        </Card>
      )}
      <ConfirmDialog
        open={resetting !== null}
        onOpenChange={(open) => !open && setResetting(null)}
        title={t('appDesigns.list.resetTitle', { name: resetting ? nameOf(resetting) : '' })}
        description={t('appDesigns.list.resetText')}
        confirmLabel={t('appDesigns.list.reset')}
        pending={unpublish.isPending}
        onConfirm={() => resetting && reset(resetting)}
      />
    </div>
  )
}
