import type { ReactNode } from 'react'
import { ArrowDownIcon, ArrowUpIcon, ClipboardCopyIcon, CopyIcon, EyeIcon, EyeOffIcon, LockIcon, LockOpenIcon, PaintbrushIcon, PaintBucketIcon, RotateCcwIcon, RowsIcon, SquareDashedIcon, Trash2Icon, XIcon } from 'lucide-react'
import { DropdownMenuItem, DropdownMenuSeparator, DropdownMenuShortcut } from '@/components/ui/dropdown-menu'
import { useT } from '@/i18n/use-i18n'
import { useCommands } from './commands'
import { useEditorStoreApi } from './store'
import { useGroupChecks } from './use-group-checks'

/** An item that says why it is off under its label. */
function Item({ icon, label, reason, disabled, destructive, shortcut, onSelect }: { icon: ReactNode; label: string; reason?: string | null; disabled?: boolean; destructive?: boolean; shortcut?: string; onSelect: () => void }) {
  return (
    <DropdownMenuItem variant={destructive ? 'destructive' : 'default'} disabled={disabled || (reason ?? null) !== null} onSelect={onSelect}>
      {icon}
      <span className="flex flex-col">
        {label}
        {reason && <span className="text-xs text-muted-foreground">{reason}</span>}
      </span>
      {shortcut && <DropdownMenuShortcut>{shortcut}</DropdownMenuShortcut>}
    </DropdownMenuItem>
  )
}

/** PB9: the right-click menu of several selected items — the group toolbar's actions, each one undo step. */
export function GroupMenuItems({ ids }: { ids: string[] }) {
  const t = useT()
  const store = useEditorStoreApi()
  const commands = useCommands()
  const checks = useGroupChecks(ids)
  const { moves, upReason, downReason, atEnd } = checks
  const primary = store.getState().selection

  return (
    <>
      <Item icon={<ArrowUpIcon />} label={moves.up} disabled={atEnd(upReason)} reason={atEnd(upReason) ? null : upReason} onSelect={() => commands.stepMany(ids, -1)} />
      <Item icon={<ArrowDownIcon />} label={moves.down} disabled={atEnd(downReason)} reason={atEnd(downReason) ? null : downReason} onSelect={() => commands.stepMany(ids, 1)} />
      <Item icon={<CopyIcon />} label={t('builderEditor.groupbar.duplicateAll')} reason={checks.siblingReason} onSelect={() => commands.duplicateMany(ids)} />
      <Item icon={<ClipboardCopyIcon />} label={t('builderEditor.groupbar.copyAll')} onSelect={() => commands.copyMany(ids)} />
      <Item
        icon={checks.hides ? <EyeOffIcon /> : <EyeIcon />}
        label={checks.hides ? t('builderEditor.groupbar.hideAll') : t('builderEditor.groupbar.showAll')}
        onSelect={() => commands.toggleHiddenMany(ids)}
      />
      {checks.locks !== null && <Item icon={checks.locks ? <LockIcon /> : <LockOpenIcon />} label={t(checks.locks ? 'builderEditor.lock.lockAll' : 'builderEditor.lock.unlockAll')} onSelect={() => commands.setLocked(ids, checks.locks === true)} />}
      <DropdownMenuSeparator />
      <Item icon={<PaintbrushIcon />} label={t('builderEditor.groupbar.copyStyleLast')} disabled={!primary} onSelect={() => primary && commands.copyStyleOf(primary)} />
      <Item icon={<PaintBucketIcon />} label={t('builderEditor.groupbar.pasteStyleAll')} reason={checks.pasteStyleReason} onSelect={() => commands.pasteStyleToMany(ids)} />
      {checks.styled && <Item icon={<RotateCcwIcon />} label={t('builderEditor.groupbar.resetStyleAll')} onSelect={() => commands.resetStyleOf(ids)} />}
      <DropdownMenuSeparator />
      <Item icon={<RowsIcon />} label={t('builderEditor.groupbar.wrapRow')} reason={checks.innerReason} onSelect={() => commands.wrapInInnerRow(ids)} />
      <Item icon={<SquareDashedIcon />} label={t('builderEditor.groupbar.wrapSection')} reason={checks.sectionReason} onSelect={() => commands.wrapInSection(ids)} />
      <DropdownMenuSeparator />
      <Item icon={<XIcon />} label={t('builderEditor.groupbar.clear')} shortcut="Esc" onSelect={() => store.getState().clearSelection()} />
      <DropdownMenuSeparator />
      <Item
        icon={<Trash2Icon />}
        label={t('builderEditor.groupbar.deleteAll', { count: checks.deletable })}
        reason={checks.deletable === 0 ? t('builderEditor.groupbar.deleteColumns') : null}
        destructive
        shortcut="Del"
        onSelect={() => commands.requestDeleteMany(ids)}
      />
    </>
  )
}
