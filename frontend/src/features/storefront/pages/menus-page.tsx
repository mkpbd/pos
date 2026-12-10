import { useEffect, useEffectEvent, useState } from 'react'
import { useSearchParams } from 'react-router'
import { Loader2Icon, PlusIcon, Trash2Icon, Undo2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { FormField } from '@/components/common/form-field'
import { ErrorState, LoadingState } from '@/components/common/state-views'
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
  useLinkTargetsQuery,
  useMenuQuery,
  useMenusQuery,
  useReplaceMenuItemsMutation,
  useSaveMenuMutation,
  type MenuDetail,
  type MenuLocation,
  type MenuSummary,
} from '@/features/storefront/api'
import { MenuTreeEditor } from '@/features/storefront/components/menu-tree-editor'
import { StorefrontHeader } from '@/features/storefront/components/storefront-header'
import { countNodes, fromApi, MAX_MENU_ITEMS, toApi, validateTree, type EditorNode } from '@/features/storefront/menu-tree'
import { fieldErrorMap } from '@/lib/forms'
import { cn } from '@/lib/utils'
import { en } from '@/i18n/en'
import { enumLabel } from '@/i18n/labels'
import { errorMessage } from '@/i18n/api-errors'
import { useT } from '@/i18n/use-i18n'

