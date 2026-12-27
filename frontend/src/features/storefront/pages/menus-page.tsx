import { useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { Loader2Icon, PlusIcon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { FormField } from '@/components/common/form-field'
import { PageItem, PageItems, PageLayout, PagePart } from '@/components/common/page-part'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { UnsavedGuard } from '@/components/common/unsaved-guard'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { useCan } from '@/features/auth/use-auth'
import {
  MENU_LOCATION_LABELS,
  MENU_LOCATIONS,
  useDeleteMenuMutation,
  useMenuQuery,
  useMenusQuery,
  useSaveMenuMutation,
  type MenuDetail,
  type MenuLocation,
  type MenuSummary,
} from '@/features/storefront/api'
import { CreateMenuForm, MenuItemsEditor } from '@/features/storefront/components/menu-items-editor'
import { StorefrontHeader } from '@/features/storefront/components/storefront-header'
import { MAX_MENU_ITEMS } from '@/features/storefront/menu-tree'
import { cn } from '@/lib/utils'
import { enumLabel } from '@/i18n/labels'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'

function CreateMenuDialog({ location, onClose, onCreated }: { location: MenuLocation | null; onClose: () => void; onCreated: (menu: MenuDetail) => void }) {
  const t = useT()
  const save = useSaveMenuMutation()

  return (
    <Dialog open={location !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('storeAdmin.menus.new')}</DialogTitle>
          <DialogDescription>{location && t('storeAdmin.menus.shownIn', { location: MENU_LOCATION_LABELS[location] })}</DialogDescription>
        </DialogHeader>
        {location && <CreateMenuForm key={location} formId="create-menu-form" locations={[location]} save={save} onCreated={onCreated} />}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" form="create-menu-form" disabled={save.isPending}>
            {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            {t('storeAdmin.menus.create')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function MenuEditor({ menu, canManage, onDeleted, onDirtyChange }: { menu: MenuDetail; canManage: boolean; onDeleted: () => void; onDirtyChange: (dirty: boolean) => void }) {
  const t = useT()
  const saveMenu = useSaveMenuMutation()
  const remove = useDeleteMenuMutation()
  const [name, setName] = useState(menu.name)
  const [deleting, setDeleting] = useState(false)

  return (
    // overflow-visible: the card would otherwise hold its sticky parts ("Add to menu", the save bar).
    <Card className="overflow-visible">
      <CardHeader>
        <PageItem id="heading">
          <CardTitle className="flex flex-wrap items-center gap-2">
            {menu.name} <Badge variant="outline">{enumLabel(t, 'storeAdmin.menuLocation', menu.location, menu.location_label)}</Badge>
            {!menu.is_active && <Badge variant="warning">{t('storeAdmin.menus.hidden')}</Badge>}
          </CardTitle>
        </PageItem>
        <PageItem id="intro">{(words) => <CardDescription>{words(t('storeAdmin.menus.description', { max: MAX_MENU_ITEMS }))}</CardDescription>}</PageItem>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {canManage && (
          <PageItems className="flex flex-wrap items-end gap-3">
            <FormField name="name" label={t('storeAdmin.menus.name')} className="min-w-56 flex-1">
              <Input maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
            </FormField>
            <PageItem id="rename">
            {(words) => (
            <Button
              type="button"
              variant="outline"
              disabled={saveMenu.isPending || !name.trim() || name.trim() === menu.name}
              onClick={() => saveMenu.mutate({ id: menu.id, input: { name: name.trim() } }, { onSuccess: () => toast.success(t('storeAdmin.menus.renamed')), onError: (e) => toast.error(errorMessage(e)) })}
            >
              {words(t('storeAdmin.menus.rename'))}
            </Button>
            )}
            </PageItem>
            <PageItem id="is_active">
            {(words) => (
            <div className="flex items-center gap-2 pb-2">
              <Switch
                id="menu-active"
                checked={menu.is_active}
                disabled={saveMenu.isPending}
                onCheckedChange={(v) => saveMenu.mutate({ id: menu.id, input: { is_active: v } }, { onSuccess: () => toast.success(v ? t('storeAdmin.menus.shownToast') : t('storeAdmin.menus.hiddenToast')), onError: (e) => toast.error(errorMessage(e)) })}
              />
              <Label htmlFor="menu-active">{words(t('storeAdmin.menus.shown'))}</Label>
            </div>
            )}
            </PageItem>
            <PageItem id="delete">
              {(words) => (
                <Button type="button" variant="ghost" className="text-destructive" onClick={() => setDeleting(true)}>
                  <Trash2Icon data-icon="inline-start" /> {words(t('storeAdmin.menus.delete'))}
                </Button>
              )}
            </PageItem>
          </PageItems>
        )}

        <div className="[--menu-palette-top:calc(var(--topbar-height)+0.5rem)]"><MenuItemsEditor menu={menu} canManage={canManage} onDirtyChange={onDirtyChange} /></div>

        <ConfirmDialog
          open={deleting}
          onOpenChange={setDeleting}
          title={t('storeAdmin.menus.deleteTitle', { name: menu.name })}
          description={t('storeAdmin.menus.deleteDescription')}
          confirmLabel={t('storeAdmin.action.deleteShort')}
          pending={remove.isPending}
          onConfirm={() =>
            remove.mutate(menu.id, {
              onSuccess: () => {
                toast.success(t('storeAdmin.menus.deleted', { name: menu.name }))
                onDeleted()
              },
              onError: (e) => toast.error(errorMessage(e)),
              onSettled: () => setDeleting(false),
            })
          }
        />
      </CardContent>
    </Card>
  )
}

export function MenusPage() {
  const t = useT()
  const can = useCan()
  const canManage = can('storefront.manage')
  const menus = useMenusQuery()
  const [params, setParams] = useSearchParams()
  const [creating, setCreating] = useState<MenuLocation | null>(null)

  const byLocation = new Map<MenuLocation, MenuSummary>((menus.data ?? []).map((m) => [m.location, m]))
  const selectedId = params.get('menu') ?? menus.data?.[0]?.id ?? null
  const menu = useMenuQuery(selectedId)
  const select = (id: string | null) => setParams(id ? { menu: id } : {}, { replace: true })
  // UX-OS-01: unsaved menu items are not dropped by picking another menu or leaving without a question.
  const [unsaved, setUnsaved] = useState(false)
  const [switchTo, setSwitchTo] = useState<string | null>(null)
  const leavingRef = useRef(false)
  const go = (id: string | null) => {
    setUnsaved(false)
    select(id)
  }
  const ask = (id: string) => {
    if (id === selectedId) return
    if (unsaved) setSwitchTo(id)
    else go(id)
  }

  return (
    <div className="flex flex-col gap-6">
      <StorefrontHeader />
      {menus.isPending ? (
        <PagePart id="menu"><LoadingState rows={4} label={t('storeAdmin.menus.loadingAll')} /></PagePart>
      ) : menus.error ? (
        <PagePart id="menu"><ErrorState error={menus.error} onRetry={() => menus.refetch()} /></PagePart>
      ) : (
        <PageLayout className="grid gap-6 lg:grid-cols-[18rem_minmax(0,1fr)]">
          <PagePart id="locations">
          <nav aria-label={t('storeAdmin.menus.locations')}>
            <ul className="flex flex-col gap-1">
              {MENU_LOCATIONS.map((location) => {
                const m = byLocation.get(location)
                return (
                  <li key={location} className="flex items-center justify-between gap-2 rounded-md">
                    {m ? (
                      <button
                        type="button"
                        onClick={() => ask(m.id)}
                        aria-current={m.id === selectedId ? 'page' : undefined}
                        className={cn('flex w-full flex-col rounded-md px-3 py-2 text-left text-sm hover:bg-muted', m.id === selectedId && 'bg-muted font-medium')}
                      >
                        <span>{m.name}</span>
                        <span className="text-xs text-muted-foreground">{MENU_LOCATION_LABELS[location]}{m.is_active ? '' : t('storeAdmin.menus.hiddenSuffix')}</span>
                      </button>
                    ) : (
                      <div className="flex w-full items-center justify-between px-3 py-2 text-sm text-muted-foreground">
                        <span>{MENU_LOCATION_LABELS[location]}</span>
                        {canManage && (
                          <PageItem id="create">
                            <Button type="button" variant="ghost" size="sm" aria-label={t('storeAdmin.menus.createFor', { location: MENU_LOCATION_LABELS[location] })} onClick={() => setCreating(location)}>
                              <PlusIcon data-icon="inline-start" /> {t('storeAdmin.menus.createShort')}
                            </Button>
                          </PageItem>
                        )}
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          </nav>
          </PagePart>

          <PagePart id="menu">
          {selectedId === null ? (
            <p className="text-sm text-muted-foreground">{t('storeAdmin.menus.none')}{canManage ? t('storeAdmin.menus.noneHint') : ''}</p>
          ) : menu.isPending ? (
            <LoadingState rows={4} label={t('storeAdmin.menus.loading')} />
          ) : menu.error ? (
            <ErrorState error={menu.error} onRetry={() => menu.refetch()} />
          ) : (
            // Keyed by menu so switching menus reseeds the editor (renaming keeps unsaved item edits).
            <MenuEditor key={menu.data.id} menu={menu.data} canManage={canManage} onDeleted={() => go(null)} onDirtyChange={setUnsaved} />
          )}
          </PagePart>
        </PageLayout>
      )}

      <CreateMenuDialog
        location={creating}
        onClose={() => setCreating(null)}
        onCreated={(m) => {
          setCreating(null)
          ask(m.id)
        }}
      />
      <UnsavedGuard when={unsaved} leavingRef={leavingRef} />
      <ConfirmDialog
        open={switchTo !== null}
        onOpenChange={(open) => { if (!open) setSwitchTo(null) }}
        title={t('storeAdmin.menus.discardTitle', { name: menu.data?.name ?? '' })}
        description={t('storeAdmin.menus.discardText')}
        confirmLabel={t('storeAdmin.menus.discardConfirm')}
        onConfirm={() => { const id = switchTo; setSwitchTo(null); if (id) go(id) }}
      />
    </div>
  )
}
