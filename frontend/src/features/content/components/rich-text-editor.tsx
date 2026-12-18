import { useEffect, useState, type ReactNode } from 'react'
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import Image from '@tiptap/extension-image'
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table'
import {
  BetweenHorizontalEndIcon,
  BetweenVerticalEndIcon,
  BoldIcon,
  Grid2x2XIcon,
  Heading2Icon,
  Heading3Icon,
  Heading4Icon,
  ImageIcon,
  ItalicIcon,
  LinkIcon,
  ListIcon,
  ListOrderedIcon,
  MinusIcon,
  QuoteIcon,
  Redo2Icon,
  StrikethroughIcon,
  TableColumnsSplitIcon,
  TableIcon,
  TableRowsSplitIcon,
  UnderlineIcon,
  Undo2Icon,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { api, toPaginated } from '@/lib/api/client'
import { useCanBrowseMedia, type MediaItem } from '@/features/media/api'
import { MediaPicker } from '@/features/media/components/media-picker'
import { useT } from '@/i18n/use-i18n'
import { cn } from '@/lib/utils'
import { useCurrentUserQuery } from '@/features/auth/api'
import { useCan } from '@/features/auth/use-auth'
import { contentAiOn } from '../ai'
import { ContentAiMenu } from './content-ai-menu'
import { RICH_BLOCKS } from './rich-blocks'
import { BlocksMenu } from './rich-blocks-menu'

type Props = {
  value: string
  onChange: (html: string) => void
  /** Accessible name of the editing area. */
  label: string
  id?: string
  invalid?: boolean
  disabled?: boolean
  className?: string
  /** Language of the text (e.g. "bn" for Bangla translations), for fonts, spelling and screen readers. */
  lang?: string
  /** CE1: a taller editing area for long texts (pages); it still grows with the text. */
  tall?: boolean
  /** CE2: offer "Add block" (button, info box, columns, picture with text, FAQ item). Blocks in the text are kept either way. */
  blocks?: boolean
  /** CE3: offer "AI" (write from the page title and a few words, improve the wording) when AI is on; `title` is the page's title. */
  ai?: { title: string }
}

/** Mirrors the server whitelist (ADR-009): site paths, http(s) and mailto links. */
function isAllowedLink(href: string): boolean {
  const value = href.trim()
  if (!value || /\s/.test(value)) return false
  if (value.startsWith('/')) return !value.startsWith('//')
  return /^(https?:\/\/[^/\s]+|mailto:[^\s@]+@[^\s@]+)/i.test(value)
}

function ToolButton({ label, active, disabled, onClick, children }: { label: string; active?: boolean; disabled?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      aria-label={label}
      title={label}
      aria-pressed={active}
      disabled={disabled}
      className={cn(active && 'bg-accent text-accent-foreground')}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
    >
      {children}
    </Button>
  )
}

function LinkButton({ editor, disabled }: { editor: Editor; disabled: boolean }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  const [href, setHref] = useState('')
  const [newTab, setNewTab] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const active = editor.isActive('link')

  const onOpenChange = (next: boolean) => {
    setOpen(next)
    if (next) {
      const attrs = editor.getAttributes('link') as { href?: string; target?: string | null }
      setHref(attrs.href ?? '')
      setNewTab(attrs.target === '_blank')
      setError(null)
    }
  }

  const apply = () => {
    if (!isAllowedLink(href)) return setError(t('content.editor.linkInvalid'))
    editor.chain().focus().extendMarkRange('link').setLink({ href: href.trim(), target: newTab ? '_blank' : null }).run()
    setOpen(false)
  }

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <Button type="button" variant="ghost" size="icon-sm" aria-label={t('content.editor.link')} title={t('content.editor.link')} aria-pressed={active} disabled={disabled} className={cn(active && 'bg-accent text-accent-foreground')}>
          <LinkIcon />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="flex w-80 flex-col gap-2">
        <Input
          aria-label={t('content.editor.linkAddress')}
          placeholder={t('content.editor.linkPlaceholder')}
          value={href}
          spellCheck={false}
          aria-invalid={error ? true : undefined}
          onChange={(e) => setHref(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              apply()
            }
          }}
        />
        {error && <p className="text-sm text-destructive">{error}</p>}
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={newTab} onChange={(e) => setNewTab(e.target.checked)} /> {t('content.editor.newTab')}
        </label>
        <div className="flex justify-end gap-2">
          {active && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                editor.chain().focus().extendMarkRange('link').unsetLink().run()
                setOpen(false)
              }}
            >
              {t('content.editor.removeLink')}
            </Button>
          )}
          <Button type="button" size="sm" onClick={apply}>{t('common.apply')}</Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}

