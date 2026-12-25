import { useLayoutEffect, useRef, useState } from 'react'
import { ArrowDownIcon, ArrowUpIcon, ArrowUpLeftIcon, BookmarkPlusIcon, ChartGanttIcon, CopyIcon, EyeIcon, EyeOffIcon, ImageUpIcon, LayoutDashboardIcon, PlusIcon, Trash2Icon, TypeIcon } from 'lucide-react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuShortcut, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { useT } from '@/i18n/use-i18n'
import { BUILDER_LIMITS } from '@/storefront/builder/registry'
import type { Element, Section } from '@/storefront/builder/types'
import { ShowOnMenuItems, ShowUntilPanel } from './easy/show-on'
import { nodeLabel, nodeName, useCommands, useEditorUi } from './commands'
import { globalRefOf } from './global-sections'
import { NodeClipboardItems } from './clipboard-menu'
import { firstInlineField } from './inline-edit'
import { BREAKPOINT, viewOf } from './inspector/style-model'
import { canStepOwnField } from './checkout-fields-edit'
import { canMoveInDeviceOrder } from './device-order-edit'
import { moveLabels } from './group-ops'
import { GroupMenuItems } from './group-menu'
import { MarkMenuItems } from './item-mark-ui'
import { useEditor, useEditorStoreApi } from './store'
import { APP_PART_TYPE } from '@/storefront/builder/app/app-parts'
import { findNode, setNode } from './tree'
import { dropTargetOf } from './media-upload'
import { useMotionUi } from './timeline/motion-ui'
import { useLayoutUi } from './building/layout-ui'
import { hasLayoutVariants } from './building/layout-variants'
import type { MenuPoint } from './node-menu-context'

const MOD = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+'

type NodeMenuItemsProps = {
  id: string
  /**
   * PB3: the right-click menu — also the actions the mini toolbar shows as buttons (edit text,
   * replace picture, move, duplicate, add / delete column, delete). Without it: the toolbar's ⋯ items.
   */
  full?: boolean
  onEditText?: (id: string) => void
  onReplacePicture?: (id: string) => void
  /** "Show until…" picked: the caller opens ShowUntilPanel. */
  onOpenUntil: () => void
}

/** A node's actions menu items (inside a DropdownMenuContent): the mini toolbar's ⋯ menu and the right-click menu. */
export function NodeMenuItems({ id, full = false, onEditText, onReplacePicture, onOpenUntil }: NodeMenuItemsProps) {
  const t = useT()
  const store = useEditorStoreApi()
  const content = useEditor((s) => s.content)
  const { registry } = useEditorUi()
  const commands = useCommands()
  const motionUi = useMotionUi()
  const layoutUi = useLayoutUi()
  const info = findNode(content, id)
  if (!info) return null
  const hidden = (info.node as { hidden?: boolean }).hidden === true
  const ref = globalRefOf(info.node)
  const parentLabel = info.parentId ? nodeLabel(findNode(content, info.parentId)!.node as Section, registry).toLowerCase() : null
  const timeline = info.kind === 'section' && !ref ? motionUi : null
  const layouts = info.kind === 'section' && !ref && hasLayoutVariants(info.node as Section) ? layoutUi : null
  const saveTemplate = info.kind === 'section' ? commands.requestSaveTemplate : undefined
  const shown = info.kind !== 'column' ? (info.node as Section | Element) : null
  const changeShown = (next: Section | Element) => store.getState().apply((c) => setNode(c, next))

  return (
    <>
      {full && <FullTopItems id={id} onEditText={onEditText} onReplacePicture={onReplacePicture} />}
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
          <ShowOnMenuItems node={shown} onChange={changeShown} onOpenUntil={onOpenUntil} />
        </>
      )}
      {parentLabel && (
        <DropdownMenuItem onSelect={() => commands.selectParent(id)}>
          <ArrowUpLeftIcon /> {t('builderEditor.mini.selectParent', { parent: parentLabel })}
        </DropdownMenuItem>
      )}
      <MarkMenuItems id={id} />
      {(info.kind !== 'column' || parentLabel) && <DropdownMenuSeparator />}
      <NodeClipboardItems id={id} kind={info.kind} />
      {full && <DeleteItem id={id} />}
    </>
  )
}

