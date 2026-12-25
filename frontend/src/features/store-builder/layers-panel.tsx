import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react'
import { DndContext, PointerSensor, pointerWithin, useDndMonitor, useDraggable, useDroppable, useSensor, useSensors, type Active, type DragEndEvent, type DragMoveEvent } from '@dnd-kit/core'
import { ArrowDownIcon, ArrowUpIcon, BookmarkPlusIcon, ChevronRightIcon, CircleAlertIcon, CopyIcon, EllipsisIcon, EyeIcon, EyeOffIcon, GripVerticalIcon, LockIcon, PlusIcon, RotateCcwIcon, SearchIcon, SmartphoneIcon, TabletIcon, Trash2Icon } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/common/state-views'
import { Input } from '@/components/ui/input'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import type { AdminTranslate } from '@/i18n/types'
import { useT } from '@/i18n/use-i18n'
import { useDesignT } from './app-design-context'
import { cn } from '@/lib/utils'
import { DEVICE_ORDER_ROOT, ownDeviceOrder } from '@/storefront/builder/device-order'
import type { Device, DeviceOrder, OrderDevice } from '@/storefront/builder/types'
import { autoName, nodeLabel, nodeName, nodeSummary, useCommands, useEditorUi } from './commands'
import { canMark, isLocked, ownName } from './item-marks'
import { MarkMenuItems } from './item-mark-ui'
import { useOpenNodeMenu } from './node-menu-context'
import { canMoveInDeviceOrder, isOrderDevice, placeInDeviceOrder, resetDeviceOrder } from './device-order-edit'
import { canMoveGroup, moveLabels } from './group-ops'
import type { Dragged, LayerPosition } from './drop-targets'
import { NodeClipboardItems } from './clipboard-menu'
import { useEditor, useEditorStoreApi, useSelectedIds } from './store'
import { ElementIcon } from './element-icon'
import { ArmGroupHeader, ArmTag } from './experiments/layers-arms'
import { armGroupStarts } from './experiments/experiments-model'
import { useExperimentsUi } from './experiments/experiments-context'
import { LayerAudienceBadge } from './audience/audience-badge'
import { DeviceHiddenMark } from './device-hidden'
import type { Audience } from '@/storefront/builder/audience/types'
import { flattenLayers, LAYER_ROW_HEIGHT, layerDropSpot, layerOffsets, layerRange, layerWindow, visibleLayers, type LayerRow, type LayerTreeInfo } from './layers'
import { searchLayers } from './layers-search'
import { IS_MAC } from './format'
import { BUILDER_LIMITS } from '@/storefront/builder/registry'

/*
 * The Layers tree (section → column → element). Select a row, drag its handle to reorder or move
 * it across columns and sections (pointer, or keyboard: focus the handle, Space, arrows, Space),
 * eye = hide / show, ⋯ = move, duplicate, delete. Arrow keys move the selection; Delete asks to
 * delete the selected node.
 *
 * B12: Ctrl/Cmd+click (or Ctrl+Space) adds a row to the selection, Shift+click (Shift+↑ / ↓) picks
 * the rows in between (siblings, in the order shown), Esc clears it; Alt+↑ / Alt+↓ move the focused
 * item (or the selected ones) one place. In Tablet / Mobile view the list is the device's order
 * ("Order on phones"): dragging and moving change that device's order only, never the computer's;
 * "Same as computer" goes back. Containers with an own order carry a badge.
 *
 * U3: F2 or a double click names an item. A locked item has a lock where its handle was (a click
 * unlocks it); what is in it has no handle either.
 */

export type LayerIndicator = { rowId: string; position: LayerPosition } | null

/** B22c: made once (a new object each render made every row's drag context new). */
const ORDER_POINTER = { activationConstraint: { distance: 5 } }

/** B23a: lists this long draw only the rows near the visible part (layerWindow); shorter ones draw every row. */
const WINDOW_FROM = 200
/** Rows drawn above and below the visible part. */
const OVERSCAN = 12
/** The list re-renders after scrolling this far (half the overscan), not on every scroll event. */
const VIEW_SLACK = (LAYER_ROW_HEIGHT * OVERSCAN) / 2
/** The visible height before the panel has a size (also in tests, where nothing has one). */
const FALLBACK_VIEW_HEIGHT = 800
/** The scroll box's top padding (p-2) above the first row. */
const LIST_PADDING = 8
const NO_IDS: ReadonlySet<string> = new Set()
/** B23b: the rows collapsed in Layers, per page, for the session. */
const collapsedByPage = new Map<string, ReadonlySet<string>>()

/** The node a Layers drag carries (a row's handle), else null. */
function draggedNodeId(active: Active | null): string | null {
  const dragged = (active?.data.current as { dragged?: Dragged | null } | undefined)?.dragged
  return dragged?.kind === 'node' ? dragged.id : null
}

