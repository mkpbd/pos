import { Fragment } from 'react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import type { AdminMessageKey, AdminTranslate } from '@/i18n/types'
import { useT } from '@/i18n/use-i18n'
import { IS_MAC } from './format'

/*
 * B12: the keyboard shortcut sheet (`?`, or toolbar ⋯ → Keyboard shortcuts). Every shortcut of
 * the editor, grouped, with the Windows and the Mac keys (the reader's own system first).
 */

/** `mod` stands for Ctrl (Windows) / ⌘ (Mac); `alt` for Alt / ⌥. */
type Shortcut = { keys: string[][]; what: AdminMessageKey }

const SHORTCUT_GROUPS: { title: AdminMessageKey; items: Shortcut[] }[] = [
  {
    title: 'builderEditor.sc.g.anywhere',
    items: [
      { keys: [['mod', 'K']], what: 'builderEditor.sc.find' },
      { keys: [['?']], what: 'builderEditor.sc.show' },
      { keys: [['mod', '\\']], what: 'builderEditor.sc.focus' },
      { keys: [['mod', 'Z']], what: 'builderEditor.cmd.undo' },
      { keys: [['mod', 'Shift', 'Z'], ['mod', 'Y']], what: 'builderEditor.cmd.redo' },
    ],
  },
  {
    title: 'builderEditor.sc.g.choosing',
    items: [
      { keys: [['Click']], what: 'builderEditor.sc.select' },
      { keys: [['mod', 'Click']], what: 'builderEditor.sc.toggle' },
      { keys: [['Shift', 'Click']], what: 'builderEditor.sc.range' },
      { keys: [['↑'], ['↓']], what: 'builderEditor.sc.prevNext' },
      { keys: [['Esc']], what: 'builderEditor.sc.esc' },
    ],
  },
  {
    title: 'builderEditor.sc.g.changing',
    items: [
      { keys: [['Enter']], what: 'builderEditor.sc.editText' },
      { keys: [['F2']], what: 'builderEditor.name.rename' },
      { keys: [['mod', 'D']], what: 'builderEditor.layers.duplicate' },
      { keys: [['Delete'], ['Backspace']], what: 'builderEditor.sc.delete' },
      { keys: [['mod', 'C']], what: 'builderEditor.mini.copy' },
      { keys: [['mod', 'V']], what: 'builderEditor.sc.paste' },
      { keys: [['alt', '↑'], ['alt', '↓']], what: 'builderEditor.sc.moveItem' },
    ],
  },
  {
    title: 'builderEditor.sc.g.layers',
    items: [
      { keys: [['mod', 'F']], what: 'builderEditor.sc.findLayer' },
      { keys: [['Enter'], ['Shift', 'Enter']], what: 'builderEditor.sc.searchNext' },
      { keys: [['Esc']], what: 'builderEditor.sc.searchClear' },
      { keys: [['alt', '↑'], ['alt', '↓']], what: 'builderEditor.sc.moveItem' },
    ],
  },
  {
    title: 'builderEditor.sc.g.text',
    items: [
      { keys: [['mod', 'B']], what: 'builderEditor.sc.bold' },
      { keys: [['mod', 'I']], what: 'builderEditor.sc.italic' },
      { keys: [['mod', 'K']], what: 'builderEditor.sc.link' },
      { keys: [['Esc'], ['Tab']], what: 'builderEditor.sc.finish' },
    ],
  },
  {
    title: 'builderEditor.sc.g.handles',
    items: [
      { keys: [['alt', 'Drag']], what: 'builderEditor.sc.free' },
      { keys: [['←'], ['→'], ['↑'], ['↓']], what: 'builderEditor.sc.step' },
    ],
  },
]

function keyName(t: AdminTranslate, key: string, mac: boolean): string {
  if (key === 'Click') return t('builderEditor.sc.key.click')
  if (key === 'Drag') return t('builderEditor.sc.key.drag')
  if (key === 'mod') return mac ? '⌘' : 'Ctrl'
  if (key === 'alt') return mac ? '⌥ Option' : 'Alt'
  if (key === 'Shift') return mac ? '⇧ Shift' : 'Shift'
  if (key === 'Backspace') return mac ? '⌫ Delete' : 'Backspace'
  return key
}

function Keys({ keys, mac }: { keys: string[][]; mac: boolean }) {
  const t = useT()
  return (
    <span className="flex flex-wrap items-center gap-1">
      {keys.map((combo, i) => (
        <Fragment key={i}>
          {i > 0 && <span className="text-xs text-muted-foreground">{t('builderEditor.sc.or')}</span>}
          <span className="inline-flex items-center gap-0.5">
            {combo.map((key, j) => (
              <Fragment key={j}>
                {j > 0 && <span aria-hidden className="text-xs text-muted-foreground">+</span>}
                <kbd className="rounded border bg-muted px-1.5 py-0.5 font-mono text-xs">{keyName(t, key, mac)}</kbd>
              </Fragment>
            ))}
          </span>
        </Fragment>
      ))}
    </span>
  )
}

export function ShortcutSheet({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useT()
  const systems = IS_MAC ? ([['Mac', true], ['Windows', false]] as const) : ([['Windows', false], ['Mac', true]] as const)
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl" data-testid="shortcut-sheet">
        <DialogHeader>
          <DialogTitle>{t('builderEditor.cmd.shortcuts')}</DialogTitle>
          <DialogDescription>{t('builderEditor.sc.desc')}</DialogDescription>
        </DialogHeader>
        {SHORTCUT_GROUPS.map((group) => (
          <section key={group.title} aria-labelledby={`shortcuts-${group.title}`} className="flex flex-col gap-1">
            <h3 id={`shortcuts-${group.title}`} className="text-sm font-semibold">
              {t(group.title)}
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-xs text-muted-foreground">
                  <tr>
                    <th scope="col" className="w-1/2 text-left font-normal"><span className="sr-only">{t('builderEditor.sc.whatItDoes')}</span></th>
                    {systems.map(([name]) => (
                      <th key={name} scope="col" className="text-left font-normal">
                        {name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {group.items.map((item) => (
                    <tr key={item.what} className="border-b last:border-b-0">
                      <th scope="row" className="py-1.5 pr-3 text-left font-normal">
                        {t(item.what)}
                      </th>
                      {systems.map(([name, mac]) => (
                        <td key={name} className="py-1.5 pr-2 align-top">
                          <Keys keys={item.keys} mac={mac} />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ))}
      </DialogContent>
    </Dialog>
  )
}