/** PB3: the right-click menu's first part — what the mini toolbar has as buttons. */
function FullTopItems({ id, onEditText, onReplacePicture }: { id: string; onEditText?: (id: string) => void; onReplacePicture?: (id: string) => void }) {
  const t = useT()
  const content = useEditor((s) => s.content)
  const device = useEditor((s) => s.device)
  const view = useEditor(viewOf)
  const commands = useCommands()
  const info = findNode(content, id)
  if (!info) return null
  const editText = onEditText && info.kind === 'element' && firstInlineField(content, id) !== null
  const replace = onReplacePicture && dropTargetOf(info.node, BREAKPOINT[view])
  const columnRow = info.kind === 'column' && info.parentId ? ((findNode(content, info.parentId)?.node ?? null) as { id: string; columns: unknown[] } | null) : null
  const siblings = info.kind === 'section' ? content.sections.length : info.kind === 'element' ? ((findNode(content, info.parentId)?.node as { elements?: unknown[] } | undefined)?.elements?.length ?? 1) : 1
  const moves = moveLabels(content, device, [id])
  // CB4: an own input in a checkout box moves among the box's fields.
  const canUp = canStepOwnField(content, id, -1) ?? (moves.deviceOnly ? canMoveInDeviceOrder(content, device, id, -1) : info.index > 0)
  const canDown = canStepOwnField(content, id, 1) ?? (moves.deviceOnly ? canMoveInDeviceOrder(content, device, id, 1) : info.index < siblings - 1)

  return (
    <>
      {editText && (
        <DropdownMenuItem onSelect={() => onEditText(id)}>
          <TypeIcon /> {t('builderEditor.mini.editText')}
        </DropdownMenuItem>
      )}
      {replace && (
        <DropdownMenuItem onSelect={() => onReplacePicture(id)}>
          <ImageUpIcon /> {info.node.type === 'image' ? t('builderEditor.picture.replaceTitle') : t('builderEditor.picture.replaceBackground')}
        </DropdownMenuItem>
      )}
      {(editText || replace) && <DropdownMenuSeparator />}
      {columnRow ? (
        <>
          <DropdownMenuItem disabled={info.index === 0} onSelect={() => commands.step(id, -1)}>
            <ArrowUpIcon /> {t('builderEditor.layers.columnEarlier')}
          </DropdownMenuItem>
          <DropdownMenuItem disabled={info.index >= columnRow.columns.length - 1} onSelect={() => commands.step(id, 1)}>
            <ArrowDownIcon /> {t('builderEditor.layers.columnLater')}
          </DropdownMenuItem>
          <DropdownMenuItem disabled={columnRow.columns.length >= BUILDER_LIMITS.columnsPerRow} onSelect={() => commands.addColumn(columnRow.id, id)}>
            <PlusIcon /> {t('builderEditor.mini.addColumn')}
          </DropdownMenuItem>
        </>
      ) : (
        <>
          <DropdownMenuItem disabled={!canUp} onSelect={() => commands.step(id, -1)}>
            <ArrowUpIcon /> {moves.up}
          </DropdownMenuItem>
          <DropdownMenuItem disabled={!canDown} onSelect={() => commands.step(id, 1)}>
            <ArrowDownIcon /> {moves.down}
          </DropdownMenuItem>
          {info.node.type !== APP_PART_TYPE && (
            <DropdownMenuItem onSelect={() => commands.duplicate(id)}>
              <CopyIcon /> {t('builderEditor.layers.duplicate')}
              <DropdownMenuShortcut>{MOD}D</DropdownMenuShortcut>
            </DropdownMenuItem>
          )}
        </>
      )}
      <DropdownMenuSeparator />
    </>
  )
}

/** PB3: the right-click menu's last item (asks first, like the Delete key). */
function DeleteItem({ id }: { id: string }) {
  const t = useT()
  const content = useEditor((s) => s.content)
  const commands = useCommands()
  const info = findNode(content, id)
  if (!info) return null
  const lastColumn = info.kind === 'column' && ((findNode(content, info.parentId)?.node as { columns?: unknown[] } | undefined)?.columns?.length ?? 1) <= 1
  return (
    <>
      <DropdownMenuSeparator />
      <DropdownMenuItem variant="destructive" disabled={lastColumn} onSelect={() => commands.requestDelete(id)}>
        <Trash2Icon /> {info.kind === 'column' ? t('builderEditor.mini.deleteColumn') : t('builderEditor.delete.delete')}
        <DropdownMenuShortcut>Del</DropdownMenuShortcut>
      </DropdownMenuItem>
    </>
  )
}