function CreateMenuDialog({ location, onClose, onCreated }: { location: MenuLocation | null; onClose: () => void; onCreated: (menu: MenuDetail) => void }) {
  const t = useT()
  const save = useSaveMenuMutation()
  const [name, setName] = useState('')
  const [error, setError] = useState<string | undefined>()
  const [seededFor, setSeededFor] = useState<MenuLocation | null>(null)
  if (location && seededFor !== location) {
    setSeededFor(location)
    // The suggested name is store data (footer menus may show it), so it starts in English.
    setName(en[`storeAdmin.menuLocation.${location}`])
    setError(undefined)
  }

  return (
    <Dialog open={location !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('storeAdmin.menus.new')}</DialogTitle>
          <DialogDescription>{location && t('storeAdmin.menus.shownIn', { location: MENU_LOCATION_LABELS[location] })}</DialogDescription>
        </DialogHeader>
        <form
          id="create-menu-form"
          noValidate
          onSubmit={(e) => {
            e.preventDefault()
            if (!location) return
            if (!name.trim()) return setError(t('storeAdmin.settings.required'))
            save.mutate(
              { input: { name: name.trim(), location } },
              {
                onSuccess: (menu) => {
                  toast.success(t('storeAdmin.menus.created', { name: menu.name }))
                  onCreated(menu)
                },
                onError: (err) => {
                  const map = fieldErrorMap(err)
                  setError(map.name ?? map.location ?? map.form)
                },
              },
            )
          }}
        >
          <FormField label={t('storeAdmin.form.name')} error={error}><Input autoFocus maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></FormField>
        </form>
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

/** M1: how many structural changes Undo can step back through. */
const UNDO_STEPS = 50

function MenuEditor({ menu, canManage, onDeleted }: { menu: MenuDetail; canManage: boolean; onDeleted: () => void }) {
  const t = useT()
  const saveMenu = useSaveMenuMutation()
  const linkTargets = useLinkTargetsQuery()
  const replaceItems = useReplaceMenuItemsMutation(menu.id)
  const remove = useDeleteMenuMutation()
  const [nodes, setNodes] = useState<EditorNode[]>(() => fromApi(menu.items))
  const [name, setName] = useState(menu.name)
  const [dirty, setDirty] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [deleting, setDeleting] = useState(false)
  // M1: the trees before each structural change since the last load or save (newest last).
  const [history, setHistory] = useState<EditorNode[][]>([])
  const allowsMega = menu.location === 'main'
  const total = countNodes(nodes)

  const change = (next: EditorNode[], structural = false) => {
    if (structural) setHistory((h) => [...h.slice(1 - UNDO_STEPS), nodes])
    setNodes(next)
    setDirty(true)
  }
  const undo = () => {
    const previous = history.at(-1)
    if (!previous) return
    setHistory(history.slice(0, -1))
    setNodes(previous)
    setDirty(true)
  }
  // Ctrl/⌘+Z undoes a structural change unless the focus is in a text field (which undoes its own typing).
  const onUndoKey = useEffectEvent((event: KeyboardEvent) => {
    if (!(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey || event.key.toLowerCase() !== 'z') return
    const target = event.target as HTMLElement | null
    if (target && (target.isContentEditable || target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement)) return
    if (history.length === 0 || replaceItems.isPending) return
    event.preventDefault()
    undo()
  })
  useEffect(() => {
    if (!canManage) return
    const listener = (event: KeyboardEvent) => onUndoKey(event)
    document.addEventListener('keydown', listener)
    return () => document.removeEventListener('keydown', listener)
  }, [canManage])

  const saveItems = () => {
    const local = validateTree(nodes, allowsMega)
    setErrors(local)
    if (Object.keys(local).length > 0) return toast.error(t('storeAdmin.menus.fixItems'))
    if (total > MAX_MENU_ITEMS) return toast.error(t('storeAdmin.menus.tooMany', { max: MAX_MENU_ITEMS }))

    replaceItems.mutate(toApi(nodes), {
      onSuccess: (saved) => {
        setNodes(fromApi(saved.items))
        setHistory([])
        setDirty(false)
        toast.success(t('storeAdmin.menus.itemsSaved'))
      },
      onError: (e) => {
        const map = fieldErrorMap(e)
        setErrors(map)
        toast.error(map.form ?? t('storeAdmin.menus.fixItems'))
      },
    })
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          {menu.name} <Badge variant="outline">{enumLabel(t, 'storeAdmin.menuLocation', menu.location, menu.location_label)}</Badge>
          {!menu.is_active && <Badge variant="warning">{t('storeAdmin.menus.hidden')}</Badge>}
        </CardTitle>
        <CardDescription>{t('storeAdmin.menus.description', { max: MAX_MENU_ITEMS })}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {canManage && (
          <div className="flex flex-wrap items-end gap-3">
            <FormField label={t('storeAdmin.menus.name')} className="min-w-56 flex-1">
              <Input maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
            </FormField>
            <Button
              type="button"
              variant="outline"
              disabled={saveMenu.isPending || !name.trim() || name.trim() === menu.name}
              onClick={() => saveMenu.mutate({ id: menu.id, input: { name: name.trim() } }, { onSuccess: () => toast.success(t('storeAdmin.menus.renamed')), onError: (e) => toast.error(errorMessage(e)) })}
            >
              {t('storeAdmin.menus.rename')}
            </Button>
            <div className="flex items-center gap-2 pb-2">
              <Switch
                id="menu-active"
                checked={menu.is_active}
                disabled={saveMenu.isPending}
                onCheckedChange={(v) => saveMenu.mutate({ id: menu.id, input: { is_active: v } }, { onSuccess: () => toast.success(v ? t('storeAdmin.menus.shownToast') : t('storeAdmin.menus.hiddenToast')), onError: (e) => toast.error(errorMessage(e)) })}
              />
              <Label htmlFor="menu-active">{t('storeAdmin.menus.shown')}</Label>
            </div>
            <Button type="button" variant="ghost" className="text-destructive" onClick={() => setDeleting(true)}>
              <Trash2Icon data-icon="inline-start" /> {t('storeAdmin.menus.delete')}
            </Button>
          </div>
        )}

        <MenuTreeEditor nodes={nodes} onChange={change} allowsMega={allowsMega} errors={errors} readOnly={!canManage} pages={linkTargets.data?.pages ?? []} categories={linkTargets.data?.categories} brands={linkTargets.data?.brands} blogCategories={linkTargets.data?.blog_categories} blogPosts={linkTargets.data?.blog_posts} />

        {canManage && (
          <div className="flex items-center justify-end gap-3 border-t pt-4">
            <span className="text-sm text-muted-foreground">{t('storeAdmin.menus.count', { count: total })}{dirty ? t('storeAdmin.menus.unsaved') : ''}</span>
            <Button type="button" variant="ghost" aria-keyshortcuts="Control+Z Meta+Z" disabled={history.length === 0 || replaceItems.isPending} onClick={undo}>
              <Undo2Icon data-icon="inline-start" /> {t('storeAdmin.menus.undo')}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={!dirty || replaceItems.isPending}
              onClick={() => {
                setNodes(fromApi(menu.items))
                setHistory([])
                setErrors({})
                setDirty(false)
              }}
            >
              {t('storeAdmin.menus.discard')}
            </Button>
            <Button type="button" disabled={!dirty || replaceItems.isPending} onClick={saveItems}>
              {replaceItems.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
              {t('storeAdmin.menus.saveItems')}
            </Button>
          </div>
        )}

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

  return (
    <div className="flex flex-col gap-6">
      <StorefrontHeader />
      {menus.isPending ? (
        <LoadingState rows={4} label={t('storeAdmin.menus.loadingAll')} />
      ) : menus.error ? (
        <ErrorState error={menus.error} onRetry={() => menus.refetch()} />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[18rem_1fr]">
          <nav aria-label={t('storeAdmin.menus.locations')}>
            <ul className="flex flex-col gap-1">
              {MENU_LOCATIONS.map((location) => {
                const m = byLocation.get(location)
                return (
                  <li key={location} className="flex items-center justify-between gap-2 rounded-md">
                    {m ? (
                      <button
                        type="button"
                        onClick={() => select(m.id)}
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
                          <Button type="button" variant="ghost" size="sm" aria-label={t('storeAdmin.menus.createFor', { location: MENU_LOCATION_LABELS[location] })} onClick={() => setCreating(location)}>
                            <PlusIcon data-icon="inline-start" /> {t('storeAdmin.menus.createShort')}
                          </Button>
                        )}
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          </nav>

          {selectedId === null ? (
            <p className="text-sm text-muted-foreground">{t('storeAdmin.menus.none')}{canManage ? t('storeAdmin.menus.noneHint') : ''}</p>
          ) : menu.isPending ? (
            <LoadingState rows={4} label={t('storeAdmin.menus.loading')} />
          ) : menu.error ? (
            <ErrorState error={menu.error} onRetry={() => menu.refetch()} />
          ) : (
            // Keyed by menu so switching menus reseeds the editor (renaming keeps unsaved item edits).
            <MenuEditor key={menu.data.id} menu={menu.data} canManage={canManage} onDeleted={() => select(null)} />
          )}
        </div>
      )}

      <CreateMenuDialog
        location={creating}
        onClose={() => setCreating(null)}
        onCreated={(m) => {
          setCreating(null)
          select(m.id)
        }}
      />
    </div>
  )
}
