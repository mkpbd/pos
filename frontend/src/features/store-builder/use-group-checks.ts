import { useT } from '@/i18n/use-i18n'
import { useCommands, useEditorUi } from './commands'
import { canMoveInDeviceOrder } from './device-order-edit'
import { canMoveGroup, canWrapInInnerRow, canWrapInSection, deletableNodes, groupHides, moveLabels } from './group-ops'
import { notSiblingsReason, siblingGroup } from './selection'
import { useEditor } from './store'

/**
 * B12 / PB9: what the group actions of several selected items can do now, and why not — shared
 * by the group toolbar ("3 selected") and the group right-click menu so they always agree.
 */
export function useGroupChecks(ids: string[]) {
  const t = useT()
  const content = useEditor((s) => s.content)
  const device = useEditor((s) => s.device)
  const { single = false } = useEditorUi()
  const commands = useCommands()
  const group = siblingGroup(content, ids)
  const moves = moveLabels(content, device, ids)
  const atTop = t('builderEditor.group.atTop')
  const atBottom = t('builderEditor.group.atBottom')
  const moveReason = (direction: -1 | 1) => {
    if (!moves.deviceOnly) return canMoveGroup(content, ids, direction)
    if (!group) return notSiblingsReason()
    return canMoveInDeviceOrder(content, device, ids, direction) ? null : direction === -1 ? atTop : atBottom
  }
  return {
    moves,
    upReason: moveReason(-1),
    downReason: moveReason(1),
    /** Already at the top / bottom: nothing to explain, the action is just off. */
    atEnd: (reason: string | null) => reason === atTop || reason === atBottom,
    siblingReason: group && group.kind !== 'column' ? null : group ? t('builderEditor.group.dupColumns') : t('builderEditor.group.dupNotSiblings'),
    deletable: deletableNodes(content, ids).length,
    hides: groupHides(content, ids),
    innerReason: canWrapInInnerRow(content, ids),
    sectionReason: canWrapInSection(content, ids, single),
    /** R22: why Paste style to all is off (null: it fits at least one item). */
    pasteStyleReason: commands.pasteStyleManyReason(ids),
  }
}
