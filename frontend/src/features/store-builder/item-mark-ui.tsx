import { useId, useState } from 'react'
import { LockIcon, LockOpenIcon, PencilLineIcon, UngroupIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenuItem, DropdownMenuShortcut } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useT } from '@/i18n/use-i18n'
import { autoName, useCommands, useEditorUi } from './commands'
import { canUngroup, ungroupKind } from './group-ops'
import { canMark, isLocked, lockOf, NAME_MAX, ownName, setName } from './item-marks'
import { useEditorStoreApi } from './store'
import { findNode } from './tree'

/** U3: Rename, Ungroup and Lock / Unlock in an item's menus (the canvas's and Layers'), read when the menu opens. */
export function MarkMenuItems({ id }: { id: string }) {
  const t = useT()
  const store = useEditorStoreApi()
  const { requestRename, single = false } = useEditorUi()
  const commands = useCommands()
  const { content } = store.getState()
  const node = findNode(content, id)?.node
  if (!node || !canMark(node)) return null
  const locked = isLocked(node)
  const held = lockOf(content, id) !== null
  const group = ungroupKind(content, id)
  const reason = group && !held ? canUngroup(content, id, single) : null
  return (
    <>
      {requestRename && (
        <DropdownMenuItem disabled={held} onSelect={() => requestRename(id)}>
          <PencilLineIcon /> {t('builderEditor.name.rename')}
          <DropdownMenuShortcut>F2</DropdownMenuShortcut>
        </DropdownMenuItem>
      )}
      {group && (
        <DropdownMenuItem disabled={held || reason !== null} onSelect={() => commands.ungroup(id)}>
          <UngroupIcon />
          <span className="flex flex-col">
            {t(group === 'row' ? 'builderEditor.ungroup.row' : 'builderEditor.ungroup.section')}
            {reason && <span className="text-xs text-muted-foreground">{reason}</span>}
          </span>
        </DropdownMenuItem>
      )}
      {/* Inside a locked item the lock is that item's. */}
      {(locked || !held) && (
        <DropdownMenuItem onSelect={() => commands.setLocked([id], !locked)}>
          {locked ? <LockOpenIcon /> : <LockIcon />} {t(locked ? 'builderEditor.lock.unlock' : 'builderEditor.lock.lock')}
        </DropdownMenuItem>
      )}
    </>
  )
}

/** U3: the name of an item in the editor (Layers, the canvas's tag, menus); blank: the automatic one. */
export function RenameDialog({ id, onClose }: { id: string | null; onClose: () => void }) {
  return (
    <Dialog open={id !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">{id !== null && <RenameForm key={id} id={id} onClose={onClose} />}</DialogContent>
    </Dialog>
  )
}

function RenameForm({ id, onClose }: { id: string; onClose: () => void }) {
  const t = useT()
  const store = useEditorStoreApi()
  const { registry, globals } = useEditorUi()
  const inputId = useId()
  const node = findNode(store.getState().content, id)?.node
  const [name, setValue] = useState(() => (node && ownName(node)) ?? '')
  const auto = node ? autoName(node, registry, globals) : ''
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault()
        store.getState().apply((c) => setName(c, id, name))
        onClose()
      }}
    >
      <DialogHeader>
        <DialogTitle>{t('builderEditor.name.title')}</DialogTitle>
        <DialogDescription>{t('builderEditor.name.intro')}</DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={inputId}>{t('builderEditor.name.label')}</Label>
        <Input id={inputId} value={name} maxLength={NAME_MAX} placeholder={auto} autoFocus onFocus={(event) => event.target.select()} aria-describedby={`${inputId}-help`} onChange={(event) => setValue(event.target.value)} />
        <p id={`${inputId}-help`} className="text-xs text-muted-foreground">
          {t('builderEditor.name.help', { name: auto })}
        </p>
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          {t('common.cancel')}
        </Button>
        <Button type="submit">{t('common.save')}</Button>
      </DialogFooter>
    </form>
  )
}