function Toolbar({ editor, disabled, blocks, ai, lang }: { editor: Editor; disabled: boolean; blocks: boolean; ai?: { title: string }; lang?: string }) {
  const t = useT()
  const { data: me } = useCurrentUserQuery()
  const can = useCan()
  const aiOn = !!ai && contentAiOn(me) && can('cms.manage')
  const [picking, setPicking] = useState(false)
  // AC0: pictures come from the library, which not every editor may browse.
  const canBrowseMedia = useCanBrowseMedia()
  // Re-render the toolbar when the selection's formatting changes.
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      underline: e.isActive('underline'),
      strike: e.isActive('strike'),
      h2: e.isActive('heading', { level: 2 }),
      h3: e.isActive('heading', { level: 3 }),
      h4: e.isActive('heading', { level: 4 }),
      bullet: e.isActive('bulletList'),
      ordered: e.isActive('orderedList'),
      quote: e.isActive('blockquote'),
      canUndo: e.can().undo(),
      canRedo: e.can().redo(),
      table: e.isActive('table'),
      canDeleteRow: e.isActive('table') && e.can().deleteRow(),
      canDeleteColumn: e.isActive('table') && e.can().deleteColumn(),
    }),
  })
  const chain = () => editor.chain().focus()

  const insertImage = async (ids: string[]) => {
    const id = ids[0]
    if (!id) return
    const res = await api.get<MediaItem[]>('/media', { query: { ids: id } }).then(toPaginated)
    const item = res.items[0]
    if (item) chain().setImage({ src: item.url, alt: item.alt ?? '' }).run()
  }

  return (
    <div role="toolbar" aria-label={t('content.editor.formatting')} className="flex flex-wrap items-center gap-0.5 border-b bg-muted/40 p-1">
      <ToolButton label={t('content.editor.bold')} active={state.bold} disabled={disabled} onClick={() => chain().toggleBold().run()}><BoldIcon /></ToolButton>
      <ToolButton label={t('content.editor.italic')} active={state.italic} disabled={disabled} onClick={() => chain().toggleItalic().run()}><ItalicIcon /></ToolButton>
      <ToolButton label={t('content.editor.underline')} active={state.underline} disabled={disabled} onClick={() => chain().toggleUnderline().run()}><UnderlineIcon /></ToolButton>
      <ToolButton label={t('content.editor.strike')} active={state.strike} disabled={disabled} onClick={() => chain().toggleStrike().run()}><StrikethroughIcon /></ToolButton>
      <span className="mx-1 h-5 w-px bg-border" aria-hidden />
      <ToolButton label={t('content.editor.heading', { level: '2' })} active={state.h2} disabled={disabled} onClick={() => chain().toggleHeading({ level: 2 }).run()}><Heading2Icon /></ToolButton>
      <ToolButton label={t('content.editor.heading', { level: '3' })} active={state.h3} disabled={disabled} onClick={() => chain().toggleHeading({ level: 3 }).run()}><Heading3Icon /></ToolButton>
      <ToolButton label={t('content.editor.heading', { level: '4' })} active={state.h4} disabled={disabled} onClick={() => chain().toggleHeading({ level: 4 }).run()}><Heading4Icon /></ToolButton>
      <span className="mx-1 h-5 w-px bg-border" aria-hidden />
      <ToolButton label={t('content.editor.bulletList')} active={state.bullet} disabled={disabled} onClick={() => chain().toggleBulletList().run()}><ListIcon /></ToolButton>
      <ToolButton label={t('content.editor.orderedList')} active={state.ordered} disabled={disabled} onClick={() => chain().toggleOrderedList().run()}><ListOrderedIcon /></ToolButton>
      <ToolButton label={t('content.editor.quote')} active={state.quote} disabled={disabled} onClick={() => chain().toggleBlockquote().run()}><QuoteIcon /></ToolButton>
      <ToolButton label={t('content.editor.divider')} disabled={disabled} onClick={() => chain().setHorizontalRule().run()}><MinusIcon /></ToolButton>
      <LinkButton editor={editor} disabled={disabled} />
      {canBrowseMedia && <ToolButton label={t('content.editor.image')} disabled={disabled} onClick={() => setPicking(true)}><ImageIcon /></ToolButton>}
      <ToolButton label={t('content.editor.table')} disabled={disabled || state.table} onClick={() => chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}><TableIcon /></ToolButton>
      {state.table && (
        <div role="group" aria-label={t('content.editor.tableControls')} className="flex items-center gap-0.5 rounded-md bg-accent/50 px-0.5">
          <ToolButton label={t('content.editor.addRow')} disabled={disabled} onClick={() => chain().addRowAfter().run()}><BetweenHorizontalEndIcon /></ToolButton>
          <ToolButton label={t('content.editor.addColumn')} disabled={disabled} onClick={() => chain().addColumnAfter().run()}><BetweenVerticalEndIcon /></ToolButton>
          <ToolButton label={t('content.editor.deleteRow')} disabled={disabled || !state.canDeleteRow} onClick={() => chain().deleteRow().run()}><TableRowsSplitIcon /></ToolButton>
          <ToolButton label={t('content.editor.deleteColumn')} disabled={disabled || !state.canDeleteColumn} onClick={() => chain().deleteColumn().run()}><TableColumnsSplitIcon /></ToolButton>
          <ToolButton label={t('content.editor.deleteTable')} disabled={disabled} onClick={() => chain().deleteTable().run()}><Grid2x2XIcon /></ToolButton>
        </div>
      )}
      {blocks && (
        <>
          <span className="mx-1 h-5 w-px bg-border" aria-hidden />
          <BlocksMenu editor={editor} disabled={disabled} />
        </>
      )}
      {aiOn && ai && (
        <>
          <span className="mx-1 h-5 w-px bg-border" aria-hidden />
          <ContentAiMenu editor={editor} disabled={disabled} title={ai.title} language={lang === 'bn' ? 'bn' : 'en'} />
        </>
      )}
      <span className="mx-1 h-5 w-px bg-border" aria-hidden />
      <ToolButton label={t('content.editor.undo')} disabled={disabled || !state.canUndo} onClick={() => chain().undo().run()}><Undo2Icon /></ToolButton>
      <ToolButton label={t('content.editor.redo')} disabled={disabled || !state.canRedo} onClick={() => chain().redo().run()}><Redo2Icon /></ToolButton>
      {canBrowseMedia && <MediaPicker open={picking} onOpenChange={setPicking} title={t('content.editor.insertImage')} selected={[]} onConfirm={(ids) => void insertImage(ids)} />}
    </div>
  )
}

