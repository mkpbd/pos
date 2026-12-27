import { useEffect, useEffectEvent, useState } from 'react'
import { Loader2Icon, Undo2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { FormField } from '@/components/common/form-field'
import { PageItem } from '@/components/common/page-part'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  MENU_LOCATION_LABELS,
  useLinkTargetsQuery,
  useReplaceMenuItemsMutation,
  type useSaveMenuMutation,
  type MenuDetail,
  type MenuLocation,
} from '@/features/storefront/api'
import { MenuTreeEditor, type LandingTarget } from '@/features/storefront/components/menu-tree-editor'
import { countNodes, fromApi, MAX_MENU_ITEMS, toApi, validateTree, type EditorNode } from '@/features/storefront/menu-tree'
import { documentPath, useDocumentsQuery } from '@/features/store-builder/api'
import { fieldErrorMap } from '@/lib/forms'
import { en } from '@/i18n/en'
import { useT } from '@/i18n/use-i18n'

/*
 * MB: a menu's items editor (tree, "Add to menu" palette, undo, save), shared by Online store →
 * Menus and the page builder's Menu element ("Edit menu items"), and the new-menu form both use.
 */

/** M1: how many structural changes Undo can step back through. */
const UNDO_STEPS = 50

/** Builder landing pages (`landing:<slug>` documents) as menu link targets: their store address and title. */
function useLandingTargets(): LandingTarget[] {
  const documents = useDocumentsQuery()
  return (documents.data ?? []).flatMap((d) => {
    const path = d.kind === 'page' && d.key.startsWith('landing:') ? documentPath(d) : null
    return path ? [{ id: d.id, title: d.title, path, published: d.published !== null }] : []
  })
}

export function MenuItemsEditor({ menu, canManage, onSaved, onDirtyChange }: {
  menu: MenuDetail
  canManage: boolean
  /** After the items are saved (the builder re-draws the elements showing this menu). */
  onSaved?: (menu: MenuDetail) => void
  onDirtyChange?: (dirty: boolean) => void
}) {
  const t = useT()
  const linkTargets = useLinkTargetsQuery()
  const landingPages = useLandingTargets()
  const replaceItems = useReplaceMenuItemsMutation(menu.id)
  const [nodes, setNodes] = useState<EditorNode[]>(() => fromApi(menu.items))
  const [dirty, setDirty] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  // M1: the trees before each structural change since the last load or save (newest last).
  const [history, setHistory] = useState<EditorNode[][]>([])
  const allowsMega = menu.location === 'main'
  const total = countNodes(nodes)

  useEffect(() => onDirtyChange?.(dirty), [dirty, onDirtyChange])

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
        onSaved?.(saved)
      },
      onError: (e) => {
        const map = fieldErrorMap(e)
        setErrors(map)
        toast.error(map.form ?? t('storeAdmin.menus.fixItems'))
      },
    })
  }

  return (
    <div className="flex flex-col gap-6">
      <MenuTreeEditor
        nodes={nodes}
        onChange={change}
        allowsMega={allowsMega}
        errors={errors}
        readOnly={!canManage}
        pages={linkTargets.data?.pages ?? []}
        categories={linkTargets.data?.categories}
        brands={linkTargets.data?.brands}
        blogCategories={linkTargets.data?.blog_categories}
        blogPosts={linkTargets.data?.blog_posts}
        landingPages={landingPages}
      />

      {/* UX2: stays at the bottom of the screen, so a long menu can be saved from anywhere in it. */}
      {canManage && (
        <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-end gap-x-3 gap-y-2 border-t bg-card py-3">
          <span className="text-sm text-muted-foreground">{t('storeAdmin.menus.count', { count: total })}{dirty ? t('storeAdmin.menus.unsaved') : ''}</span>
          <PageItem id="undo">
            {(words) => (
              <Button type="button" variant="ghost" aria-keyshortcuts="Control+Z Meta+Z" disabled={history.length === 0 || replaceItems.isPending} onClick={undo}>
                <Undo2Icon data-icon="inline-start" /> {words(t('storeAdmin.menus.undo'))}
              </Button>
            )}
          </PageItem>
          <PageItem id="discard">
            {(words) => (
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
                {words(t('storeAdmin.menus.discard'))}
              </Button>
            )}
          </PageItem>
          <PageItem id="save">
            {(words) => (
              <Button type="button" disabled={!dirty || replaceItems.isPending} onClick={saveItems}>
                {replaceItems.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
                {words(t('storeAdmin.menus.saveItems'))}
              </Button>
            )}
          </PageItem>
        </div>
      )}
    </div>
  )
}

/** The suggested name of a new menu: its place's name, in English (footer menus may show it). */
const suggestedName = (location: MenuLocation) => en[`storeAdmin.menuLocation.${location}`]

/**
 * A new menu's name (and, when more than one place is free, where it shows). Submitted by a
 * button outside it (`form={formId}`), which shows `save.isPending`.
 */
export function CreateMenuForm({ formId, locations, save, onCreated }: {
  formId: string
  /** The free places; the first is chosen to start with. */
  locations: MenuLocation[]
  save: ReturnType<typeof useSaveMenuMutation>
  onCreated: (menu: MenuDetail) => void
}) {
  const t = useT()
  const first = locations[0] ?? null
  const [location, setLocation] = useState<MenuLocation | null>(first)
  const [name, setName] = useState(first ? suggestedName(first) : '')
  const [error, setError] = useState<string | undefined>()
  const [seededFor, setSeededFor] = useState<MenuLocation | null>(first)
  // A new set of places (another menu chosen in the page): start again from the first.
  if (first !== seededFor) {
    setSeededFor(first)
    setLocation(first)
    setName(first ? suggestedName(first) : '')
    setError(undefined)
  }

  return (
    <form
      id={formId}
      noValidate
      className="flex flex-col gap-4"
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
      {locations.length > 1 && location && (
        <FormField label={t('storeAdmin.menus.place')}>
          <Select
            value={location}
            onValueChange={(v) => {
              const next = v as MenuLocation
              // The name follows the place until it is typed over.
              if (name === suggestedName(location)) setName(suggestedName(next))
              setLocation(next)
            }}
          >
            <SelectTrigger className="w-full" aria-label={t('storeAdmin.menus.place')}><SelectValue /></SelectTrigger>
            <SelectContent>
              {locations.map((l) => <SelectItem key={l} value={l}>{MENU_LOCATION_LABELS[l]}</SelectItem>)}
            </SelectContent>
          </Select>
        </FormField>
      )}
      <FormField label={t('storeAdmin.form.name')} error={error}><Input autoFocus maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></FormField>
    </form>
  )
}
