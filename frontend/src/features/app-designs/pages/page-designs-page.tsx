import { useDeferredValue, useState } from 'react'
import { Link } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { ExternalLinkIcon, LayoutTemplateIcon, Loader2Icon, PaintbrushIcon, PencilIcon, SearchIcon, Undo2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { PageHeader } from '@/components/common/page-header'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { lastEdited } from '@/features/store-builder/pages/page-helpers'
import { ListRow, StatusBadges } from '@/features/store-builder/pages/page-rows'
import { useUnpublishTemplateMutation } from '@/features/store-builder/store-pages-api'
import { errorMessage } from '@/i18n/api-errors'
import type { AdminMessageKey } from '@/i18n/types'
import { useI18n } from '@/i18n/use-i18n'
import { refreshAppDesigns, useAppDesignsQuery, type AppDesignEntry } from '../api'
import type { AppPageDefinition } from '../define-page'
import { usePageName } from '../page-name'
import { listAddress, pageAddress } from '../record-address'
import { appPage } from '../registry'
import { useDesignPage } from '../use-design-page'

type Row = { entry: AppDesignEntry; page: AppPageDefinition; name: string }

/**
 * /page-designs (U1, `app_design.manage`): the admin pages that can be designed with the page
 * builder, searched and grouped by the part of the admin they are in (U2). A page without a
 * published design shows as it was built; "Reset to original" takes a design off the page and
 * keeps it and its versions.
 */
export function PageDesignsPage() {
  const { t, locale } = useI18n()
  const can = useCan()
  const queryClient = useQueryClient()
  const { data, error, isPending, refetch } = useAppDesignsQuery()
  const design = useDesignPage()
  const unpublish = useUnpublishTemplateMutation()
  const organization = useAuth().organization?.id ?? ''
  const nameOf = usePageName()
  const [resetting, setResetting] = useState<Row | null>(null)
  const [search, setSearch] = useState('')
  const [designedOnly, setDesignedOnly] = useState(false)
  const words = useDeferredValue(search).trim().toLowerCase()

  // A page this version of the app does not know cannot be designed with it.
  const rows = (data ?? []).flatMap<Row>((entry) => {
    const page = appPage(entry.page)
    return page ? [{ entry, page, name: nameOf(page) }] : []
  })
  const found = rows.filter(
    ({ entry, page, name }) => (!designedOnly || entry.document !== null) && (words === '' || [name, entry.title, t(page.group), page.route].some((text) => text.toLowerCase().includes(words))),
  )
  const groups = new Map<AdminMessageKey, Row[]>()
  for (const row of found) groups.set(row.page.group, [...(groups.get(row.page.group) ?? []), row])

  const reset = ({ entry, name }: Row) =>
    unpublish.mutate(entry.document!.id, {
      onSuccess: () => {
        toast.success(t('appDesigns.list.resetDone', { name }))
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
      ) : rows.length === 0 ? (
        <EmptyState title={t('appDesigns.list.empty')} description={t('appDesigns.list.emptyHint')} />
      ) : (
        <Card>
          <CardContent className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <div className="relative w-full sm:w-72">
                <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <Input type="search" className="pl-8" aria-label={t('appDesigns.list.search')} placeholder={t('appDesigns.list.search')} value={search} onChange={(e) => setSearch(e.target.value)} />
              </div>
              <Label className="flex items-center gap-2 font-normal">
                <Checkbox checked={designedOnly} onCheckedChange={(on) => setDesignedOnly(on === true)} /> {t('appDesigns.list.designedOnly')}
              </Label>
              <p role="status" className="ml-auto text-sm text-muted-foreground">{t('appDesigns.list.count', { count: found.length })}</p>
            </div>
            {found.length === 0 && <EmptyState title={t('appDesigns.list.noMatch')} description={t('appDesigns.list.noMatchHint')} />}
            {[...groups].map(([group, list]) => (
              <section key={group} aria-label={t(group)} className="flex flex-col gap-1">
                <h2 className="text-sm font-semibold text-heading">{t(group)}</h2>
                <ul className="divide-y" aria-label={t(group)}>
                  {list.map((row) => {
                    const { entry, page, name } = row
                    const { document } = entry
                    const starting = design.isPending && design.variables === entry.page
                    // A page of one record: opened and first designed from a record (../record-address.ts).
                    const address = pageAddress(page, organization)
                    return (
                      <ListRow
                        key={entry.page}
                        testId={`page-design-${entry.page}`}
                        title={
                          <span className="flex items-center gap-2">
                            <LayoutTemplateIcon className="size-4 text-muted-foreground" aria-hidden /> {name}
                          </span>
                        }
                        detail={[document?.published ? null : t('appDesigns.list.original'), document && lastEdited(document, locale), address === null && t('appDesigns.list.needsRecord')].filter(Boolean).join(' · ')}
                        status={document ? <StatusBadges summary={document} /> : undefined}
                      >
                        {document ? (
                          <Button variant="outline" size="sm" asChild>
                            <Link to={`/storefront/builder/${document.id}`} aria-label={t('appDesigns.list.editAria', { name })}>
                              <PencilIcon aria-hidden /> {t('appDesigns.list.edit')}
                            </Link>
                          </Button>
                        ) : (
                          address !== null && (
                            <Button variant="outline" size="sm" disabled={design.isPending} aria-label={t('appDesigns.list.designAria', { name })} title={t('appDesigns.list.designHint')} onClick={() => design.mutate(entry.page)}>
                              {starting ? <Loader2Icon className="animate-spin" aria-hidden /> : <PaintbrushIcon aria-hidden />} {t('appDesigns.list.design')}
                            </Button>
                          )
                        )}
                        <Button variant="ghost" size="sm" asChild>
                          <Link to={address ?? listAddress(page)} aria-label={t(address === null ? 'appDesigns.list.findAria' : 'appDesigns.list.openAria', { name })}>
                            {address === null ? <SearchIcon aria-hidden /> : <ExternalLinkIcon aria-hidden />} {t(address === null ? 'appDesigns.list.find' : 'appDesigns.list.open')}
                          </Link>
                        </Button>
                        {document?.published && can('app_design.publish') && (
                          <Button variant="ghost" size="sm" aria-label={t('appDesigns.list.resetAria', { name })} onClick={() => setResetting(row)}>
                            <Undo2Icon aria-hidden /> {t('appDesigns.list.reset')}
                          </Button>
                        )}
                      </ListRow>
                    )
                  })}
                </ul>
              </section>
            ))}
            <p className="text-xs text-muted-foreground">{t('appDesigns.list.rule')}</p>
          </CardContent>
        </Card>
      )}
      <ConfirmDialog
        open={resetting !== null}
        onOpenChange={(open) => !open && setResetting(null)}
        title={t('appDesigns.list.resetTitle', { name: resetting?.name ?? '' })}
        description={t('appDesigns.list.resetText')}
        confirmLabel={t('appDesigns.list.reset')}
        pending={unpublish.isPending}
        onConfirm={() => resetting && reset(resetting)}
      />
    </div>
  )
}
