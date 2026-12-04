import { ClipboardCopyIcon, ClipboardPasteIcon, CopyPlusIcon, GlobeIcon, PaintbrushIcon, PaintBucketIcon, PencilIcon, UnlinkIcon } from 'lucide-react'
import { DropdownMenuItem, DropdownMenuSeparator, DropdownMenuShortcut } from '@/components/ui/dropdown-menu'
import { useT } from '@/i18n/use-i18n'
import { useCommands, useEditorUi } from './commands'
import { ExperimentMenuItems } from './experiments/experiment-menu'
import { globalRefOf } from './global-sections'
import { useEditorStoreApi } from './store'
import type { NodeKind } from './tree'
import { findNode } from './tree'

/*
 * B9: the copy & paste and global section items of a node's menu (the canvas mini toolbar's ⋯ and
 * the Layers row's ⋯): Copy, Paste, Copy style, Paste style, and Make global / Edit global section /
 * Detach. Rendered when the menu opens, so Paste style reflects what was copied last.
 */

const MOD = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl+'

export function NodeClipboardItems({ id, kind }: { id: string; kind: NodeKind }) {
  const t = useT()
  const commands = useCommands()
  const store = useEditorStoreApi()
  const node = findNode(store.getState().content, id)?.node
  const ref = globalRefOf(node)
  const canPasteStyle = commands.canPasteStyle(id)
  const { requestCopyToPages } = useEditorUi()

  return (
    <>
      {kind !== 'column' && (
        <DropdownMenuItem onSelect={() => commands.copy(id)}>
          <ClipboardCopyIcon /> {t('builderEditor.clip.copy')}
          <DropdownMenuShortcut>{MOD}C</DropdownMenuShortcut>
        </DropdownMenuItem>
      )}
      <DropdownMenuItem
        onSelect={() => {
          store.getState().select(id)
          commands.paste(null)
        }}
      >
        <ClipboardPasteIcon /> {kind === 'column' ? t('builderEditor.clip.pasteColumn') : t('builderEditor.clip.pasteAfter')}
        <DropdownMenuShortcut>{MOD}V</DropdownMenuShortcut>
      </DropdownMenuItem>
      {!ref && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => commands.copyStyleOf(id)}>
            <PaintbrushIcon /> {t('builderEditor.clip.copyStyle')}
          </DropdownMenuItem>
          <DropdownMenuItem disabled={!canPasteStyle} onSelect={() => commands.pasteStyleTo(id)}>
            <PaintBucketIcon /> {t('builderEditor.clip.pasteStyle')}
          </DropdownMenuItem>
        </>
      )}
      {kind === 'section' && requestCopyToPages && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => requestCopyToPages(id)}>
            <CopyPlusIcon /> {t('builderEditor.clip.copyToPages')}
          </DropdownMenuItem>
        </>
      )}
      {kind === 'section' && !ref && commands.requestMakeGlobal && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={() => commands.requestMakeGlobal?.(id)}>
            <GlobeIcon /> {t('builderEditor.clip.makeGlobal')}
          </DropdownMenuItem>
        </>
      )}
      {ref && (
        <>
          <DropdownMenuSeparator />
          {commands.openGlobal && (
            <DropdownMenuItem onSelect={() => commands.openGlobal?.(ref.ref)}>
              <PencilIcon /> {t('builderEditor.clip.editGlobal')}
            </DropdownMenuItem>
          )}
          {commands.requestDetach && (
            <DropdownMenuItem onSelect={() => commands.requestDetach?.(id)}>
              <UnlinkIcon /> {t('builderEditor.clip.detach')}
            </DropdownMenuItem>
          )}
        </>
      )}
      <ExperimentMenuItems id={id} kind={kind} />
    </>
  )
}