/**
 * Rich text with the formatting the server keeps (headings 2–4, emphasis, lists, quotes,
 * links, images from the media library, tables). The server sanitizes again on save; this editor
 * only offers what survives. Emits "" for an empty document.
 */
export function RichTextEditor({ value, onChange, label, id, invalid, disabled = false, className, lang, tall = false, blocks = false, ai }: Props) {
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3, 4] },
        code: false,
        codeBlock: false,
        link: { openOnClick: false, autolink: true, defaultProtocol: 'https' },
      }),
      Image,
      // RT: column widths are not kept by the server, so no resizing.
      Table.configure({ resizable: false }),
      TableRow,
      TableHeader,
      TableCell,
      ...RICH_BLOCKS,
    ],
    content: value,
    editable: !disabled,
    editorProps: {
      attributes: {
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-label': label,
        ...(id ? { id } : {}),
        ...(invalid ? { 'aria-invalid': 'true' } : {}),
        ...(lang ? { lang } : {}),
        class: cn('rich-text px-3 py-2 outline-none', tall ? 'min-h-96' : 'min-h-48'),
      },
    },
    onUpdate: ({ editor: e }) => onChange(e.isEmpty ? '' : e.getHTML()),
  })

  // Adopt values set from outside (loading a record, resetting the form). The editor may already be
  // destroyed: Suspense hides and shows this field again (lazy inspector forms), and useEditor makes a
  // new one right after; reading the old one would throw.
  useEffect(() => {
    if (!editor || editor.isDestroyed) return
    const current = editor.isEmpty ? '' : editor.getHTML()
    if (value !== current) editor.commands.setContent(value, { emitUpdate: false })
  }, [editor, value])

  useEffect(() => {
    if (editor && !editor.isDestroyed) editor.setEditable(!disabled)
  }, [editor, disabled])

  return (
    <div className={cn('overflow-hidden rounded-md border bg-background focus-within:ring-2 focus-within:ring-ring/50', invalid && 'border-destructive', className)}>
      {editor && !disabled && <Toolbar editor={editor} disabled={disabled} blocks={blocks} ai={ai} lang={lang} />}
      <EditorContent editor={editor} />
    </div>
  )
}