function OrderBadge({ device, order, containerId }: { device: Device; order: DeviceOrder | undefined; containerId: string }) {
  // On the computer: a hint that tablets or phones show it differently.
  const devices: OrderDevice[] = isOrderDevice(device) ? [device] : (['tablet', 'mobile'] as const).filter((d) => ownDeviceOrder(order, d, containerId) !== null)
  const own = devices.filter((d) => ownDeviceOrder(order, d, containerId) !== null)
  const t = useDesignT()
  if (own.length === 0) return null
  const which = own.length === 2 ? 'both' : own[0]!
  const text = t(`builderEditor.layers.badge.${which}`)
  return (
    <Badge variant="info" data-testid={`order-badge-${containerId}`} className="h-4 px-1 font-medium" title={t(`builderEditor.layers.badgeTitle.${which}`)}>
      {text}
    </Badge>
  )
}

type LayerItemProps = {
  row: LayerRow
  /** B22c: the row matches the Layers search (highlighted). */
  found?: boolean
  /** B12: the selected ids when this row is one of several selected (its ⋯ menu acts on all of them). */
  group: string[] | null
  /** U3: the item is locked, or in a locked one. */
  held: boolean
  selected: boolean
  tabbable: boolean
  hasErrors: boolean
  indicator: LayerPosition | null
  /** B12: tablet / phone view — drags and moves change the device's order. */
  ordering: OrderDevice | null
  device: Device
  order: DeviceOrder | undefined
  onSelectRow: (id: string, event: MouseEvent) => void
  onResetOrder: (containerId: string) => void
  /** B23b: the row's level, place among its siblings and collapse state (of the whole tree). */
  info: LayerTreeInfo
  onToggle: (id: string) => void
}

/** A node's own fields (not its children) are the same objects, and so is a section's first element (its summary). */
function sameOwnFields(a: LayerRow['node'], b: LayerRow['node']): boolean {
  if (a === b) return true
  const x = a as unknown as Record<string, unknown>
  const y = b as unknown as Record<string, unknown>
  const keys = Object.keys(x)
  if (keys.length !== Object.keys(y).length) return false
  for (const key of keys) if (key !== 'columns' && key !== 'elements' && x[key] !== y[key]) return false
  return a.type !== 'section' || firstElement(x.columns) === firstElement(y.columns)
}

function firstElement(columns: unknown): unknown {
  for (const column of Array.isArray(columns) ? (columns as { elements?: { type: string; columns?: unknown }[] }[]) : []) {
    for (const element of column.elements ?? []) {
      if (element.type !== 'inner_row') return element
      const inner = firstElement(element.columns)
      if (inner) return inner
    }
  }
  return null
}

/**
 * B22c: a row draws again only when what it shows changed — typing in one element redraws its row,
 * not the 800 others of a big page (a row's ⋯ menu reads the document when it opens).
 */
function sameLayerItem(a: LayerItemProps, b: LayerItemProps): boolean {
  const r = a.row
  const s = b.row
  return (
    r.kind === s.kind && r.depth === s.depth && r.index === s.index && r.count === s.count && r.columnNumber === s.columnNumber && r.parentId === s.parentId && r.containerId === s.containerId &&
    sameOwnFields(r.node, s.node) &&
    a.found === b.found && a.held === b.held && a.group === b.group && a.selected === b.selected && a.tabbable === b.tabbable && a.hasErrors === b.hasErrors && a.indicator === b.indicator &&
    a.ordering === b.ordering && a.device === b.device && a.order === b.order && a.onSelectRow === b.onSelectRow && a.onResetOrder === b.onResetOrder &&
    a.info.level === b.info.level && a.info.setSize === b.info.setSize && a.info.posInSet === b.info.posInSet && a.info.expandable === b.info.expandable && a.info.expanded === b.info.expanded && a.onToggle === b.onToggle
  )
}

/** B23b: the indent per tree level (px). */
const INDENT = 12

