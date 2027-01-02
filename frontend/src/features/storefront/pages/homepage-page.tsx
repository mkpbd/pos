import { useState } from 'react'
import { ArrowDownIcon, ArrowUpIcon, CopyIcon, ExternalLinkIcon, InfoIcon, PencilIcon, PlusIcon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { PageItem, PageItems, PagePart } from '@/components/common/page-part'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Switch } from '@/components/ui/switch'
import { useCan } from '@/features/auth/use-auth'
import {
  useDeleteSectionMutation,
  useDuplicateSectionMutation,
  useReorderSectionsMutation,
  useSaveSectionMutation,
  useSectionsQuery,
  useSectionTypesQuery,
  type HomepageSection,
  type SectionPlacement,
  type SectionState,
  type SectionConfigs,
  type SectionTypeInfo,
} from '@/features/storefront/api'
import { PRODUCT_SOURCE_LABELS } from '@/features/storefront/catalog-sections'
import { HotDealsSummary } from '@/features/storefront/components/hot-deals-fields'
import { BlogPostsSummary } from '@/features/storefront/components/blog-posts-fields'
import { SectionEditor } from '@/features/storefront/components/section-editor'
import { StorefrontHeader } from '@/features/storefront/components/storefront-header'
import { useDocumentsQuery } from '@/features/store-builder/api'
import { summaryTemplate } from '@/features/store-builder/store-pages-api'
import { enumLabel } from '@/i18n/labels'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'

/** SGP1: the product groups of the shop page are made of this section type only. */
const GROUP_TYPE = 'product_carousel'

const STATE: Record<SectionState, 'success' | 'soft' | 'info' | 'warning'> = { live: 'success', disabled: 'soft', scheduled: 'info', expired: 'warning' }

function TypePicker({ types, onPick }: { types: SectionTypeInfo[]; onPick: (info: SectionTypeInfo) => void }) {
  const t = useT()
  return (
    <>
      <DialogHeader>
        <DialogTitle>{t('storeAdmin.homepage.addTitle')}</DialogTitle>
        <DialogDescription>{t('storeAdmin.homepage.addDescription')}</DialogDescription>
      </DialogHeader>
      <ul className="grid gap-2 sm:grid-cols-2" aria-label={t('storeAdmin.homepage.types')}>
        {types.map((info) => (
          <li key={info.type}>
            <button type="button" onClick={() => onPick(info)} className="flex h-full w-full flex-col items-start gap-1 rounded-md border p-3 text-left transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none">
              <span className="font-medium">{enumLabel(t, 'storeAdmin.sectionType', info.type, info.label)}</span>
              <span className="text-sm text-muted-foreground">{enumLabel(t, 'storeAdmin.sectionTypeHint', info.type, info.description)}</span>
            </button>
          </li>
        ))}
      </ul>
    </>
  )
}

