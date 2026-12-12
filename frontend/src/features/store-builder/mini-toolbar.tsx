import { useRef, useState, type ReactNode } from 'react'
import { useDraggable } from '@dnd-kit/core'
import { BUILDER_LIMITS } from '@/storefront/builder/registry'
import { ArrowDownIcon, ArrowUpIcon, ArrowUpLeftIcon, BookmarkPlusIcon, ChartGanttIcon, ClipboardCopyIcon, CopyIcon, EllipsisIcon, EyeIcon, EyeOffIcon, GlobeIcon, GripVerticalIcon, ImageUpIcon, LayoutDashboardIcon, PaintbrushIcon, PaintBucketIcon, PencilIcon, PlusIcon, RowsIcon, SquareDashedIcon, TypeIcon, Trash2Icon, XIcon } from 'lucide-react'
import { toast } from 'sonner'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { useT } from '@/i18n/use-i18n'
import { cn } from '@/lib/utils'
import type { Element, Section } from '@/storefront/builder/types'
import { ShowOnMenuItems, ShowUntilPanel } from './easy/show-on'
import { nodeLabel, nodeName, useCommands, useEditorUi } from './commands'
import type { Dragged } from './drop-targets'
import { globalRefOf } from './global-sections'
import { NodeClipboardItems } from './clipboard-menu'
import { firstInlineField } from './inline-edit'
import { QuickBar, type QuickTheme } from './quick-bar'
import { QUICK_TEXT_TYPES, setNodeStyleValue } from './quick-style'
import { BREAKPOINT } from './inspector/style-model'
import { canMoveInDeviceOrder } from './device-order-edit'
import { canMoveGroup, canWrapInInnerRow, canWrapInSection, deletableNodes, groupHides, moveLabels } from './group-ops'
import { notSiblingsReason, siblingGroup } from './selection'
import { useEditor, useEditorStoreApi, useSelectedIds } from './store'
import { findNode, setNode } from './tree'
import { dropTargetOf } from './media-upload'
import { useMotionUi } from './timeline/motion-ui'
import { useLayoutUi } from './building/layout-ui'
import { hasLayoutVariants } from './building/layout-variants'

/** B23b: the mini toolbar's buttons, on the builder accent (24 px+ targets, one focus ring). */
export const MINI_BUTTON = 'flex size-7 shrink-0 items-center justify-center rounded-md text-builder-accent-foreground outline-none hover:bg-builder-accent-foreground/15 focus-visible:ring-3 focus-visible:ring-builder-accent-foreground/60 disabled:opacity-40 aria-disabled:opacity-40 aria-pressed:bg-builder-accent-foreground/25 [&_svg]:size-3.5'
const BAR = 'flex items-center gap-0.5 rounded-lg bg-builder-accent p-0.5 text-builder-accent-foreground shadow-lg'

/** `reason`: why it can't be used now — the button stays focusable, says why and shows the reason when pressed. */
function ToolButton({ label, onClick, disabled, reason, children }: { label: string; onClick: () => void; disabled?: boolean; reason?: string | null; children: ReactNode }) {
  const t = useT()
  return (
    <button
      type="button"
      aria-label={reason ? t('builderEditor.tool.unavailable', { label, reason }) : label}
      title={reason ? t('builderEditor.tool.title', { label, reason }) : label}
      disabled={disabled}
      aria-disabled={reason ? true : undefined}
      onClick={() => (reason ? toast.info(reason) : onClick())}
      className={MINI_BUTTON}
    >
      {children}
    </button>
  )
}

/** The floating toolbar of the selected node on the canvas (B12: of the selected group when several are selected). */
export function MiniToolbar(props: { theme?: QuickTheme; onEditText?: (id: string) => void; onReplacePicture?: (id: string) => void } = {}) {
  const selectedIds = useSelectedIds()
  return selectedIds.length > 1 ? <GroupToolbar ids={selectedIds} /> : <SingleToolbar {...props} />
}