export type NodeMenuState = {
  id: string
  /** PB9: right-clicked inside a selection of several items — the menu acts on all of them. */
  ids?: string[]
  /** Focused when it opened: gets the focus back. */
  returnTo?: HTMLElement | null
} & MenuPoint

/**
 * PB3: the right-click menu of a canvas node or a Layers row, opened at the pointer (or, from the
 * keyboard, at the node). Focus goes back where it was when the menu closes without opening anything.
 */
export function NodeContextMenu({ menu, onClose, onEditText, onReplacePicture }: { menu: NodeMenuState | null; onClose: () => void; onEditText?: (id: string) => void; onReplacePicture?: (id: string) => void }) {
  const t = useT()
  const store = useEditorStoreApi()
  const content = useEditor((s) => s.content)
  const { registry, globals } = useEditorUi()
  // "Show until…" opens its panel at the same point after the menu closes.
  const [until, setUntil] = useState<NodeMenuState | null>(null)
  const openingUntil = useRef(false)
  const returnFocus = useRef<HTMLElement | null>(null)
  useLayoutEffect(() => {
    if (menu) returnFocus.current = menu.returnTo ?? null
  }, [menu])
  const node = menu ? findNode(content, menu.id)?.node : undefined
  const group = menu?.ids && menu.ids.length > 1 ? menu.ids : null
  const untilNode = until ? (findNode(content, until.id)?.node as Section | Element | undefined) : undefined
  const changeShown = (next: Section | Element, coalesceKey?: string) => store.getState().apply((c) => setNode(c, next), { coalesceKey })

  return (
    <>
      <DropdownMenu
        open={menu !== null && node !== undefined}
        onOpenChange={(open) => {
          if (open) return
          onClose()
        }}
      >
        <DropdownMenuTrigger asChild>
          <span
            aria-hidden
            tabIndex={-1}
            className="pointer-events-none fixed size-0"
            style={{ left: menu?.x ?? 0, top: menu?.y ?? 0 }}
            data-testid="node-context-anchor"
          />
        </DropdownMenuTrigger>
        {menu && node && (
          <DropdownMenuContent
            align="start"
            side="bottom"
            // Sized to its items: the shared menu takes its trigger's width, and this one opens from a 0px anchor.
            className="w-max max-w-72"
            // Named after the node (the hidden anchor it opens from has no name).
            aria-labelledby={undefined}
            aria-label={group ? t('builderEditor.groupbar.label', { count: group.length }) : t('builderEditor.mini.actions', { label: nodeName(node, registry, globals) })}
            data-testid="node-context-menu"
            // The menu key's own contextmenu event lands here once the menu has the focus.
            onContextMenu={(event) => event.preventDefault()}
            onCloseAutoFocus={(event) => {
              event.preventDefault()
              const back = returnFocus.current
              returnFocus.current = null
              if (openingUntil.current) {
                openingUntil.current = false
                return
              }
              // An item that opened a dialog has moved the focus there already.
              if (back?.isConnected && (document.activeElement === document.body || document.activeElement === null)) back.focus()
            }}
          >
            {group ? (
              <GroupMenuItems ids={group} />
            ) : (
              <NodeMenuItems
                id={menu.id}
                full
                onEditText={onEditText}
                onReplacePicture={onReplacePicture}
                onOpenUntil={() => {
                  openingUntil.current = true
                  setUntil(menu)
                }}
              />
            )}
          </DropdownMenuContent>
        )}
      </DropdownMenu>
      <Popover open={untilNode !== undefined} onOpenChange={(open) => !open && setUntil(null)}>
        <PopoverAnchor asChild>
          <span aria-hidden className="pointer-events-none fixed size-0" style={{ left: until?.x ?? 0, top: until?.y ?? 0 }} />
        </PopoverAnchor>
        {untilNode && (
          <PopoverContent align="start" className="w-72">
            <ShowUntilPanel node={untilNode} onChange={changeShown} onDone={() => setUntil(null)} />
          </PopoverContent>
        )}
      </Popover>
    </>
  )
}