function SectionRow({ section, placement, index, count, canManage, onMove, onEdit, onDelete }: {
  section: HomepageSection
  placement: SectionPlacement
  index: number
  count: number
  canManage: boolean
  onMove: (direction: -1 | 1) => void
  onEdit: () => void
  onDelete: () => void
}) {
  const t = useT()
  const save = useSaveSectionMutation()
  const duplicate = useDuplicateSectionMutation()
  // A product group says where its products come from; they all are of one type.
  const typeLabel = placement === 'shop' ? PRODUCT_SOURCE_LABELS[(section.config as SectionConfigs['product_carousel']).source] : enumLabel(t, 'storeAdmin.sectionType', section.type, section.type_label)
  const name = section.title ?? typeLabel
  const itemCount = section.item_ids?.length ?? 0

  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
      <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-sm font-medium" aria-hidden>{index + 1}</span>
      <div className="min-w-0 flex-1">
        <p className="font-medium">{name}</p>
        <p className="text-sm text-muted-foreground">
          {typeLabel}
          {section.banner_ids.length > 0 && ` · ${t('storeAdmin.homepage.banners', { count: section.banner_ids.length })}`}
          {itemCount > 0 && ` · ${t('storeAdmin.homepage.handPicked', { count: itemCount })}`}
          {section.type === 'hot_deals' && <HotDealsSummary config={section.config as SectionConfigs['hot_deals']} />}
          {section.type === 'blog_posts' && <BlogPostsSummary config={section.config as SectionConfigs['blog_posts']} />}
        </p>
      </div>
      {/* UX2: on phones the state and the actions take a line of their own, so the name keeps its width. */}
      <div className="flex items-center justify-between gap-3 max-md:w-full max-md:pl-11">
        <PageItem id="state"><Badge variant={STATE[section.state]}>{t(`storeAdmin.sectionState.${section.state}`)}</Badge></PageItem>
        {canManage && (
          <PageItems className="flex items-center gap-1">
            <PageItem id="shown">
              <Switch
                aria-label={t('storeAdmin.action.show', { name })}
                checked={section.is_enabled}
                disabled={save.isPending}
                onCheckedChange={(v) => save.mutate({ id: section.id, input: { is_enabled: v } }, { onError: (e) => toast.error(errorMessage(e)) })}
              />
            </PageItem>
            <PageItem id="move">
              <Button variant="ghost" size="icon-sm" aria-label={t('storeAdmin.action.moveUp', { name })} disabled={index === 0} onClick={() => onMove(-1)}><ArrowUpIcon /></Button>
              <Button variant="ghost" size="icon-sm" aria-label={t('storeAdmin.action.moveDown', { name })} disabled={index === count - 1} onClick={() => onMove(1)}><ArrowDownIcon /></Button>
            </PageItem>
            <PageItem id="edit"><Button variant="ghost" size="icon-sm" aria-label={t('storeAdmin.action.editName', { name })} onClick={onEdit}><PencilIcon /></Button></PageItem>
            <PageItem id="copy">
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t('storeAdmin.action.duplicate', { name })}
                disabled={duplicate.isPending}
                onClick={() => duplicate.mutate(section.id, { onSuccess: () => toast.success(t('storeAdmin.homepage.copied')), onError: (e) => toast.error(errorMessage(e)) })}
              >
                <CopyIcon />
              </Button>
            </PageItem>
            <PageItem id="delete"><Button variant="ghost" size="icon-sm" aria-label={t('storeAdmin.action.delete', { name })} onClick={onDelete}><Trash2Icon /></Button></PageItem>
          </PageItems>
        )}
      </div>
    </li>
  )
}

export function HomepagePage() {
  return <SectionsPage placement="home" />
}

/** SGP1: the product groups above the full list of the shop page ("Popular products", "New arrivals", own ones). */
export function ProductGroupsPage() {
  return <SectionsPage placement="shop" />
}

/** A published page builder design of the shop page takes the place of the standard page, groups included. */
function ShopDesignNotice() {
  const t = useT()
  const documents = useDocumentsQuery()
  if (!documents.data?.some((d) => d.published !== null && summaryTemplate(d) === 'shop')) return null
  return (
    <p role="note" className="mb-4 flex gap-2 rounded-md border border-warning/40 bg-warning/10 p-2 text-sm">
      <InfoIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>{t('storeAdmin.productGroups.designLive')}</span>
    </p>
  )
}

