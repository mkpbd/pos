import { useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { DndContext, DragOverlay, MeasuringStrategy, PointerSensor, pointerWithin, useDraggable, useDroppable, useSensor, useSensors, type Active, type DragEndEvent, type DragMoveEvent, type DragStartEvent } from '@dnd-kit/core'
import { ArrowDownIcon, ArrowUpIcon, BanIcon, CornerDownRightIcon, GripVerticalIcon, IndentDecreaseIcon, IndentIncreaseIcon, PlusIcon, SearchIcon, Trash2Icon } from 'lucide-react'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { PageItem } from '@/components/common/page-part'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { MediaField } from '@/features/media/components/media-picker'
import type { LinkTargetBlogCategory, LinkTargetBlogPost, LinkTargetPage, LinkTargetTerm } from '@/features/storefront/api'
import {
  addNode,
  BLOG_INDEX,
  chooseTarget,
  countNodes,
  decodeTarget,
  encodeTarget,
  errorKey,
  hasTarget,
  indentNode,
  insertNode,
  MAX_MENU_DEPTH,
  MENU_LABEL_MAX,
  moveNode,
  moveNodeTo,
  nodeAt,
  nodeFromEntry,
  outdentNode,
  pathOf,
  projectDrop,
  projectInsert,
  removeNode,
  updateNode,
  type EditorNode,
  type MenuEntry,
  type MoveResult,
  type NodePath,
} from '@/features/storefront/menu-tree'
import { BanglaInput } from '@/features/translations/components/bangla-translations'
import { en } from '@/i18n/en'
import { translate, useT } from '@/i18n/use-i18n'
import { cn } from '@/lib/utils'

type Props = {
  nodes: EditorNode[]
  /** `structural` marks moves, adds and removals (one undo step each); field edits leave it out. */
  onChange: (nodes: EditorNode[], structural?: boolean) => void
  /** Main navigation only: top-level items may open a mega menu. */
  allowsMega: boolean
  /** Keyed like the API ("items.0.children.1.url"). */
  errors: Record<string, string>
  readOnly: boolean
  /** Content pages an item can link to. */
  pages: LinkTargetPage[]
  /** Categories and brands an item can link to. */
  categories?: LinkTargetTerm[]
  brands?: LinkTargetTerm[]
  /** Blog categories and posts an item can link to (E11); the blog index needs no target. */
  blogCategories?: LinkTargetBlogCategory[]
  blogPosts?: LinkTargetBlogPost[]
  /** MB: pages designed in the store builder (landing pages) an item can link to by their address. */
  landingPages?: LandingTarget[]
}

/** MB: a builder landing page for the "Add to menu" palette (`path` like `/p/summer`). */
export type LandingTarget = { id: string; title: string; path: string; published: boolean }

const CUSTOM = 'custom'
const offStore = (term: LinkTargetTerm) => (term.url ? '' : translate('storeAdmin.menuTree.notOnStore'))
const flag = (state: 'draft' | 'scheduled') => translate('storeAdmin.menuTree.flag', { state: translate(`storeAdmin.menuTree.state.${state}`) })
const postFlag = (p: LinkTargetBlogPost) => {
  const state = p.state ?? p.status
  return state === 'published' ? '' : flag(state)
}

function selectValue(node: EditorNode): string {
  if (node.type === 'custom') return CUSTOM
  if (node.type === 'blog') return BLOG_INDEX
  return hasTarget(node.type) && node.target_id ? encodeTarget(node.type, node.target_id) : ''
}

const itemName = (path: NodePath) => translate('storeAdmin.menuTree.item', { n: path.map((i) => i + 1).join('.') })
/** What moves announce: the item's label, or its number when it has none yet. */
const spokenName = (node: EditorNode, path: NodePath) => node.label.trim() || itemName(path)

/** The indent of one menu level (the nested list's `pl-4`); the horizontal drag step. */
const INDENT = 16
/** A small move starts a drag, so a tap or click on the handle does nothing. */
const DRAG_POINTER = { activationConstraint: { distance: 5 } }

type DragData = { path: NodePath; name: string }
/** Where a drag would drop: the line on the item under the pointer, and the move it makes. */
type Spot = { overKey: string; after: boolean; depth: number; result: MoveResult }
type Ctl = {
  /** Commits a move (asking first when it turns a mega menu off) and announces it. */
  move: (result: MoveResult, key: string) => void
  draggingKey: string | null
  spot: Spot | null
}

/** A menu item being dragged (its card's handle). */
const dragData = (active: Active) => {
  const data = active.data.current as Partial<DragData> | undefined
  return data?.path ? (data as DragData) : undefined
}
/** MB: an "Add to menu" palette entry being dragged in (a new item: `node`). */
type PaletteDrag = { entry: MenuEntry; name: string }
const paletteData = (active: Active) => {
  const data = active.data.current as Partial<PaletteDrag> | undefined
  return data?.entry ? (data as PaletteDrag) : undefined
}
/** What a drop target says: the item card's path, or null for the empty menu's drop area. */
type DropData = { path: NodePath | null }
/** The empty menu's drop area (`spot.overKey`). */
const ROOT = 'root'

function NodeEditor({ node, path, siblings, ...props }: Props & { ctl: Ctl; node: EditorNode; path: NodePath; siblings: number }) {
  const { nodes, onChange, allowsMega, errors, readOnly, pages, categories = [], brands = [], blogCategories = [], blogPosts = [], ctl } = props
  const t = useT()
  const linkError = errors[`${errorKey(path)}.url`] ?? errors[`${errorKey(path)}.target_id`]
  const name = itemName(path)
  const key = errorKey(path)
  const index = path[path.length - 1]
  const patch = (p: Parameters<typeof updateNode>[2]) => onChange(updateNode(nodes, path, p))
  const megaAllowedHere = allowsMega && path.length === 1
  const data: DragData = { path, name: spokenName(node, path) }
  const { attributes, listeners, setNodeRef: setDragRef } = useDraggable({ id: node.key, data, disabled: readOnly })
  const { setNodeRef: setDropRef } = useDroppable({ id: `drop:${node.key}`, data, disabled: readOnly })
  const dragging = ctl.draggingKey === node.key
  const line = ctl.spot?.overKey === node.key ? ctl.spot : null
  const indent = indentNode(nodes, path)
  const outdent = outdentNode(nodes, path)
  const refusal = (result: MoveResult) => (result.ok ? undefined : t(`storeAdmin.menuTree.refuse.${result.reason}`))

  return (
    <li className={cn('flex flex-col gap-2', path.length > 1 && 'border-l pl-4')}>
      <div ref={setDropRef} data-menu-card="" className={cn('relative flex flex-col gap-3 rounded-md border bg-card p-3', !readOnly && 'pl-7', dragging && 'opacity-50')}>
        {line && (
          <div
            data-testid="menu-drop-line"
            data-invalid={line.result.ok ? undefined : ''}
            aria-hidden
            className={cn('pointer-events-none absolute right-0 h-0.5 rounded-full', line.after ? '-bottom-[5px]' : '-top-[5px]', line.result.ok ? 'bg-primary' : 'bg-destructive')}
            style={{ left: (line.depth - (path.length - 1)) * INDENT }}
          >
            {!line.result.ok && <BanIcon className="absolute -top-2 -left-5 size-4 text-destructive" />}
          </div>
        )}
        {!readOnly && (
          <button
            type="button"
            ref={setDragRef}
            {...attributes}
            {...listeners}
            // Pointer only: keyboard and screen reader users have the move buttons below.
            tabIndex={-1}
            aria-label={t('storeAdmin.menuTree.drag', { name })}
            className="absolute top-3 left-1 flex h-9 w-5 cursor-grab touch-none items-center justify-center rounded text-muted-foreground hover:text-foreground active:cursor-grabbing"
          >
            <GripVerticalIcon className="size-4" />
          </button>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <Input aria-label={t('storeAdmin.menuTree.label', { name })} placeholder={t('storeAdmin.menuTree.labelPlaceholder')} value={node.label} maxLength={MENU_LABEL_MAX} disabled={readOnly} aria-invalid={errors[`${key}.label`] ? true : undefined} onChange={(e) => patch({ label: e.target.value })} />
            {errors[`${key}.label`] && <p className="text-sm text-destructive">{errors[`${key}.label`]}</p>}
            <BanglaInput
              label={t('storeAdmin.menuTree.banglaLabel', { name })}
              base={node.label}
              value={node.bn_label}
              max={MENU_LABEL_MAX}
              disabled={readOnly}
              error={errors[`${key}.translations.bn.label`]}
              onChange={(bn_label) => patch({ bn_label })}
            />
          </div>
          <div className="flex flex-col gap-1">
            <div className="flex gap-2">
              <Select
                value={selectValue(node)}
                onValueChange={(v) => {
                  if (v === BLOG_INDEX) return patch({ type: 'blog', target_id: null })
                  const target = decodeTarget(v)
                  patch(target ? { type: target.type, target_id: target.id } : { type: 'custom' })
                }}
                disabled={readOnly}
              >
                <SelectTrigger aria-label={t('storeAdmin.menuTree.linkType', { name })} className={cn(node.type !== 'custom' ? 'w-full' : 'w-36 shrink-0')}>
                  <SelectValue placeholder={hasTarget(node.type) ? chooseTarget(node.type) : t('storeAdmin.menuTree.chooseLink')} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={CUSTOM}>{t('storeAdmin.menuTree.custom')}</SelectItem>
                  {pages.length > 0 && (
                    <SelectGroup>
                      <SelectLabel>{t('storeAdmin.menuTree.pages')}</SelectLabel>
                      {pages.map((p) => (
                        <SelectItem key={p.id} value={encodeTarget('page', p.id)}>
                          {t('storeAdmin.menuTree.page', { title: p.title })}{p.status === 'draft' ? flag('draft') : ''}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  )}
                  {categories.length > 0 && (
                    <SelectGroup>
                      <SelectLabel>{t('storeAdmin.menuTree.categories')}</SelectLabel>
                      {categories.map((c) => <SelectItem key={c.id} value={encodeTarget('category', c.id)}>{t('storeAdmin.menuTree.category', { name: c.name })}{offStore(c)}</SelectItem>)}
                    </SelectGroup>
                  )}
                  {brands.length > 0 && (
                    <SelectGroup>
                      <SelectLabel>{t('storeAdmin.menuTree.brands')}</SelectLabel>
                      {brands.map((b) => <SelectItem key={b.id} value={encodeTarget('brand', b.id)}>{t('storeAdmin.menuTree.brand', { name: b.name })}{offStore(b)}</SelectItem>)}
                    </SelectGroup>
                  )}
                  <SelectGroup>
                    <SelectLabel>{t('storeAdmin.menuTree.blog')}</SelectLabel>
                    <SelectItem value={BLOG_INDEX}>{t('storeAdmin.menuTree.blogIndex')}</SelectItem>
                    {blogCategories.map((c) => <SelectItem key={c.id} value={encodeTarget('blog_category', c.id)}>{t('storeAdmin.menuTree.blogCategory', { name: c.name })}</SelectItem>)}
                    {blogPosts.map((p) => <SelectItem key={p.id} value={encodeTarget('blog_post', p.id)}>{t('storeAdmin.menuTree.blogPost', { title: p.title })}{postFlag(p)}</SelectItem>)}
                  </SelectGroup>
                </SelectContent>
              </Select>
              {node.type === 'custom' && (
                <Input aria-label={t('storeAdmin.menuTree.link', { name })} placeholder={t('storeAdmin.menuTree.linkPlaceholder')} value={node.url} disabled={readOnly} spellCheck={false} aria-invalid={linkError ? true : undefined} onChange={(e) => patch({ url: e.target.value })} />
              )}
            </div>
            {linkError && <p className="text-sm text-destructive">{linkError}</p>}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
          <div className="flex items-center gap-2">
            <Checkbox id={`${node.key}-tab`} checked={node.open_in_new_tab} disabled={readOnly} onCheckedChange={(v) => patch({ open_in_new_tab: v === true })} />
            <Label htmlFor={`${node.key}-tab`}>{t('storeAdmin.menuTree.newTab')}</Label>
          </div>
          <div className="flex items-center gap-2">
            <Checkbox id={`${node.key}-visible`} checked={node.is_visible} disabled={readOnly} onCheckedChange={(v) => patch({ is_visible: v === true })} />
            <Label htmlFor={`${node.key}-visible`}>{t('storeAdmin.menuTree.visible')}</Label>
          </div>
          {megaAllowedHere && (
            <div className="flex items-center gap-2">
              <Switch id={`${node.key}-mega`} checked={node.is_mega} disabled={readOnly} onCheckedChange={(v) => patch({ is_mega: v, mega_columns: v ? (node.mega_columns ?? 4) : null })} />
              <Label htmlFor={`${node.key}-mega`}>{t('storeAdmin.menuTree.mega')}</Label>
            </div>
          )}
          {errors[`${key}.is_mega`] && <p className="w-full text-sm text-destructive">{errors[`${key}.is_mega`]}</p>}

          {!readOnly && (
            <div className="ml-auto flex items-center">
              <Button type="button" variant="ghost" size="icon-sm" aria-label={t('storeAdmin.action.moveUp', { name })} disabled={index === 0} onClick={() => ctl.move({ ok: true, nodes: moveNode(nodes, path, -1), megaCleared: false }, node.key)}><ArrowUpIcon /></Button>
              <Button type="button" variant="ghost" size="icon-sm" aria-label={t('storeAdmin.action.moveDown', { name })} disabled={index === siblings - 1} onClick={() => ctl.move({ ok: true, nodes: moveNode(nodes, path, 1), megaCleared: false }, node.key)}><ArrowDownIcon /></Button>
              {/* The reason a move is not allowed is the button's tooltip and accessible description. */}
              <Button type="button" variant="ghost" size="icon-sm" aria-label={t('storeAdmin.menuTree.indent', { name })} title={refusal(indent) ?? t('storeAdmin.menuTree.indent', { name })} disabled={!indent.ok} onClick={() => ctl.move(indent, node.key)}><IndentIncreaseIcon /></Button>
              <Button type="button" variant="ghost" size="icon-sm" aria-label={t('storeAdmin.menuTree.outdent', { name })} title={refusal(outdent) ?? t('storeAdmin.menuTree.outdent', { name })} disabled={!outdent.ok} onClick={() => ctl.move(outdent, node.key)}><IndentDecreaseIcon /></Button>
              {path.length < MAX_MENU_DEPTH && (
                <Button type="button" variant="ghost" size="sm" aria-label={t('storeAdmin.menuTree.addChild', { name })} onClick={() => onChange(addNode(nodes, path), true)}>
                  <CornerDownRightIcon data-icon="inline-start" /> {t('storeAdmin.menuTree.child')}
                </Button>
              )}
              <Button type="button" variant="ghost" size="icon-sm" aria-label={t('storeAdmin.action.remove', { name })} onClick={() => onChange(removeNode(nodes, path), true)}><Trash2Icon /></Button>
            </div>
          )}
        </div>

        {megaAllowedHere && node.is_mega && (
          <div className="flex flex-wrap items-end gap-4 rounded-md bg-muted/50 p-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${node.key}-cols`}>{t('storeAdmin.menuTree.columns')}</Label>
              <Select value={String(node.mega_columns ?? 4)} onValueChange={(v) => patch({ mega_columns: Number(v) })} disabled={readOnly}>
                <SelectTrigger id={`${node.key}-cols`} className="w-24"><SelectValue /></SelectTrigger>
                <SelectContent>{[2, 3, 4].map((n) => <SelectItem key={n} value={String(n)}>{n}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>{t('storeAdmin.menuTree.promoImage')}</Label>
              <MediaField value={node.image_media_id} onChange={(id) => patch({ image_media_id: id })} title={t('storeAdmin.menuTree.megaImage')} disabled={readOnly} />
            </div>
          </div>
        )}
      </div>

      {/* While dragged, the item's sub items fold away (the drag preview counts them). */}
      {node.children.length > 0 && !dragging && (
        <ul className="flex flex-col gap-2" aria-label={t('storeAdmin.menuTree.children', { name })}>
          {node.children.map((child, i) => <NodeEditor key={child.key} {...props} node={child} path={[...path, i]} siblings={node.children.length} />)}
        </ul>
      )}
    </li>
  )
}


/* ---------------------------------------------------------------- MB: the "Add to menu" palette */

type PaletteEntry = MenuEntry & { /** Shown after the name (draft, not on the store). */ note: string }
type PaletteGroup = { id: string; title: string; entries: PaletteEntry[] }

/** The palette's groups from the link targets the editor already has (empty groups left out). */
function paletteGroups({ pages, categories = [], brands = [], blogCategories = [], blogPosts = [], landingPages = [] }: Props): PaletteGroup[] {
  const entry = (key: string, type: MenuEntry['type'], target_id: string | null, label: string, note = '', url = ''): PaletteEntry => ({ key, type, target_id, url, label, note })
  const groups: PaletteGroup[] = [
    {
      id: 'pages',
      title: translate('storeAdmin.menuTree.pages'),
      entries: [
        ...pages.map((p) => entry(`page:${p.id}`, 'page', p.id, p.title, p.status === 'draft' ? flag('draft') : '')),
        ...landingPages.map((p) => entry(`landing:${p.id}`, 'custom', null, p.title, p.published ? '' : flag('draft'), p.path)),
      ],
    },
    { id: 'categories', title: translate('storeAdmin.menuTree.categories'), entries: categories.map((c) => entry(`category:${c.id}`, 'category', c.id, c.name, offStore(c))) },
    { id: 'brands', title: translate('storeAdmin.menuTree.brands'), entries: brands.map((b) => entry(`brand:${b.id}`, 'brand', b.id, b.name, offStore(b))) },
    {
      id: 'blog',
      title: translate('storeAdmin.menuTree.blog'),
      entries: [
        // The blog index links no record; its label is store data, so it starts in English like a typed one.
        { ...entry('blog', 'blog', null, en['storeAdmin.menuTree.blog']), note: '' },
        ...blogCategories.map((c) => entry(`blog_category:${c.id}`, 'blog_category', c.id, c.name)),
        ...blogPosts.map((p) => entry(`blog_post:${p.id}`, 'blog_post', p.id, p.title, postFlag(p))),
      ],
    },
  ]
  return groups.filter((g) => g.entries.length > 0)
}

function PaletteRow({ entry, onAdd }: { entry: PaletteEntry; onAdd: (entry: PaletteEntry) => void }) {
  const t = useT()
  const data: PaletteDrag = { entry, name: entry.label }
  const { attributes, listeners, setNodeRef } = useDraggable({ id: `palette:${entry.key}`, data })
  return (
    <li className="flex items-center gap-1 rounded-md hover:bg-muted" data-testid="menu-palette-entry">
      <button
        type="button"
        ref={setNodeRef}
        {...attributes}
        {...listeners}
        // Pointer only: keyboard users press the "+" next to it.
        tabIndex={-1}
        aria-label={t('storeAdmin.menuPalette.drag', { name: entry.label })}
        className="flex min-w-0 flex-1 cursor-grab touch-none items-center gap-1.5 px-1.5 py-1.5 text-left text-sm active:cursor-grabbing"
      >
        <GripVerticalIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
        <span className="truncate">{entry.label}</span>
        {entry.note && <span className="shrink-0 text-xs text-muted-foreground">{entry.note.trim()}</span>}
      </button>
      <Button type="button" variant="ghost" size="icon-sm" aria-label={t('storeAdmin.menuPalette.add', { name: entry.label })} onClick={() => onAdd(entry)}>
        <PlusIcon />
      </Button>
    </li>
  )
}

/** Pages, categories, brands and blog items to drag into the menu, or add at its end with "+". */
function MenuPalette({ groups, onAdd }: { groups: PaletteGroup[]; onAdd: (entry: PaletteEntry) => void }) {
  const t = useT()
  const [search, setSearch] = useState('')
  const needle = search.trim().toLocaleLowerCase()
  const shown = needle ? groups.map((g) => ({ ...g, entries: g.entries.filter((e) => e.label.toLocaleLowerCase().includes(needle)) })).filter((g) => g.entries.length > 0) : groups
  return (
    <section className="flex flex-col gap-2 rounded-md border p-3 @3xl:sticky @3xl:top-[var(--menu-palette-top,0px)] @3xl:self-start" aria-labelledby="menu-palette-title" data-testid="menu-palette">
      <h3 id="menu-palette-title" className="text-sm font-medium">{t('storeAdmin.menuPalette.title')}</h3>
      <p className="text-xs text-muted-foreground">{t('storeAdmin.menuPalette.hint')}</p>
      <div className="relative">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input type="search" className="pl-8" aria-label={t('storeAdmin.menuPalette.search')} placeholder={t('storeAdmin.menuPalette.search')} value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>
      <div className="flex max-h-52 flex-col gap-3 overflow-y-auto @3xl:max-h-[28rem]">
        {shown.length === 0 && <p className="text-sm text-muted-foreground">{t('storeAdmin.menuPalette.nothing')}</p>}
        {shown.map((g) => (
          <div key={g.id} className="flex flex-col gap-0.5">
            <h4 className="px-1.5 text-xs font-medium text-muted-foreground uppercase">{g.title}</h4>
            <ul aria-label={g.title}>
              {g.entries.map((e) => <PaletteRow key={e.key} entry={e} onAdd={onAdd} />)}
            </ul>
          </div>
        ))}
      </div>
    </section>
  )
}

/** The empty menu's drop area: a palette entry dropped here becomes the first item. */
function EmptyDrop({ active }: { active: boolean }) {
  const t = useT()
  const data: DropData = { path: null }
  const { setNodeRef } = useDroppable({ id: `drop:${ROOT}`, data })
  return (
    <div ref={setNodeRef} data-menu-card="" className={cn('rounded-md border border-dashed p-4 text-sm text-muted-foreground', active && 'border-primary bg-primary/5')}>
      {t('storeAdmin.menuTree.empty')}
    </div>
  )
}

/* ---------------------------------------------------------------- the editor */

export function MenuTreeEditor(props: Props) {
  const { nodes, onChange, readOnly } = props
  const t = useT()
  const sensors = useSensors(useSensor(PointerSensor, DRAG_POINTER))
  const [dragging, setDragging] = useState<{ key: string; from: NodePath } | null>(null)
  // MB: a palette entry being dragged in, with the new item it becomes.
  const [adding, setAdding] = useState<{ entry: MenuEntry; node: EditorNode } | null>(null)
  // MB: where the pointer first came over the menu: dragging right from there nests the new item.
  const entryX = useRef<number | null>(null)
  const [spot, setSpot] = useState<Spot | null>(null)
  // The drop uses the spot of the last pointer move (the state may not have drawn yet).
  const spotRef = useRef<Spot | null>(null)
  const [megaOff, setMegaOff] = useState<{ nodes: EditorNode[]; key: string; name: string } | null>(null)
  const [announcement, setAnnouncement] = useState('')

  const nameOf = (key: string, tree: EditorNode[] = nodes) => {
    const path = pathOf(tree, key)
    const node = path && nodeAt(tree, path)
    return node && path ? spokenName(node, path) : ''
  }
  const commit = (next: EditorNode[], key: string) => {
    const name = nameOf(key)
    onChange(next, true)
    const path = pathOf(next, key)
    if (path) setAnnouncement(t('storeAdmin.menuTree.moved', { name, place: itemName(path) }))
  }
  const move = (result: MoveResult, key: string) => {
    if (!result.ok) return
    if (result.megaCleared) setMegaOff({ nodes: result.nodes, key, name: nameOf(key) })
    else commit(result.nodes, key)
  }
  /** MB: a new item from the palette (one undo step), announced with its place. */
  const added = (next: EditorNode[], node: EditorNode) => {
    onChange(next, true)
    const path = pathOf(next, node.key)
    if (path) setAnnouncement(t('storeAdmin.menuPalette.added', { name: node.label, place: itemName(path) }))
  }
  const addAtEnd = (entry: MenuEntry) => {
    const node = nodeFromEntry(entry)
    added(addNode(nodes, [], node), node)
  }
  const ctl: Ctl = { move, draggingKey: dragging?.key ?? null, spot }

  const setDropSpot = (next: Spot | null) => {
    spotRef.current = next
    setSpot((current) => (current?.overKey === next?.overKey && current?.after === next?.after && current?.depth === next?.depth && current?.result.ok === next?.result.ok ? current : next))
  }
  const endDrag = () => {
    setDragging(null)
    setAdding(null)
    entryX.current = null
    setDropSpot(null)
  }
  const onDragStart = ({ active }: DragStartEvent) => {
    const entry = paletteData(active)?.entry
    if (entry) return setAdding({ entry, node: nodeFromEntry(entry) })
    const data = dragData(active)
    if (data) setDragging({ key: String(active.id), from: data.path })
  }
  const onDragMove = (event: DragMoveEvent) => {
    const over = event.over
    // Between items (the gaps between cards) the last place stays.
    if (!over) return
    const overPath = (over.data.current as DropData | undefined)?.path ?? null
    const start = event.activatorEvent as PointerEvent | null
    const x = (start && 'clientX' in start ? start.clientX : 0) + event.delta.x
    const y = (start && 'clientY' in start ? start.clientY : 0) + event.delta.y
    const after = y >= over.rect.top + over.rect.height / 2
    const overKey = overPath ? String(over.id).replace(/^drop:/, '') : ROOT

    if (adding) {
      entryX.current ??= x
      const target = projectInsert(nodes, overPath, after, Math.round((x - entryX.current) / INDENT))
      return setDropSpot(target ? { overKey, after, depth: target.depth, result: insertNode(nodes, target, adding.node) } : null)
    }

    const from = dragData(event.active)?.path
    if (!from || !overPath) return
    const target = projectDrop(nodes, from, overPath, after, Math.round(event.delta.x / INDENT))
    if (!target) return setDropSpot(null)
    const result = moveNodeTo(nodes, from, target)
    // Where it already is: no line, and the drop changes nothing.
    setDropSpot(!result.ok && result.reason === 'same' ? null : { overKey, after, depth: target.depth, result })
  }
  const onDragEnd = ({ active }: DragEndEvent) => {
    const result = spotRef.current?.result
    const key = String(active.id)
    const newNode = adding?.node
    endDrag()
    if (newNode) {
      if (result?.ok) added(result.nodes, newNode)
      else setAnnouncement(t('storeAdmin.menuPalette.notAdded', { name: newNode.label }))
      return
    }
    if (result?.ok) move(result, key)
    else setAnnouncement(t('storeAdmin.menuTree.notMoved', { name: dragData(active)?.name ?? '' }))
  }

  const dragged = dragging ? nodeAt(nodes, dragging.from) : undefined
  const draggedCount = dragged ? countNodes(dragged.children) : 0
  const refused = spot && !spot.result.ok ? t(`storeAdmin.menuTree.refuse.${spot.result.reason}`) : null
  const preview = (label: string, extra?: ReactNode) => (
    <div className={cn('flex max-w-xs flex-col gap-0.5 rounded-md border bg-card px-3 py-2 text-sm shadow-lg', refused ? 'cursor-not-allowed border-destructive' : 'cursor-grabbing')} data-testid="menu-drag-preview">
      <span className="flex items-center gap-2 font-medium">
        <GripVerticalIcon className="size-4 text-muted-foreground" /> {label}
      </span>
      {extra}
      {refused && (
        <span className="flex items-center gap-1 text-xs text-destructive">
          <BanIcon className="size-3.5" /> {t('storeAdmin.menuTree.notHere', { reason: refused })}
        </span>
      )}
    </div>
  )

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={pointerWithin}
      // Folding the dragged item's sub items moves the cards below: measure them as they move.
      measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
      accessibility={{
        screenReaderInstructions: { draggable: t('storeAdmin.menuTree.dragHelp') },
        announcements: {
          onDragStart: ({ active }) => t('storeAdmin.menuTree.picked', { name: (dragData(active) ?? paletteData(active))?.name ?? '' }),
          onDragOver: () => undefined,
          // The editor's own live region says where it went.
          onDragEnd: () => undefined,
          onDragCancel: ({ active }) => {
            const entry = paletteData(active)
            return entry ? t('storeAdmin.menuPalette.notAdded', { name: entry.name }) : t('storeAdmin.menuTree.notMoved', { name: dragData(active)?.name ?? '' })
          },
        },
      }}
      onDragStart={onDragStart}
      onDragMove={onDragMove}
      onDragEnd={onDragEnd}
      onDragCancel={endDrag}
    >
      {/* MB: the palette beside the items on wide screens, above them on phones. */}
      <div className="@container">
        <div className={cn(!readOnly && 'grid grid-cols-[minmax(0,1fr)] gap-4 @3xl:grid-cols-[15rem_minmax(0,1fr)]')}>
          {!readOnly && <MenuPalette groups={paletteGroups(props)} onAdd={addAtEnd} />}
          <div className="flex min-w-0 flex-col gap-3">
            {nodes.length === 0 ? (
              readOnly ? <p className="text-sm text-muted-foreground">{t('storeAdmin.menuTree.empty')}</p> : <EmptyDrop active={spot?.overKey === ROOT} />
            ) : (
              <ul className="flex flex-col gap-2" aria-label={t('storeAdmin.menuTree.items')}>
                {nodes.map((node, i) => <NodeEditor key={node.key} {...props} ctl={ctl} node={node} path={[i]} siblings={nodes.length} />)}
              </ul>
            )}
            <p role="status" aria-live="polite" className="sr-only" data-testid="menu-moves-status">{announcement}</p>
            {!readOnly && (
              <PageItem id="add_item">
                {(words) => (
                  <Button type="button" variant="outline" className="self-start" onClick={() => onChange(addNode(nodes, []), true)}>
                    <PlusIcon data-icon="inline-start" /> {words(t('storeAdmin.menuTree.addItem'))}
                  </Button>
                )}
              </PageItem>
            )}
          </div>
        </div>
      </div>
      {/* On the page's body: inside a dialog (the builder's), the dialog's transform would shift it. */}
      {createPortal(
        <DragOverlay dropAnimation={null}>
          {dragged && preview(dragged.label.trim() || itemName(dragging!.from), draggedCount > 0 && <span className="text-xs text-muted-foreground">{t('storeAdmin.menuTree.subItems', { count: draggedCount })}</span>)}
          {adding && preview(adding.node.label)}
        </DragOverlay>,
        document.body,
      )}
      <ConfirmDialog
        open={megaOff !== null}
        onOpenChange={(open) => !open && setMegaOff(null)}
        title={t('storeAdmin.menuTree.megaOffTitle', { name: megaOff?.name ?? '' })}
        description={t('storeAdmin.menuTree.megaOffDescription')}
        confirmLabel={t('storeAdmin.menuTree.megaOffConfirm')}
        destructive={false}
        onConfirm={() => {
          if (megaOff) commit(megaOff.nodes, megaOff.key)
          setMegaOff(null)
        }}
      />
    </DndContext>
  )
}