function SingleToolbar({ theme, onEditText, onReplacePicture }: { theme?: QuickTheme; onEditText?: (id: string) => void; onReplacePicture?: (id: string) => void }) {
  const t = useT()
  const store = useEditorStoreApi()
  const selection = useEditor((s) => s.selection)
  const content = useEditor((s) => s.content)
  const device = useEditor((s) => s.device)
  const { registry, globals } = useEditorUi()
  const commands = useCommands()
  const motionUi = useMotionUi()
  const layoutUi = useLayoutUi()
  const info = findNode(content, selection)
  const dragged: Dragged | null = info && info.kind !== 'column' ? { kind: 'node', id: info.node.id, type: info.node.type } : null
  const { attributes, listeners, setNodeRef } = useDraggable({ id: `canvas-drag:${selection ?? ''}`, data: { dragged }, disabled: dragged === null })
  // B24c: "Show until…" opens a small panel under the bar (the menu's focus return is skipped for it).
  const [untilFor, setUntilFor] = useState<string | null>(null)
  const openingUntil = useRef(false)
  if (!info) return null
  const id = info.node.id
  const hidden = (info.node as { hidden?: boolean }).hidden === true
  const label = nodeLabel(info.node, registry)
  const siblings = info.kind === 'section' ? content.sections.length : info.kind === 'element' ? ((findNode(content, info.parentId)?.node as { elements?: unknown[] } | undefined)?.elements?.length ?? 1) : 1
  const parentLabel = info.parentId ? nodeLabel(findNode(content, info.parentId)!.node as Section, registry).toLowerCase() : null
  const name = nodeName(info.node, registry, globals)
  const ref = globalRefOf(info.node)
  const moves = moveLabels(content, device, [id])
  const canUp = moves.deviceOnly ? canMoveInDeviceOrder(content, device, id, -1) : info.index > 0
  const canDown = moves.deviceOnly ? canMoveInDeviceOrder(content, device, id, 1) : info.index < siblings - 1

  const timeline = info.kind === 'section' && !ref ? motionUi : null
  const layouts = info.kind === 'section' && !ref && hasLayoutVariants(info.node as Section) ? layoutUi : null
  const saveTemplate = info.kind === 'section' ? commands.requestSaveTemplate : undefined
  const shown = info.kind !== 'column' ? (info.node as Section | Element) : null
  // A column: add one after it or delete it (with everything in it) right from the bar.
  const columnRow = info.kind === 'column' && info.parentId ? ((findNode(content, info.parentId)?.node ?? null) as { id: string; columns: unknown[] } | null) : null
  const changeShown = (next: Section | Element, coalesceKey?: string) => store.getState().apply((c) => setNode(c, next), { coalesceKey })

  // B23b: at most six inline actions (drag, edit / replace, up, down, duplicate, delete); the rest are under ⋯.
  return (
    <Popover open={shown !== null && untilFor === id} onOpenChange={(open) => setUntilFor(open ? id : null)}>
    <PopoverAnchor asChild>
    <div role="group" aria-label={t('builderEditor.mini.actions', { label })} data-testid="mini-toolbar" className={BAR}>
      {dragged && (
        <button
          ref={setNodeRef}
          type="button"
          {...attributes}
          {...listeners}
          aria-label={t('builderEditor.layers.drag', { name: label })}
          title={t('builderEditor.layers.dragTitle')}
          className={cn(MINI_BUTTON, 'cursor-grab active:cursor-grabbing')}
        >
          <GripVerticalIcon aria-hidden />
        </button>
      )}
      <span className="max-w-28 truncate px-1.5 text-xs font-medium whitespace-nowrap" title={name}>{name}</span>
      {onEditText && info.kind === 'element' && firstInlineField(content, id) !== null && (
        <ToolButton label={t('builderEditor.mini.editText')} onClick={() => onEditText(id)}>
          <TypeIcon aria-hidden />
        </ToolButton>
      )}
      {onReplacePicture && dropTargetOf(info.node, BREAKPOINT[device]) && (
        <ToolButton label={info.node.type === 'image' ? t('builderEditor.picture.replaceTitle') : t('builderEditor.picture.replaceBackground')} onClick={() => onReplacePicture(id)}>
          <ImageUpIcon aria-hidden />
        </ToolButton>
      )}
      {ref && commands.openGlobal && (
        <ToolButton label={t('builderEditor.clip.editGlobal')} onClick={() => commands.openGlobal?.(ref.ref)}>
          <PencilIcon aria-hidden />
        </ToolButton>
      )}
      {columnRow && (
        <>
          <ToolButton
            label={t('builderEditor.mini.addColumn')}
            reason={columnRow.columns.length >= BUILDER_LIMITS.columnsPerRow ? t('builderEditor.mini.columnsFull', { max: BUILDER_LIMITS.columnsPerRow }) : null}
            onClick={() => commands.addColumn(columnRow.id, id)}
          >
            <PlusIcon aria-hidden />
          </ToolButton>
          <ToolButton
            label={t('builderEditor.mini.deleteColumn')}
            reason={columnRow.columns.length <= 1 ? t('builderEditor.mini.lastColumn') : null}
            onClick={() => commands.requestDelete(id)}
          >
            <Trash2Icon aria-hidden />
          </ToolButton>
        </>
      )}
      {info.kind !== 'column' && (
        <>
          <ToolButton label={moves.up} disabled={!canUp} onClick={() => commands.step(id, -1)}>
            <ArrowUpIcon aria-hidden />
          </ToolButton>
          <ToolButton label={moves.down} disabled={!canDown} onClick={() => commands.step(id, 1)}>
            <ArrowDownIcon aria-hidden />
          </ToolButton>
          <ToolButton label={t('builderEditor.layers.duplicate')} onClick={() => commands.duplicate(id)}>
            <CopyIcon aria-hidden />
          </ToolButton>
          <ToolButton label={t('builderEditor.delete.delete')} onClick={() => commands.requestDelete(id)}>
            <Trash2Icon aria-hidden />
          </ToolButton>
        </>
      )}
      {QUICK_TEXT_TYPES.has(info.node.type) && (
        <QuickBar
          node={info.node}
          device={device}
          theme={theme}
          onApply={(path, value) => store.getState().apply((c) => setNodeStyleValue(c, id, BREAKPOINT[device], path, value), { coalesceKey: `quick:${id}:${path.join('.')}` })}
        />
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" aria-label={t('builderEditor.layers.moreFor', { name })} title={t('builderEditor.layers.more')} className={MINI_BUTTON}>
            <EllipsisIcon aria-hidden />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          className="max-w-72"
          onCloseAutoFocus={(event) => {
            if (!openingUntil.current) return
            openingUntil.current = false
            event.preventDefault()
          }}
        >
          {info.kind !== 'column' && (
            <>
              {/* B18: the section's motion timeline. */}
              {timeline && (
                <DropdownMenuItem onSelect={() => timeline.openTimeline(id)}>
                  <ChartGanttIcon /> {t('builderEditor.mini.timeline')}
                </DropdownMenuItem>
              )}
              {/* B21: other arrangements of the same content. */}
              {layouts && (
                <DropdownMenuItem onSelect={() => layouts.openLayouts(id)}>
                  <LayoutDashboardIcon /> {t('builderEditor.mini.layouts')}
                </DropdownMenuItem>
              )}
              {saveTemplate && (
                <DropdownMenuItem onSelect={() => saveTemplate(id)}>
                  <BookmarkPlusIcon /> {t('builderEditor.layers.saveTemplate')}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onSelect={() => commands.toggleHidden(id)}>
                {hidden ? <EyeIcon /> : <EyeOffIcon />} {hidden ? t('builderEditor.mini.show') : t('builderEditor.mini.hide')}
              </DropdownMenuItem>
            </>
          )}
          {shown && (
            <>
              <DropdownMenuSeparator />
              <ShowOnMenuItems
                node={shown}
                onChange={(next) => changeShown(next)}
                onOpenUntil={() => {
                  openingUntil.current = true
                  setUntilFor(id)
                }}
              />
            </>
          )}
          {parentLabel && (
            <DropdownMenuItem onSelect={() => commands.selectParent(id)}>
              <ArrowUpLeftIcon /> {t('builderEditor.mini.selectParent', { parent: parentLabel })}
            </DropdownMenuItem>
          )}
          {(info.kind !== 'column' || parentLabel) && <DropdownMenuSeparator />}
          <NodeClipboardItems id={id} kind={info.kind} />
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
    </PopoverAnchor>
    {shown && (
      <PopoverContent align="end" className="w-72">
        <ShowUntilPanel node={shown} onChange={changeShown} onDone={() => setUntilFor(null)} />
      </PopoverContent>
    )}
    </Popover>
  )
}

/** B12: the toolbar of several selected items ("3 selected"): group actions, each one undo step. */
function GroupToolbar({ ids }: { ids: string[] }) {
  const t = useT()
  const store = useEditorStoreApi()
  const content = useEditor((s) => s.content)
  const device = useEditor((s) => s.device)
  const { single = false } = useEditorUi()
  const commands = useCommands()
  const count = ids.length
  const group = siblingGroup(content, ids)
  const moves = moveLabels(content, device, ids)
  const atTop = t('builderEditor.group.atTop')
  const atBottom = t('builderEditor.group.atBottom')
  const moveReason = (direction: -1 | 1) => {
    if (!moves.deviceOnly) return canMoveGroup(content, ids, direction)
    if (!group) return notSiblingsReason()
    return canMoveInDeviceOrder(content, device, ids, direction) ? null : direction === -1 ? atTop : atBottom
  }
  const upReason = moveReason(-1)
  const downReason = moveReason(1)
  const atEnd = (reason: string | null) => reason === atTop || reason === atBottom
  const siblingReason = group && group.kind !== 'column' ? null : group ? t('builderEditor.group.dupColumns') : t('builderEditor.group.dupNotSiblings')
  const deletable = deletableNodes(content, ids).length
  const hides = groupHides(content, ids)
  const innerReason = canWrapInInnerRow(content, ids)
  const sectionReason = canWrapInSection(content, ids, single)
  const canPasteStyle = commands.canPasteStyleToMany(ids)
  const primary = store.getState().selection

  return (
    <div role="group" aria-label={t('builderEditor.groupbar.label', { count })} data-testid="group-toolbar" className={BAR}>
      <span className="px-1.5 text-xs font-medium whitespace-nowrap" data-testid="selected-count" aria-live="polite">
        {t('builderEditor.groupbar.selected', { count })}
      </span>
      <ToolButton label={moves.up} disabled={atEnd(upReason)} reason={atEnd(upReason) ? null : upReason} onClick={() => commands.stepMany(ids, -1)}>
        <ArrowUpIcon aria-hidden />
      </ToolButton>
      <ToolButton label={moves.down} disabled={atEnd(downReason)} reason={atEnd(downReason) ? null : downReason} onClick={() => commands.stepMany(ids, 1)}>
        <ArrowDownIcon aria-hidden />
      </ToolButton>
      <ToolButton label={t('builderEditor.groupbar.duplicateAll')} reason={siblingReason} onClick={() => commands.duplicateMany(ids)}>
        <CopyIcon aria-hidden />
      </ToolButton>
      <ToolButton label={t('builderEditor.groupbar.copyAll')} onClick={() => commands.copyMany(ids)}>
        <ClipboardCopyIcon aria-hidden />
      </ToolButton>
      <ToolButton label={hides ? t('builderEditor.groupbar.hideAll') : t('builderEditor.groupbar.showAll')} onClick={() => commands.toggleHiddenMany(ids)}>
        {hides ? <EyeOffIcon aria-hidden /> : <EyeIcon aria-hidden />}
      </ToolButton>
      <ToolButton label={t('builderEditor.groupbar.deleteAll', { count: deletable })} reason={deletable === 0 ? t('builderEditor.groupbar.deleteColumns') : null} onClick={() => commands.requestDeleteMany(ids)}>
        <Trash2Icon aria-hidden />
      </ToolButton>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={t('builderEditor.groupbar.moreFor', { count })}
            title={t('builderEditor.layers.more')}
            className={MINI_BUTTON}
          >
            <EllipsisIcon aria-hidden />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="max-w-72">
          <DropdownMenuItem disabled={!primary} onSelect={() => primary && commands.copyStyleOf(primary)}>
            <PaintbrushIcon /> {t('builderEditor.groupbar.copyStyleLast')}
          </DropdownMenuItem>
          <DropdownMenuItem disabled={!canPasteStyle} onSelect={() => commands.pasteStyleToMany(ids)}>
            <PaintBucketIcon /> {t('builderEditor.groupbar.pasteStyleAll')}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem disabled={innerReason !== null} onSelect={() => commands.wrapInInnerRow(ids)}>
            <RowsIcon />
            <span className="flex flex-col">
              {t('builderEditor.groupbar.wrapRow')}
              {innerReason && <span className="text-xs text-muted-foreground">{innerReason}</span>}
            </span>
          </DropdownMenuItem>
          <DropdownMenuItem disabled={sectionReason !== null} onSelect={() => commands.wrapInSection(ids)}>
            <SquareDashedIcon />
            <span className="flex flex-col">
              {t('builderEditor.groupbar.wrapSection')}
              {sectionReason && <span className="text-xs text-muted-foreground">{sectionReason}</span>}
            </span>
          </DropdownMenuItem>
          {commands.requestMakeGlobal && (
            <DropdownMenuItem disabled>
              <GlobeIcon />
              <span className="flex flex-col">
                {t('builderEditor.clip.makeGlobal')}
                <span className="text-xs text-muted-foreground">{t('builderEditor.groupbar.oneSection')}</span>
              </span>
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => store.getState().clearSelection()}>
            <XIcon /> {t('builderEditor.groupbar.clear')}
            <span className="ml-auto text-xs text-muted-foreground">Esc</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