/** The sections of one store page, top to bottom: the homepage's, or the product groups of the shop page. */
function SectionsPage({ placement }: { placement: SectionPlacement }) {
  const t = useT()
  const can = useCan()
  const canManage = can('storefront.manage')
  const shop = placement === 'shop'
  const sections = useSectionsQuery(placement)
  const types = useSectionTypesQuery()
  const reorder = useReorderSectionsMutation(placement)
  const remove = useDeleteSectionMutation()
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState<{ info: SectionTypeInfo; section?: HomepageSection } | null>(null)
  const [deleting, setDeleting] = useState<HomepageSection | null>(null)
  const infoOf = (type: string) => types.data?.find((t) => t.type === type)
  const title = t(shop ? 'storeAdmin.productGroups.title' : 'storeAdmin.homepage.title')
  const add = () => {
    if (!shop) return setAdding(true)
    const info = infoOf(GROUP_TYPE)
    if (info) setEditing({ info })
  }

  const move = (list: HomepageSection[], index: number, direction: -1 | 1) => {
    const ids = list.map((s) => s.id)
    const [moved] = ids.splice(index, 1)
    if (moved) ids.splice(index + direction, 0, moved)
    reorder.mutate(ids, { onError: (e) => toast.error(errorMessage(e)) })
  }

  return (
    <div className="flex flex-col gap-6">
      <StorefrontHeader />
      <PagePart id="sections">
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
          <div>
            <PageItem id="heading">{(words) => <CardTitle>{words(title)}</CardTitle>}</PageItem>
            <PageItem id="intro">{(words) => <CardDescription>{words(t(shop ? 'storeAdmin.productGroups.description' : 'storeAdmin.homepage.description'))}</CardDescription>}</PageItem>
          </div>
          <div className="flex gap-2">
            <PageItem id="preview">
              {(words) => (
                <Button asChild variant="outline">
                  <a href={shop ? '/shop' : '/?preview=1'} target="_blank" rel="noreferrer"><ExternalLinkIcon data-icon="inline-start" /> {words(t(shop ? 'storeAdmin.productGroups.preview' : 'storeAdmin.homepage.preview'))}</a>
                </Button>
              )}
            </PageItem>
            {canManage && <PageItem id="add">{(words) => <Button onClick={add} disabled={!types.data}><PlusIcon data-icon="inline-start" /> {words(t(shop ? 'storeAdmin.productGroups.add' : 'storeAdmin.section.add'))}</Button>}</PageItem>}
          </div>
        </CardHeader>
        <CardContent>
          {shop && <ShopDesignNotice />}
          {sections.isPending ? (
            <LoadingState label={t(shop ? 'storeAdmin.productGroups.loading' : 'storeAdmin.homepage.loading')} />
          ) : sections.error ? (
            <ErrorState error={sections.error} onRetry={() => sections.refetch()} />
          ) : sections.data.length === 0 ? (
            <EmptyState title={t(shop ? 'storeAdmin.productGroups.empty' : 'storeAdmin.homepage.empty')} description={t(shop ? 'storeAdmin.productGroups.emptyHint' : 'storeAdmin.homepage.emptyHint')} />
          ) : (
            <ol className="flex flex-col divide-y" aria-label={title}>
              {sections.data.map((s, i) => (
                <SectionRow
                  key={s.id}
                  section={s}
                  placement={placement}
                  index={i}
                  count={sections.data.length}
                  canManage={canManage && !reorder.isPending}
                  onMove={(direction) => move(sections.data, i, direction)}
                  onEdit={() => {
                    const info = infoOf(s.type)
                    if (info) setEditing({ info, section: s })
                  }}
                  onDelete={() => setDeleting(s)}
                />
              ))}
            </ol>
          )}
        </CardContent>
      </Card>
      </PagePart>

      <Dialog open={adding} onOpenChange={setAdding}>
        <DialogContent className="sm:max-w-2xl">
          {types.data && (
            <TypePicker
              types={types.data}
              onPick={(info) => {
                setAdding(false)
                setEditing({ info })
              }}
            />
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        {/* UX-OS-02: a stray click outside keeps what was typed; Cancel, × and Esc still close. */}
        <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-3xl" onInteractOutside={(e) => e.preventDefault()}>
          {editing && <SectionEditor info={editing.info} section={editing.section} placement={placement} onDone={() => setEditing(null)} />}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={t(shop ? 'storeAdmin.productGroups.deleteTitle' : 'storeAdmin.homepage.deleteTitle')}
        description={t(shop ? 'storeAdmin.productGroups.deleteDescription' : 'storeAdmin.homepage.deleteDescription')}
        confirmLabel={t(shop ? 'storeAdmin.productGroups.delete' : 'storeAdmin.homepage.delete')}
        pending={remove.isPending}
        onConfirm={() =>
          deleting &&
          remove.mutate(deleting.id, {
            onSuccess: () => {
              toast.success(t(shop ? 'storeAdmin.productGroups.deleted' : 'storeAdmin.homepage.deleted'))
              setDeleting(null)
            },
            onError: (e) => toast.error(errorMessage(e)),
          })
        }
      />
    </div>
  )
}