const LayerItem = memo(function LayerItem({ row, selected, group, held, tabbable, hasErrors, indicator, ordering, device, order, onSelectRow, onResetOrder, info, onToggle, found = false }: LayerItemProps) {
  const { registry, globals, requestRename } = useEditorUi()
  const commands = useCommands()
  const t = useDesignT()
  const { node, kind } = row
  // U3: an item with a name of its own shows it, and what it is after it.
  const own = ownName(node)
  const what = row.kind === 'column' ? columnLabel(t, row) : nodeLabel(node, registry)
  const label = own ?? what
  const summary = own ? what : nodeSummary(node, registry, globals)
  const name = own ?? (row.kind === 'column' ? what : autoName(node, registry, globals))
  const locked = isLocked(node)
  const hidden = kind !== 'column' && (node as { hidden?: boolean }).hidden === true
  // On tablets and phones only sections and the elements of a column change order (columns keep one order: dragged on the computer).
  const dragged: Dragged | null = held || (ordering && (kind === 'column' || !row.containerId)) ? null : { kind: 'node', id: node.id, type: node.type }
  const { attributes, listeners, setNodeRef: setDragRef, isDragging } = useDraggable({ id: `layer-drag:${node.id}`, data: { dragged }, disabled: dragged === null })
  const { setNodeRef: setDropRef } = useDroppable({ id: `layer:${node.id}`, data: { nodeId: node.id, kind } })
  const ownColumnOrder = ordering && kind === 'column' && ownDeviceOrder(order, ordering, node.id) !== null
  const openMenu = useOpenNodeMenu()

  return (
    <li
      role="treeitem"
      aria-level={info.level}
      aria-setsize={info.setSize}
      aria-posinset={info.posInSet}
      aria-expanded={info.expandable ? info.expanded : undefined}
      aria-selected={selected}
      aria-label={name}
      data-testid={`layer-${node.id}`}
      data-found={found || undefined}
      className="relative"
    >
      {kind === 'section' && <ArmGroupHeader nodeId={node.id} />}
      {indicator === 'before' && <span className="absolute inset-x-1 top-0 z-10 h-0.5 rounded bg-builder-accent" aria-hidden />}
      {indicator === 'after' && <span className="absolute inset-x-1 bottom-0 z-10 h-0.5 rounded bg-builder-accent" aria-hidden />}
      <div
        ref={setDropRef}
        className={cn(
          'group relative flex h-8 items-center gap-0.5 rounded-md pr-1 text-sm',
          selected ? 'bg-builder-accent/12 text-foreground' : found ? 'bg-warning/18 hover:bg-warning/30' : 'hover:bg-muted',
          indicator === 'inside' && 'ring-2 ring-builder-accent ring-inset',
          isDragging && 'opacity-40',
          hidden && 'text-muted-foreground',
        )}
        style={{ paddingLeft: 4 + (info.level - 1) * INDENT }}
        // PB3: right-click (or the menu key on the row) opens the same menu as on the canvas.
        onContextMenu={
          openMenu
            ? (event) => {
                event.preventDefault()
                const box = event.currentTarget.getBoundingClientRect()
                const inside = event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom
                openMenu(node.id, inside && (event.clientX !== 0 || event.clientY !== 0) ? { x: event.clientX, y: event.clientY } : { x: box.left + 24, y: box.bottom })
              }
            : undefined
        }
      >
        {/* B23b: indent guides, one per ancestor level, under the ancestors' chevrons. */}
        {Array.from({ length: info.level - 1 }, (_, i) => (
          <span key={i} className="pointer-events-none absolute inset-y-0 w-px bg-border" style={{ left: 4 + i * INDENT + 12 }} aria-hidden />
        ))}
        {info.expandable ? (
          <button
            type="button"
            tabIndex={-1}
            aria-hidden
            onClick={() => onToggle(node.id)}
            data-testid={`layer-toggle-${node.id}`}
            className="flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground outline-none hover:bg-muted-foreground/10"
          >
            <ChevronRightIcon className={cn('size-3.5 transition-transform', info.expanded && 'rotate-90')} />
          </button>
        ) : (
          <span className="size-6 shrink-0" aria-hidden />
        )}
        {dragged ? (
          <button
            ref={setDragRef}
            type="button"
            {...attributes}
            {...listeners}
            // Keyboard: Alt+↑ / Alt+↓ on the row (the order drag is pointer only).
            tabIndex={ordering ? -1 : attributes.tabIndex}
            aria-label={ordering ? t(`builderEditor.layers.dragOrder.${ordering}`, { name }) : t('builderEditor.layers.drag', { name })}
            title={ordering ? t(`builderEditor.layers.dragOrderTitle.${ordering}`) : t('builderEditor.layers.dragTitle')}
            className="flex size-6 shrink-0 cursor-grab items-center justify-center rounded text-muted-foreground outline-none hover:bg-muted-foreground/10 focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <GripVerticalIcon className="size-3.5" aria-hidden />
          </button>
        ) : locked ? (
          <button
            type="button"
            tabIndex={-1}
            aria-label={t('builderEditor.lock.unlockName', { name })}
            title={t('builderEditor.lock.title')}
            onClick={() => commands.setLocked([node.id], false)}
            data-testid={`layer-lock-${node.id}`}
            className="flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground outline-none hover:bg-muted-foreground/10 focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <LockIcon className="size-3.5" aria-hidden />
          </button>
        ) : (
          <span className="size-6 shrink-0" aria-hidden />
        )}
        <button
          type="button"
          data-layer-id={node.id}
          tabIndex={tabbable ? 0 : -1}
          onClick={(event) => onSelectRow(node.id, event)}
          onDoubleClick={requestRename && !held && canMark(node) ? () => requestRename(node.id) : undefined}
          className="flex min-w-0 flex-1 items-center gap-1.5 rounded px-1 py-0.5 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <ElementIcon type={node.type} className="size-3.5 shrink-0 text-muted-foreground" />
          <span className={cn(summary && !own ? 'shrink-0' : 'min-w-0 truncate', kind === 'section' && 'font-medium', hidden && 'line-through')}>{label}</span>
          {kind !== 'column' && <LayerAudienceBadge node={node as { id: string; audience?: Audience | null }} />}
          {kind !== 'column' && <DeviceHiddenMark node={node as { visibility?: Partial<Record<Device, unknown>> | null }} device={device} />}
          {summary && <span className="min-w-0 truncate text-xs text-muted-foreground">{summary}</span>}
          {kind === 'column' && <OrderBadge device={device} order={order} containerId={node.id} />}
          {kind === 'section' && <ArmTag nodeId={node.id} />}
          {hasErrors && <CircleAlertIcon className="size-3.5 shrink-0 text-destructive" aria-label={t('builderEditor.layers.hasProblems')} />}
        </button>
        {ownColumnOrder && (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={t('builderEditor.layers.resetFor', { reset: resetLabel(t, order, ordering, node.id), name })}
            title={t(resetTitleKey(order, ordering, node.id))}
            onClick={() => onResetOrder(node.id)}
          >
            <RotateCcwIcon />
          </Button>
        )}
        {kind !== 'column' && (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={hidden ? t('builderEditor.layers.show', { name }) : t('builderEditor.layers.hide', { name })}
            title={hidden ? t('builderEditor.layers.hiddenTitle') : t('builderEditor.layers.hideTitle')}
            aria-pressed={hidden}
            onClick={() => commands.toggleHidden(node.id)}
            className={cn(!hidden && !selected && 'opacity-40 group-focus-within:opacity-100 group-hover:opacity-100')}
          >
            {hidden ? <EyeOffIcon /> : <EyeIcon />}
          </Button>
        )}
        {kind === 'column' && row.parentId && <ColumnMenu id={node.id} rowId={row.parentId} name={name} index={row.index} count={row.count} selected={selected} />}
        {kind !== 'column' && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="ghost" size="icon-xs" aria-label={t('builderEditor.layers.moreFor', { name })} title={t('builderEditor.layers.more')} className={cn(!selected && 'opacity-40 group-focus-within:opacity-100 group-hover:opacity-100 aria-expanded:opacity-100')}>
                <EllipsisIcon />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-max max-w-72">
              {group && <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">{t('builderEditor.layers.selectedItems', { count: group.length })}</DropdownMenuLabel>}
              <LayerMoveItems id={node.id} group={group} device={device} first={row.index === 0} last={row.index === row.count - 1} />
              <DropdownMenuItem onSelect={() => (group ? commands.duplicateMany(group) : commands.duplicate(node.id))}>
                <CopyIcon /> {group ? t('builderEditor.layers.duplicateMany', { count: group.length }) : t('builderEditor.layers.duplicate')}
              </DropdownMenuItem>
              {kind === 'section' && commands.requestSaveTemplate && (
                <DropdownMenuItem onSelect={() => commands.requestSaveTemplate?.(node.id)}>
                  <BookmarkPlusIcon /> {t('builderEditor.layers.saveTemplate')}
                </DropdownMenuItem>
              )}
              {!group && <MarkMenuItems id={node.id} />}
              <DropdownMenuSeparator />
              <NodeClipboardItems id={node.id} kind={kind} />
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={() => (group ? commands.requestDeleteMany(group) : commands.requestDelete(node.id))}>
                <Trash2Icon /> {group ? t('builderEditor.delete.manyConfirm', { count: group.length }) : t('builderEditor.delete.delete')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </li>
  )
}, sameLayerItem)

/** A column's ⋯ menu: move it within its row, add one after it, delete it (with what is in it). */
function ColumnMenu({ id, rowId, name, index, count, selected }: { id: string; rowId: string; name: string; index: number; count: number; selected: boolean }) {
  const commands = useCommands()
  const t = useT()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="ghost" size="icon-xs" aria-label={t('builderEditor.layers.moreFor', { name })} title={t('builderEditor.layers.more')} className={cn(!selected && 'opacity-40 group-focus-within:opacity-100 group-hover:opacity-100 aria-expanded:opacity-100')}>
          <EllipsisIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-max max-w-72">
        <DropdownMenuItem disabled={index === 0} onSelect={() => commands.step(id, -1)}>
          <ArrowUpIcon /> {t('builderEditor.layers.columnEarlier')}
        </DropdownMenuItem>
        <DropdownMenuItem disabled={index === count - 1} onSelect={() => commands.step(id, 1)}>
          <ArrowDownIcon /> {t('builderEditor.layers.columnLater')}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={count >= BUILDER_LIMITS.columnsPerRow} onSelect={() => commands.addColumn(rowId, id)}>
          <PlusIcon /> {t('builderEditor.layers.addColumnAfter')}
        </DropdownMenuItem>
        <MarkMenuItems id={id} />
        <DropdownMenuItem variant="destructive" disabled={count <= 1} onSelect={() => commands.requestDelete(id)}>
          <Trash2Icon /> {t('builderEditor.layers.deleteColumn')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** The ⋯ menu's Move up / down: the same words and checks as the canvas mini toolbar (group-ops), read when the menu opens. */
function LayerMoveItems({ id, group, device, first, last }: { id: string; group: string[] | null; device: Device; first: boolean; last: boolean }) {
  const store = useEditorStoreApi()
  const commands = useCommands()
  const { content } = store.getState()
  const labels = moveLabels(content, device, group ?? [id])
  const canGroupMove = (direction: -1 | 1) => (labels.deviceOnly ? canMoveInDeviceOrder(content, device, group!, direction) : canMoveGroup(content, group!, direction) === null)
  return (
    <>
      <DropdownMenuItem disabled={group ? !canGroupMove(-1) : first} onSelect={() => (group ? commands.stepMany(group, -1) : commands.step(id, -1))}>
        <ArrowUpIcon /> {labels.up}
      </DropdownMenuItem>
      <DropdownMenuItem disabled={group ? !canGroupMove(1) : last} onSelect={() => (group ? commands.stepMany(group, 1) : commands.step(id, 1))}>
        <ArrowDownIcon /> {labels.down}
      </DropdownMenuItem>
    </>
  )
}

/** Deleting a phone order shows the tablet's own order when there is one (see resetTarget). */
function resetsTo(order: DeviceOrder | undefined, device: OrderDevice, containerId: string): 'tablet' | 'computer' {
  return device === 'mobile' && ownDeviceOrder(order, 'tablet', containerId) !== null ? 'tablet' : 'computer'
}

function resetLabel(t: AdminTranslate, order: DeviceOrder | undefined, device: OrderDevice, containerId: string): string {
  return resetsTo(order, device, containerId) === 'tablet' ? t('builderEditor.layers.reset.tablet') : t('builderEditor.layers.reset.computer')
}

/** The reset button's tooltip: what a column goes back to, on which device. */
function resetTitleKey(order: DeviceOrder | undefined, device: OrderDevice, containerId: string) {
  if (resetsTo(order, device, containerId) === 'tablet') return 'builderEditor.layers.resetTitle.tabletOnPhones' as const
  return device === 'tablet' ? ('builderEditor.layers.resetTitle.computerOnTablets' as const) : ('builderEditor.layers.resetTitle.computerOnPhones' as const)
}

/** "Column 2 of 3" in Layers (the row's name and the search's). */
function columnLabel(t: AdminTranslate, row: LayerRow): string {
  return t('builderEditor.layers.column', { number: String(row.columnNumber), count: String(row.count) })
}

/** B12: the "Order on phones" note above the list in Tablet / Mobile view. */
function OrderBanner({ device, order, onReset }: { device: OrderDevice; order: DeviceOrder | undefined; onReset: () => void }) {
  const t = useDesignT()
  const heading = t(`builderEditor.layers.heading.${device}`)
  const Icon = device === 'mobile' ? SmartphoneIcon : TabletIcon
  const own = ownDeviceOrder(order, device, DEVICE_ORDER_ROOT) !== null
  return (
    <section aria-label={heading} className="mx-3 mt-2 flex flex-col gap-1.5 rounded-lg border border-info/30 bg-info/8 p-2.5" data-testid="device-order-banner">
      <div className="flex items-center gap-1.5">
        <Icon className="size-4 shrink-0 text-info-soft-foreground" aria-hidden />
        <h3 className="text-sm font-medium">{heading}</h3>
        <OrderBadge device={device} order={order} containerId={DEVICE_ORDER_ROOT} />
      </div>
      <p className="text-xs text-muted-foreground">
        {t(`builderEditor.layers.banner.${device}`)}
      </p>
      {own && (
        <Button type="button" variant="outline" size="sm" className="self-start" onClick={onReset}>
          <RotateCcwIcon data-icon="inline-start" /> {t('builderEditor.layers.resetSections', { reset: resetLabel(t, order, device, DEVICE_ORDER_ROOT) })}
        </Button>
      )}
    </section>
  )
}

/** B22c: memoized — the editor drawing again (save status, panels) doesn't redraw Layers; its own store slices do. */
export const LayersPanel = memo(function LayersPanel({ indicator }: { indicator: LayerIndicator }) {
  const t = useT()
  const store = useEditorStoreApi()
  const content = useEditor((s) => s.content)
  const selection = useEditor((s) => s.selection)
  const device = useEditor((s) => s.device)
  const selectedIds = useSelectedIds()
  const errors = useEditor((s) => s.errors)
  const commands = useCommands()
  const allRows = useMemo(() => flattenLayers(content, device), [content, device])
  // B23b: collapsed rows (remembered per page for the session); selecting something inside opens them.
  const pageId = useEditor((s) => s.document.id)
  const [collapsedState, setCollapsedState] = useState(() => ({ pageId, ids: collapsedByPage.get(pageId) ?? NO_IDS }))
  const collapsed = collapsedState.pageId === pageId ? collapsedState.ids : (collapsedByPage.get(pageId) ?? NO_IDS)
  const setCollapsed = useCallback(
    (next: ReadonlySet<string>) => {
      collapsedByPage.set(pageId, next)
      setCollapsedState({ pageId, ids: next })
    },
    [pageId],
  )
  const [revealed, setRevealed] = useState<string | null | undefined>(undefined)
  if (revealed !== selection) {
    setRevealed(selection)
    const opened = new Set(collapsed)
    let row = selection ? allRows.find((r) => r.node.id === selection) : undefined
    while (row?.parentId) {
      opened.delete(row.parentId)
      const parentId: string = row.parentId
      row = allRows.find((r) => r.node.id === parentId)
    }
    if (opened.size !== collapsed.size) setCollapsed(opened)
  }
  const onToggle = useCallback(
    (id: string) => {
      const next = new Set(collapsed)
      if (!next.delete(id)) next.add(id)
      setCollapsed(next)
    },
    [collapsed, setCollapsed],
  )
  // B22c: "Find in Layers" — matches and their ancestors show, the rest are hidden.
  const { registry, globals, requestRename } = useEditorUi()
  const [query, setQuery] = useState('')
  const [cursor, setCursor] = useState(-1)
  const searchRef = useRef<HTMLInputElement>(null)
  const search = useMemo(() => searchLayers(allRows, query, (row) => `${nodeName(row.node, registry, globals)} ${row.kind === 'column' ? columnLabel(t, row) : autoName(row.node, registry, globals)}`), [allRows, query, registry, globals, t])
  // B23b: a section's only column has no row of its own (unless it keeps an own tablet / phone order); a search opens every row.
  const order = content.device_order
  const visible = useMemo(() => {
    const searched = search ? allRows.filter((row) => search.shown.has(row.node.id)) : allRows
    const skipColumn = (row: LayerRow) => row.count === 1 && ownDeviceOrder(order, 'tablet', row.node.id) === null && ownDeviceOrder(order, 'mobile', row.node.id) === null
    return visibleLayers(searched, search ? NO_IDS : collapsed, skipColumn)
  }, [allRows, search, collapsed, order])
  const rows = visible.rows
  const found = useMemo(() => new Set(search?.matches ?? []), [search])
  const treeRef = useRef<HTMLUListElement>(null)
  const ordering = isOrderDevice(device) ? device : null
  const [orderDrop, setOrderDrop] = useState<LayerIndicator>(null)
  const sensors = useSensors(useSensor(PointerSensor, ORDER_POINTER))

  // B23a: windowing. The selected row and the dragged row are always drawn (focus, Tab, drags).
  const windowed = rows.length >= WINDOW_FROM
  const experimentsUi = useExperimentsUi()
  const groupStarts = useMemo(() => (experimentsUi ? armGroupStarts(content) : NO_IDS), [experimentsUi, content])
  const offsets = useMemo(() => (windowed ? layerOffsets(rows, groupStarts) : null), [windowed, rows, groupStarts])
  const scrollRef = useRef<HTMLDivElement>(null)
  const [view, setView] = useState({ top: 0, height: 0 })
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!windowed || !el) return
    const read = () => setView((current) => (Math.abs(current.top - el.scrollTop) < VIEW_SLACK && current.height === el.clientHeight ? current : { top: el.scrollTop, height: el.clientHeight }))
    read()
    el.addEventListener('scroll', read, { passive: true })
    const resize = new ResizeObserver(read)
    resize.observe(el)
    return () => {
      el.removeEventListener('scroll', read)
      resize.disconnect()
    }
  }, [windowed])
  const [draggedId, setDraggedId] = useState<string | null>(null)
  useDndMonitor({
    onDragStart: ({ active }) => setDraggedId(draggedNodeId(active)),
    onDragEnd: () => setDraggedId(null),
    onDragCancel: () => setDraggedId(null),
  })

  const focusRow = (id: string) => {
    requestAnimationFrame(() => treeRef.current?.querySelector<HTMLButtonElement>(`[data-layer-id="${id}"]`)?.focus())
  }

  const selectRow = (id: string) => {
    store.getState().select(id)
    commands.reveal(id)
  }

  // B22c: the row callbacks stay the same functions (memoized rows); they read the rows shown now.
  const rowsRef = useRef(rows)
  useLayoutEffect(() => {
    rowsRef.current = rows
  })
  const onRowClick = useCallback(
    (id: string, event: MouseEvent) => {
      const state = store.getState()
      if (event.ctrlKey || event.metaKey) return state.toggleSelect(id)
      if (event.shiftKey) {
        const range = layerRange(rowsRef.current, state.selection, id)
        return range ? state.selectMany([...state.selectedIds, ...range], id) : state.selectRange(id)
      }
      state.select(id)
      commands.reveal(id)
    },
    [store, commands],
  )

  const resetOrder = useCallback(
    (containerId: string) => {
      if (!ordering) return
      store.getState().apply((c) => resetDeviceOrder(c, ordering, containerId))
    },
    [store, ordering],
  )

  const onKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    const target = event.target as HTMLElement
    // Keyboard dragging (on a handle) and the row menus handle their own keys.
    const focused = target.dataset.layerId
    if (!focused) return
    const state = store.getState()
    const index = rows.findIndex((row) => row.node.id === state.selection)
    const vertical = event.key === 'ArrowDown' || event.key === 'ArrowUp'
    const direction: -1 | 1 = event.key === 'ArrowDown' ? 1 : -1
    const horizontal = (event.key === 'ArrowRight' || event.key === 'ArrowLeft') && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey
    if (horizontal) {
      // B23b: → opens a collapsed row, ← closes an open one or goes to the row it is in.
      event.preventDefault()
      event.stopPropagation()
      const info = visible.info.get(focused)
      if (!info) return
      if (info.expandable && info.expanded !== (event.key === 'ArrowRight')) return onToggle(focused)
      if (event.key === 'ArrowLeft' && info.level > 1) {
        const at = rows.findIndex((r) => r.node.id === focused)
        for (let i = at - 1; i >= 0; i--) {
          if (visible.info.get(rows[i]!.node.id)!.level < info.level) {
            selectRow(rows[i]!.node.id)
            focusRow(rows[i]!.node.id)
            break
          }
        }
      }
    } else if (vertical && event.altKey) {
      // Move the focused item (or the selected items it belongs to) one place.
      event.preventDefault()
      event.stopPropagation()
      const row = rows.find((r) => r.node.id === focused)
      if (!row || (ordering && (row.kind === 'column' || !row.containerId))) return
      if (row.kind === 'column') {
        commands.step(focused, direction)
        return focusRow(focused)
      }
      const ids = state.selectedIds.includes(focused) && state.selectedIds.length > 1 ? state.selectedIds : [focused]
      if (ids.length > 1) commands.stepMany(ids, direction)
      else commands.step(focused, direction)
      focusRow(focused)
    } else if (vertical) {
      event.preventDefault()
      event.stopPropagation()
      const next = rows[Math.max(0, Math.min(rows.length - 1, index + direction))] ?? rows[0]
      if (!next) return
      if (event.shiftKey && state.selection) {
        // Extend over siblings (others: just add).
        const range = layerRange(rows, state.selection, next.node.id)
        if (range) state.selectMany([...state.selectedIds, next.node.id], next.node.id)
        else state.selectRange(next.node.id)
      } else selectRow(next.node.id)
      focusRow(next.node.id)
    } else if (event.key === ' ' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault()
      event.stopPropagation()
      state.toggleSelect(focused)
    } else if (event.key === 'Escape' && state.selectedIds.length > 1) {
      event.preventDefault()
      event.stopPropagation()
      state.clearSelection()
    } else if ((event.key === 'Delete' || event.key === 'Backspace') && state.selection) {
      event.preventDefault()
      event.stopPropagation()
      if (state.selectedIds.length > 1) return commands.requestDeleteMany(state.selectedIds)
      const row = rows[index]
      if (row) commands.requestDelete(state.selection)
    } else if (event.key === 'F2' && requestRename) {
      event.preventDefault()
      event.stopPropagation()
      const node = rows.find((r) => r.node.id === focused)?.node
      if (node && canMark(node) && !commands.held([focused])) requestRename(focused)
    }
  }

  /* B12: "Order on phones" drag (its own drag context: drops change the device's order only). */
  const spotOf = (event: DragMoveEvent | DragEndEvent) => {
    const dragged = (event.active.data.current as { dragged?: Dragged | null } | undefined)?.dragged
    const overId = (event.over?.data.current as { nodeId?: string } | undefined)?.nodeId
    if (!dragged || dragged.kind !== 'node' || !overId || !event.over) return null
    const start = event.activatorEvent as PointerEvent | null
    const y = (start && 'clientY' in start ? start.clientY : 0) + event.delta.y
    const rect = event.over.rect
    // Every row (a search hides some): the place is in the whole container.
    return layerDropSpot(allRows, dragged.id, overId, y < rect.top + rect.height / 2)
  }
  const onOrderMove = (event: DragMoveEvent) => {
    const spot = spotOf(event)
    const next: LayerIndicator = spot ? { rowId: spot.indicatorRowId, position: spot.position } : null
    setOrderDrop((current) => (current?.rowId === next?.rowId && current?.position === next?.position ? current : next))
  }
  const onOrderEnd = (event: DragEndEvent) => {
    setOrderDrop(null)
    setDraggedId(null)
    const spot = spotOf(event)
    const dragged = (event.active.data.current as { dragged?: Dragged | null } | undefined)?.dragged
    if (!spot || !ordering || !dragged || dragged.kind !== 'node') return
    const id = dragged.id
    store.getState().apply((c) => placeInDeviceOrder(c, ordering, spot.containerId, id, spot.index), { select: id })
  }

  if (allRows.length === 0) {
    return (
      <div className="p-3">
        <EmptyState title={t('builderEditor.layers.empty')} />
      </div>
    )
  }

  /* B22c: the search box — Enter selects the next match (Shift+Enter the one before), Esc clears. */
  const onSearchKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape' && query) {
      event.preventDefault()
      event.stopPropagation()
      setQuery('')
      setCursor(-1)
    } else if (event.key === 'Enter' && search && search.matches.length > 0) {
      event.preventDefault()
      const n = search.matches.length
      const next = event.shiftKey ? (cursor <= 0 ? n - 1 : cursor - 1) : (cursor + 1) % n
      setCursor(next)
      selectRow(search.matches[next]!)
    }
  }
  // Ctrl/Cmd+F while the panel has the focus (not in a text field) goes to the search box.
  const onPanelKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== 'f') return
    const target = event.target as HTMLElement
    if (target.isContentEditable || target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return
    event.preventDefault()
    searchRef.current?.focus()
    searchRef.current?.select()
  }
  const searchBox = (
    <div className="mx-3 mt-2 flex flex-col gap-1">
      <div className="relative">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input
          ref={searchRef}
          type="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setCursor(-1)
          }}
          onKeyDown={onSearchKey}
          placeholder={t('builderEditor.layers.search', { mod: IS_MAC ? '⌘' : 'Ctrl' })}
          aria-label={t('builderEditor.layers.searchLabel')}
          aria-keyshortcuts={IS_MAC ? 'Meta+F' : 'Control+F'}
          aria-describedby="layers-search-count"
          className="h-8 pl-7 text-sm"
          data-testid="layers-search"
        />
      </div>
      <p id="layers-search-count" role="status" aria-live="polite" className={cn('text-xs text-muted-foreground', !search && 'sr-only')}>
        {search ? (search.matches.length === 0 ? t('builderEditor.layers.searchNone') : cursor >= 0 ? t('builderEditor.layers.searchAt', { count: search.matches.length, position: cursor + 1 }) : t('builderEditor.layers.searchNext', { count: search.matches.length })) : ''}
      </p>
    </div>
  )

  // The first row is reachable with Tab when nothing is selected.
  const tabStop = rows.some((row) => row.node.id === selection) ? selection : rows[0]?.node.id
  // B23b: a drop line on a row that is not shown (collapsed, or a section's only column) goes on its nearest shown ancestor.
  const rawIndicator = ordering ? orderDrop : indicator
  let shownIndicator = rawIndicator
  if (rawIndicator && !visible.info.has(rawIndicator.rowId)) {
    let row = allRows.find((r) => r.node.id === rawIndicator.rowId)
    while (row && !visible.info.has(row.node.id)) {
      const parentId = row.parentId
      row = parentId ? allRows.find((r) => r.node.id === parentId) : undefined
    }
    shownIndicator = row ? { rowId: row.node.id, position: rawIndicator.position } : null
  }
  const selectedSet = new Set(selectedIds)
  // U3: the rows in a locked item: a row's parent comes before it in the list.
  const heldSet = new Set<string>()
  for (const row of allRows) if (isLocked(row.node) || (row.parentId && heldSet.has(row.parentId))) heldSet.add(row.node.id)

  const item = (row: LayerRow) => (
    <LayerItem
      key={row.node.id}
      row={row}
      selected={selectedSet.has(row.node.id) || row.node.id === selection}
      group={selectedIds.length > 1 && selectedSet.has(row.node.id) ? selectedIds : null}
      held={heldSet.has(row.node.id)}
      tabbable={row.node.id === tabStop}
      hasErrors={(errors[row.node.id]?.length ?? 0) > 0}
      indicator={shownIndicator?.rowId === row.node.id ? shownIndicator.position : null}
      ordering={ordering}
      device={device}
      order={content.device_order}
      onSelectRow={onRowClick}
      onResetOrder={resetOrder}
      info={visible.info.get(row.node.id)!}
      onToggle={onToggle}
      found={found.has(row.node.id)}
    />
  )

  // The rows drawn: all, or the window plus the pinned rows, with spacers keeping the list's height.
  let drawn: ReactNode = rows.map(item)
  if (offsets) {
    const range = layerWindow(offsets, Math.max(0, view.top - LIST_PADDING), view.height || FALLBACK_VIEW_HEIGHT, OVERSCAN)
    const indexes: number[] = []
    for (const id of new Set([tabStop, selection, draggedId])) {
      const index = id ? rows.findIndex((row) => row.node.id === id) : -1
      if (index >= 0 && (index < range.start || index >= range.end)) indexes.push(index)
    }
    for (let i = range.start; i < range.end; i += 1) indexes.push(i)
    indexes.sort((a, b) => a - b)
    const parts: ReactNode[] = []
    let next = 0
    for (const index of indexes) {
      if (offsets[index]! > offsets[next]!) parts.push(<li key={`gap-${next}`} role="none" aria-hidden style={{ height: offsets[index]! - offsets[next]! }} />)
      parts.push(item(rows[index]!))
      next = index + 1
    }
    if (offsets[rows.length]! > offsets[next]!) parts.push(<li key={`gap-${next}`} role="none" aria-hidden style={{ height: offsets[rows.length]! - offsets[next]! }} />)
    drawn = parts
  }

  const tree = (
    // R25 (G34): a press and drag that misses a row's grip selects no words across the rows.
    <ul ref={treeRef} role="tree" aria-label={ordering ? t(`builderEditor.layers.treeOrdering.${ordering}`) : t('builderEditor.layers.tree')} aria-multiselectable="true" className="flex flex-col select-none" onKeyDown={onKeyDown}>
      {drawn}
    </ul>
  )

  let body: ReactNode = tree
  if (ordering) {
    body = (
      <DndContext
        sensors={sensors}
        collisionDetection={pointerWithin}
        onDragStart={({ active }) => setDraggedId(draggedNodeId(active))}
        onDragMove={onOrderMove}
        onDragEnd={onOrderEnd}
        onDragCancel={() => {
          setOrderDrop(null)
          setDraggedId(null)
        }}
      >
        {tree}
      </DndContext>
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col" onKeyDown={onPanelKey}>
      {searchBox}
      {ordering && <OrderBanner device={ordering} order={content.device_order} onReset={() => resetOrder(DEVICE_ORDER_ROOT)} />}
      {!ordering && (ownDeviceOrder(content.device_order, 'tablet', DEVICE_ORDER_ROOT) || ownDeviceOrder(content.device_order, 'mobile', DEVICE_ORDER_ROOT)) && (
        <p className="mx-3 mt-2 flex items-center gap-1.5 text-xs text-muted-foreground" data-testid="device-order-note">
          <OrderBadge device={device} order={content.device_order} containerId={DEVICE_ORDER_ROOT} /> {t('builderEditor.layers.otherOrder')}
        </p>
      )}
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-2 py-2" data-testid="layers-scroll">
        {body}
      </div>
    </div>
  )
})
