import { useRef, useState } from 'react'
import { DndContext, DragOverlay, MeasuringStrategy, PointerSensor, pointerWithin, useDraggable, useDroppable, useSensor, useSensors, type Active, type DragEndEvent, type DragMoveEvent, type DragStartEvent } from '@dnd-kit/core'
import { ArrowDownIcon, ArrowUpIcon, BanIcon, CornerDownRightIcon, GripVerticalIcon, IndentDecreaseIcon, IndentIncreaseIcon, PlusIcon, Trash2Icon } from 'lucide-react'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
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
  MAX_MENU_DEPTH,
  MENU_LABEL_MAX,
  moveNode,
  moveNodeTo,
  nodeAt,
  outdentNode,
  pathOf,
  projectDrop,
  removeNode,
  updateNode,
  type EditorNode,
  type MoveResult,
  type NodePath,
} from '@/features/storefront/menu-tree'
import { BanglaInput } from '@/features/translations/components/bangla-translations'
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
}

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

const dragData = (active: Active) => active.data.current as DragData | undefined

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

export function MenuTreeEditor(props: Props) {
  const { nodes, onChange, readOnly } = props
  const t = useT()
  const sensors = useSensors(useSensor(PointerSensor, DRAG_POINTER))
  const [dragging, setDragging] = useState<{ key: string; from: NodePath } | null>(null)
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
  const ctl: Ctl = { move, draggingKey: dragging?.key ?? null, spot }

  const setDropSpot = (next: Spot | null) => {
    spotRef.current = next
    setSpot((current) => (current?.overKey === next?.overKey && current?.after === next?.after && current?.depth === next?.depth ? current : next))
  }
  const endDrag = () => {
    setDragging(null)
    setDropSpot(null)
  }
  const onDragStart = ({ active }: DragStartEvent) => {
    const data = dragData(active)
    if (data) setDragging({ key: String(active.id), from: data.path })
  }
  const onDragMove = (event: DragMoveEvent) => {
    const from = dragData(event.active)?.path
    const over = event.over
    const overPath = (over?.data.current as DragData | undefined)?.path
    // Between items (the gaps between cards) the last place stays.
    if (!from || !over || !overPath) return
    const start = event.activatorEvent as PointerEvent | null
    const y = (start && 'clientY' in start ? start.clientY : 0) + event.delta.y
    const after = y >= over.rect.top + over.rect.height / 2
    const target = projectDrop(nodes, from, overPath, after, Math.round(event.delta.x / INDENT))
    if (!target) return setDropSpot(null)
    const result = moveNodeTo(nodes, from, target)
    // Where it already is: no line, and the drop changes nothing.
    setDropSpot(!result.ok && result.reason === 'same' ? null : { overKey: String(over.id).replace(/^drop:/, ''), after, depth: target.depth, result })
  }
  const onDragEnd = ({ active }: DragEndEvent) => {
    const result = spotRef.current?.result
    const key = String(active.id)
    endDrag()
    if (result?.ok) move(result, key)
    else setAnnouncement(t('storeAdmin.menuTree.notMoved', { name: dragData(active)?.name ?? '' }))
  }

  const dragged = dragging ? nodeAt(nodes, dragging.from) : undefined
  const draggedCount = dragged ? countNodes(dragged.children) : 0
  const refused = spot && !spot.result.ok ? t(`storeAdmin.menuTree.refuse.${spot.result.reason}`) : null

  return (
    <div className="flex flex-col gap-3">
      {nodes.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('storeAdmin.menuTree.empty')}</p>
      ) : (
        <DndContext
          sensors={sensors}
          collisionDetection={pointerWithin}
          // Folding the dragged item's sub items moves the cards below: measure them as they move.
          measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
          accessibility={{
            screenReaderInstructions: { draggable: t('storeAdmin.menuTree.dragHelp') },
            announcements: {
              onDragStart: ({ active }) => t('storeAdmin.menuTree.picked', { name: dragData(active)?.name ?? '' }),
              onDragOver: () => undefined,
              // The editor's own live region says where it went.
              onDragEnd: () => undefined,
              onDragCancel: ({ active }) => t('storeAdmin.menuTree.notMoved', { name: dragData(active)?.name ?? '' }),
            },
          }}
          onDragStart={onDragStart}
          onDragMove={onDragMove}
          onDragEnd={onDragEnd}
          onDragCancel={endDrag}
        >
          <ul className="flex flex-col gap-2" aria-label={t('storeAdmin.menuTree.items')}>
            {nodes.map((node, i) => <NodeEditor key={node.key} {...props} ctl={ctl} node={node} path={[i]} siblings={nodes.length} />)}
          </ul>
          <DragOverlay dropAnimation={null}>
            {dragged && (
              <div className={cn('flex max-w-xs flex-col gap-0.5 rounded-md border bg-card px-3 py-2 text-sm shadow-lg', refused ? 'cursor-not-allowed border-destructive' : 'cursor-grabbing')} data-testid="menu-drag-preview">
                <span className="flex items-center gap-2 font-medium">
                  <GripVerticalIcon className="size-4 text-muted-foreground" /> {dragged.label.trim() || itemName(dragging!.from)}
                </span>
                {draggedCount > 0 && <span className="text-xs text-muted-foreground">{t('storeAdmin.menuTree.subItems', { count: draggedCount })}</span>}
                {refused && (
                  <span className="flex items-center gap-1 text-xs text-destructive">
                    <BanIcon className="size-3.5" /> {t('storeAdmin.menuTree.notHere', { reason: refused })}
                  </span>
                )}
              </div>
            )}
          </DragOverlay>
        </DndContext>
      )}
      <p role="status" aria-live="polite" className="sr-only" data-testid="menu-moves-status">{announcement}</p>
      {!readOnly && (
        <Button type="button" variant="outline" className="self-start" onClick={() => onChange(addNode(nodes, []), true)}>
          <PlusIcon data-icon="inline-start" /> {t('storeAdmin.menuTree.addItem')}
        </Button>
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
    </div>
  )
}
