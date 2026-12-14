import { useState } from 'react'
import { useEditorState, type Editor } from '@tiptap/react'
import type { JSONContent } from '@tiptap/core'
import { NodeSelection, TextSelection } from '@tiptap/pm/state'
import { Columns2Icon, ImageIcon, InfoIcon, ListCollapseIcon, MousePointerClickIcon, PencilIcon, PlusIcon, Trash2Icon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { api, toPaginated } from '@/lib/api/client'
import { useCanBrowseMedia, type MediaItem } from '@/features/media/api'
import { MediaPicker } from '@/features/media/components/media-picker'
import { useT } from '@/i18n/use-i18n'
import { cn } from '@/lib/utils'
import { blockContent, BLOCK_TYPES, BOX_TONES, type BoxTone, type ButtonStyle } from './rich-blocks'

/** Site paths, http(s) and mailto, as the link rules (ADR-009). */
function isAllowedHref(href: string): boolean {
  const value = href.trim()
  if (!value || /\s/.test(value)) return false
  if (value.startsWith('/')) return !value.startsWith('//')
  return /^(https?:\/\/[^/\s]+|mailto:[^\s@]+@[^\s@]+)/i.test(value)
}

const TONE_DOT: Record<BoxTone, string> = { info: 'bg-blue-500', success: 'bg-green-600', warning: 'bg-amber-500' }

type ButtonForm = { label: string; href: string; variant: ButtonStyle }

/**
 * CE2: "Add block" in the formatting toolbar (button, info box, two columns, picture with text,
 * FAQ item) and the controls of the block the cursor is in (box colour, edit button, delete).
 */
export function BlocksMenu({ editor, disabled }: { editor: Editor; disabled: boolean }) {
  const t = useT()
  const canBrowseMedia = useCanBrowseMedia()
  const [buttonForm, setButtonForm] = useState<(ButtonForm & { editing: boolean }) | null>(null)
  const [buttonError, setButtonError] = useState<string | null>(null)
  const [picking, setPicking] = useState(false)
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      button: e.isActive('cmsButton'),
      box: e.isActive('cmsBox') ? ((e.getAttributes('cmsBox') as { tone?: BoxTone }).tone ?? 'info') : null,
      block: BLOCK_TYPES.find((type) => e.isActive(type)) ?? null,
    }),
  })
  const chain = () => editor.chain().focus()
  /** Adds a block where the cursor is and puts the cursor in it (a button is selected), so its controls show. */
  const insert = (content: JSONContent) => {
    const from = editor.state.selection.from
    chain().insertContent(content).run()
    editor.commands.command(({ tr }) => {
      let at: number | null = null
      tr.doc.descendants((node, pos) => {
        if (at !== null) return false
        if (node.type.name === content.type && pos >= from - 1) at = pos
        return at === null
      })
      if (at === null) return false
      tr.setSelection(content.type === 'cmsButton' ? NodeSelection.create(tr.doc, at) : TextSelection.near(tr.doc.resolve(at + 1)))
      return true
    })
  }

  const openButton = (editing: boolean) => {
    const attrs = editing ? (editor.getAttributes('cmsButton') as Partial<ButtonForm>) : {}
    setButtonError(null)
    setButtonForm({ label: attrs.label ?? t('content.editor.blocks.buttonSample'), href: attrs.href ?? '/shop', variant: attrs.variant ?? 'solid', editing })
  }
  const saveButton = () => {
    if (!buttonForm) return
    if (!buttonForm.label.trim()) return setButtonError(t('content.editor.blocks.buttonLabelRequired'))
    if (!isAllowedHref(buttonForm.href)) return setButtonError(t('content.editor.linkInvalid'))
    const attrs = { label: buttonForm.label.trim(), href: buttonForm.href.trim(), variant: buttonForm.variant }
    if (buttonForm.editing) chain().updateAttributes('cmsButton', attrs).run()
    else insert(blockContent.button(attrs.label, attrs.href, attrs.variant))
    setButtonForm(null)
  }

  const insertPicture = async (ids: string[]) => {
    const id = ids[0]
    if (!id) return
    const res = await api.get<MediaItem[]>('/media', { query: { ids: id } }).then(toPaginated)
    const item = res.items[0]
    if (item) insert(blockContent.pictureWithText(item.url, item.alt ?? '', t('content.editor.blocks.sampleTitle'), t('content.editor.blocks.sampleText')))
  }

  return (
    <>
      <Popover open={buttonForm !== null} onOpenChange={(open) => !open && setButtonForm(null)}>
        <PopoverAnchor asChild>
          <span className="inline-flex">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button type="button" variant="ghost" size="sm" disabled={disabled} onMouseDown={(e) => e.preventDefault()}>
                  <PlusIcon data-icon="inline-start" /> {t('content.editor.blocks.add')}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" onCloseAutoFocus={(e) => e.preventDefault()}>
                <DropdownMenuItem onSelect={() => openButton(false)}><MousePointerClickIcon /> {t('content.editor.blocks.button')}</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => insert(blockContent.box('info', t('content.editor.blocks.boxSample')))}><InfoIcon /> {t('content.editor.blocks.box')}</DropdownMenuItem>
                <DropdownMenuItem
                  onSelect={() => {
                    const title = t('content.editor.blocks.sampleTitle')
                    const text = t('content.editor.blocks.sampleText')
                    insert(blockContent.columns([title, text], [title, text]))
                  }}
                >
                  <Columns2Icon /> {t('content.editor.blocks.columns')}
                </DropdownMenuItem>
                {canBrowseMedia && <DropdownMenuItem onSelect={() => setPicking(true)}><ImageIcon /> {t('content.editor.blocks.pictureWithText')}</DropdownMenuItem>}
                <DropdownMenuItem onSelect={() => insert(blockContent.faq(t('content.editor.blocks.faqQuestion'), t('content.editor.blocks.faqAnswer')))}>
                  <ListCollapseIcon /> {t('content.editor.blocks.faq')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </span>
        </PopoverAnchor>
        <PopoverContent className="flex w-80 flex-col gap-3" aria-label={t('content.editor.blocks.button')}>
          {buttonForm && (
            <>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="cms-button-label">{t('content.editor.blocks.buttonLabel')}</Label>
                <Input id="cms-button-label" maxLength={60} value={buttonForm.label} onChange={(e) => setButtonForm({ ...buttonForm, label: e.target.value })} />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="cms-button-link">{t('content.editor.linkAddress')}</Label>
                <Input
                  id="cms-button-link"
                  spellCheck={false}
                  placeholder={t('content.editor.linkPlaceholder')}
                  value={buttonForm.href}
                  onChange={(e) => setButtonForm({ ...buttonForm, href: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      saveButton()
                    }
                  }}
                />
              </div>
              <div role="radiogroup" aria-label={t('content.editor.blocks.buttonStyle')} className="flex gap-4 text-sm">
                {(['solid', 'outline'] as const).map((variant) => (
                  <label key={variant} className="flex items-center gap-2">
                    <input type="radio" name="cms-button-style" checked={buttonForm.variant === variant} onChange={() => setButtonForm({ ...buttonForm, variant })} className="size-4 accent-primary" />
                    {t(`content.editor.blocks.buttonStyle.${variant}`)}
                  </label>
                ))}
              </div>
              {buttonError && <p className="text-sm text-destructive">{buttonError}</p>}
              <div className="flex justify-end gap-2">
                <Button type="button" variant="ghost" size="sm" onClick={() => setButtonForm(null)}>{t('common.cancel')}</Button>
                <Button type="button" size="sm" onClick={saveButton}>{buttonForm.editing ? t('common.apply') : t('content.editor.blocks.insert')}</Button>
              </div>
            </>
          )}
        </PopoverContent>
      </Popover>

      {state.block && (
        <div role="group" aria-label={t('content.editor.blocks.controls')} className="flex items-center gap-0.5 rounded-md bg-accent/50 px-0.5">
          {state.button && (
            <Button type="button" variant="ghost" size="sm" disabled={disabled} onMouseDown={(e) => e.preventDefault()} onClick={() => openButton(true)}>
              <PencilIcon data-icon="inline-start" /> {t('content.editor.blocks.editButton')}
            </Button>
          )}
          {state.box &&
            BOX_TONES.map((tone) => (
              <Button
                key={tone}
                type="button"
                variant="ghost"
                size="icon-sm"
                disabled={disabled}
                aria-label={t(`content.editor.blocks.tone.${tone}`)}
                title={t(`content.editor.blocks.tone.${tone}`)}
                aria-pressed={state.box === tone}
                className={cn(state.box === tone && 'bg-accent')}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => chain().updateAttributes('cmsBox', { tone }).run()}
              >
                <span className={cn('size-3 rounded-full', TONE_DOT[tone])} aria-hidden />
              </Button>
            ))}
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            disabled={disabled}
            aria-label={t('content.editor.blocks.delete')}
            title={t('content.editor.blocks.delete')}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => state.block && chain().deleteNode(state.block).run()}
          >
            <Trash2Icon />
          </Button>
        </div>
      )}
      {canBrowseMedia && <MediaPicker open={picking} onOpenChange={setPicking} title={t('content.editor.insertImage')} selected={[]} onConfirm={(ids) => void insertPicture(ids)} />}
    </>
  )
}
