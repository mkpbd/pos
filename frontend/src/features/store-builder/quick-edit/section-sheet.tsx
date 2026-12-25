import { useRef, useState, type ReactNode } from 'react'
import { ArrowDownIcon, ArrowLeftIcon, ArrowUpIcon, CalendarClockIcon, CameraIcon, EyeIcon, EyeOffIcon, ImageIcon, LockOpenIcon, MonitorIcon, PencilIcon } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import { Textarea } from '@/components/ui/textarea'
import { bnLabel } from '@/features/translations/translations'
import { useI18n, useT } from '@/i18n/use-i18n'
import type { FileDropTarget } from '@/storefront/builder/canvas/protocol'
import type { BuilderContent, DocumentContext, Element, Section } from '@/storefront/builder/types'
import { BREAKPOINTS } from '@/storefront/builder/validate'
import type { NodeUpload } from '../canvas-frame'
import { nodeLabel } from '../commands'
import { showOnOf, withShowOn, type ShowOn } from '../easy/show-on-model'
import { ShowUntilPanel } from '../easy/show-on'
import { applyTextEdit, isMultiline } from '../inline-edit'
import { isLocked, setLocked } from '../item-marks'
import type { TextEntry } from '../inspector/ai-writer-model'
import { BannerTexts, pageBannerSave } from '../inspector/banner-texts'
import { useEditor, useEditorStoreApi } from '../store'
import { findNode, moveBy, setHidden, setNode } from '../tree'
import { entryValue, hasBackgroundPicture, hasFormatting, htmlToPlain, plainToHtml, quickParts, type QuickPart } from './quick-model'

/*
 * B24d: a section's bottom sheet on a phone — Show / Hide, Show on, Show until, Move up / down
 * (each one undo step, the same tree edits as the desktop commands), and "Edit texts and pictures":
 * every text of its elements in the Edit-in language, pictures from the camera or gallery, and a
 * hero slider's / banner grid's banners through the page's copy-on-write banner edit.
 */

/** Touch targets: at least 44 px. */
export const TAP = 'h-11 min-w-11'
const FIELD = 'h-11 text-base'

export type SheetProps = {
  id: string | null
  onClose: () => void
  /** Uploads a picture for a target (useFileDrop): one undo step, or the banner's copy-on-write edit. */
  dropFiles: (target: FileDropTarget, files: readonly File[]) => Promise<void>
  uploads: Record<string, NodeUpload>
  mediaUrl: (mediaId: string | null | undefined) => string | null
  /** The store has Bangla. */
  bangla: boolean
  context: DocumentContext
  documentId: string
  onBannerEdited: (bannerId: string, replaced: { old_id: string; new_id: string } | null) => void
  bannerPicture: (bannerId: string) => string | null
}

export function SectionSheet(props: SheetProps) {
  const t = useT()
  const content = useEditor((s) => s.content)
  const info = findNode(content, props.id)
  const section = info?.kind === 'section' && info.node.type === 'section' ? (info.node as Section) : null
  const [mode, setMode] = useState<'actions' | 'edit' | 'until'>('actions')
  // Each opening starts on the section's actions.
  const [openFor, setOpenFor] = useState(props.id)
  if (openFor !== props.id) {
    setOpenFor(props.id)
    setMode('actions')
  }
  const index = section ? content.sections.findIndex((s) => s.id === section.id) : -1
  const label = section ? nodeLabel(section) : ''

  return (
    <Sheet open={section !== null} onOpenChange={(open) => !open && props.onClose()}>
      <SheetContent side="bottom" showCloseButton={false} className="max-h-[88svh] gap-0 overflow-y-auto rounded-t-xl" data-testid="quick-sheet">
        {section && (
          <>
            <SheetHeader className="flex-row items-center gap-2 border-b px-3 py-2">
              {mode !== 'actions' && (
                <Button type="button" variant="ghost" className={TAP} aria-label={t('builderChecks.quick.backToSection')} onClick={() => setMode('actions')}>
                  <ArrowLeftIcon />
                </Button>
              )}
              <div className="min-w-0 flex-1">
                <SheetTitle className="truncate">{mode === 'edit' ? t('builderChecks.quick.edit') : label}</SheetTitle>
                <SheetDescription className="truncate text-xs">{`${index + 1} / ${content.sections.length}`}</SheetDescription>
              </div>
              <Button type="button" variant="outline" className={TAP} onClick={props.onClose}>
                {t('builderChecks.quick.close')}
              </Button>
            </SheetHeader>
            <div className="flex flex-col gap-4 p-4 pb-8">
              {mode === 'actions' && <Actions section={section} index={index} count={content.sections.length} onEdit={() => setMode('edit')} onUntil={() => setMode('until')} />}
              {mode === 'until' && <UntilView section={section} onDone={() => setMode('actions')} />}
              {mode === 'edit' && <EditView section={section} {...props} />}
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  )
}

function Actions({ section, index, count, onEdit, onUntil }: { section: Section; index: number; count: number; onEdit: () => void; onUntil: () => void }) {
  const t = useT()
  const { dateTime } = useI18n()
  const store = useEditorStoreApi()
  const apply = (edit: (content: BuilderContent) => BuilderContent) => store.getState().apply(edit)
  const current = showOnOf(section.visibility)
  const choices: { value: ShowOn; label: string }[] = [
    { value: 'all', label: t('builderEditor.show.all') },
    { value: 'phone', label: t('builderEditor.show.phone') },
    { value: 'computer', label: t('builderEditor.show.computer') },
  ]
  const endsAt = section.schedule?.ends_at ?? null
  // U3: a locked section is only looked at until it is unlocked.
  if (isLocked(section)) {
    return (
      <>
        <p className="text-sm text-muted-foreground">{t('builderInspector.lock.self')}</p>
        <Button type="button" className={`${TAP} w-full`} onClick={() => apply((c) => setLocked(c, [section.id], false))}>
          <LockOpenIcon /> {t('builderEditor.lock.unlock')}
        </Button>
      </>
    )
  }
  return (
    <>
      <Button type="button" className={`${TAP} w-full`} onClick={onEdit}>
        <PencilIcon /> {t('builderChecks.quick.edit')}
      </Button>
      <Button type="button" variant="outline" className={`${TAP} w-full`} aria-pressed={section.hidden} onClick={() => apply((c) => setHidden(c, section.id, !section.hidden))}>
        {section.hidden ? <EyeIcon /> : <EyeOffIcon />} {section.hidden ? t('builderChecks.quick.show') : t('builderChecks.quick.hide')}
      </Button>
      <div className="grid grid-cols-2 gap-2">
        <Button type="button" variant="outline" className={TAP} disabled={index <= 0} onClick={() => apply((c) => moveBy(c, section.id, -1))}>
          <ArrowUpIcon /> {t('builderChecks.quick.moveUp')}
        </Button>
        <Button type="button" variant="outline" className={TAP} disabled={index < 0 || index >= count - 1} onClick={() => apply((c) => moveBy(c, section.id, 1))}>
          <ArrowDownIcon /> {t('builderChecks.quick.moveDown')}
        </Button>
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-sm font-medium">{t('builderInspector.adv.showOn')}</legend>
        <div role="radiogroup" aria-label={t('builderInspector.adv.showOn')} className="flex flex-col gap-1.5">
          {choices.map((choice) => (
            <Button
              key={choice.value}
              type="button"
              role="radio"
              aria-checked={current === choice.value}
              variant={current === choice.value ? 'secondary' : 'ghost'}
              className={`${TAP} w-full justify-start border`}
              onClick={() => apply((c) => setNode(c, withShowOn(section, choice.value)))}
            >
              {choice.label}
            </Button>
          ))}
        </div>
      </fieldset>
      <Button type="button" variant="outline" className={`${TAP} h-auto min-h-11 w-full justify-start`} onClick={onUntil}>
        <CalendarClockIcon />
        <span className="flex flex-col items-start">
          {t('builderEditor.show.until')}
          {endsAt && <span className="text-xs text-muted-foreground">{dateTime(endsAt, { dateStyle: 'medium', timeStyle: 'short' })}</span>}
        </span>
      </Button>
    </>
  )
}

function UntilView({ section, onDone }: { section: Section; onDone: () => void }) {
  const store = useEditorStoreApi()
  return <ShowUntilPanel node={section} onChange={(next, coalesceKey) => store.getState().apply((c) => setNode(c, next), { coalesceKey })} onDone={onDone} />
}

function EditView({ section, ...props }: SheetProps & { section: Section }) {
  const t = useT()
  const parts = quickParts(section)
  const background = hasBackgroundPicture(section)
  const backgroundId = background ? backgroundMedia(section) : null
  if (parts.length === 0 && !background) return <p className="text-sm text-muted-foreground">{t('builderChecks.quick.nothing')}</p>
  return (
    <>
      {background && (
        <PictureField
          label={t('builderChecks.quick.background')}
          url={props.mediaUrl(backgroundId)}
          upload={props.uploads[section.id]}
          onFile={(file) => void props.dropFiles({ node_id: section.id, kind: 'background' }, [file])}
        />
      )}
      {parts.map((part) => (
        <PartView key={`${part.kind}:${part.element.id}`} part={part} {...props} />
      ))}
    </>
  )
}

/** The media id of a section's background picture (the base one first). */
function backgroundMedia(section: Section): string | null {
  for (const bp of BREAKPOINTS) {
    const id = section.style?.[bp]?.background?.image?.media_id
    if (id) return id
  }
  return null
}

function PartView({ part, ...props }: SheetProps & { part: QuickPart }) {
  const t = useT()
  const locale = useEditor((s) => s.editLocale)
  const inBangla = props.bangla && locale === 'bn'
  const element = part.element
  const [bannerUploading, setBannerUploading] = useState<string | null>(null)
  const heading = <h3 className="text-sm font-semibold">{nodeLabel(element)}</h3>

  if (part.kind === 'computer') {
    return (
      <div className="flex items-center gap-3 rounded-lg border border-dashed p-3 text-sm" data-testid="quick-computer-only">
        <MonitorIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <span className="min-w-0 flex-1 font-medium">{nodeLabel(element)}</span>
        <span className="text-xs text-muted-foreground">{t('builderChecks.quick.onComputer')}</span>
      </div>
    )
  }
  if (part.kind === 'banners') {
    const save = pageBannerSave(props.documentId, (cmd) => {
      if (cmd.type === 'banner-edited') props.onBannerEdited(cmd.bannerId, cmd.replaced)
    })
    return (
      <section className="flex flex-col gap-2" aria-label={nodeLabel(element)}>
        {heading}
        <BannerTexts
          ids={part.bannerIds}
          bangla={props.bangla}
          save={save}
          inputClassName={FIELD}
          extra={(banner) => (
            <PictureField
              label={t('builderChecks.quick.bannerPicture')}
              url={props.bannerPicture(banner.id)}
              upload={bannerUploading === banner.id ? props.uploads[element.id] : undefined}
              onFile={(file) => {
                setBannerUploading(banner.id)
                void props.dropFiles({ node_id: element.id, kind: 'banner', banner_id: banner.id }, [file]).finally(() => setBannerUploading(null))
              }}
            />
          )}
        />
      </section>
    )
  }
  return (
    <section className="flex flex-col gap-3" aria-label={nodeLabel(element)}>
      {heading}
      {part.picture && (
        <PictureField
          label={t('builderChecks.quick.picture')}
          url={props.mediaUrl((element.props as { media_id?: string | null }).media_id)}
          upload={props.uploads[element.id]}
          onFile={(file) => void props.dropFiles({ node_id: element.id, kind: 'replace' }, [file])}
        />
      )}
      {part.entries.map((entry) => {
        const stored = entryValue(element, entry, inBangla ? 'bn' : 'en')
        return <TextField key={`${entry.key}:${inBangla ? 'bn' : 'en'}:${stored}`} element={element} entry={entry} stored={stored} inBangla={inBangla} bangla={props.bangla} context={props.context} />
      })}
    </section>
  )
}

/** One text in the Edit-in language; written when the field is left (one undo step), checked like an edit on the page. */
function TextField({ element, entry, stored, inBangla, bangla, context }: { element: Element; entry: TextEntry; stored: string; inBangla: boolean; bangla: boolean; context: DocumentContext }) {
  const t = useT()
  const store = useEditorStoreApi()
  const readOnly = useEditor((s) => s.readOnly)
  const shown = entry.html ? htmlToPlain(stored) : stored
  const [value, setValue] = useState(shown)
  const commit = () => {
    if (value === shown) return
    const state = store.getState()
    const result = applyTextEdit(state.content, { id: element.id, field: entry.key, value: entry.html ? plainToHtml(value) : value, locale: inBangla ? 'bn' : 'en' }, { context, bangla })
    if (!result.ok) {
      toast.error(result.message)
      setValue(shown)
      return
    }
    if (result.note) toast.info(result.note)
    if (result.changed && !state.apply(() => result.content)) setValue(shown)
  }
  const multiline = entry.html || isMultiline(entry.key)
  const english = inBangla && stored === '' ? (entry.html ? htmlToPlain(entry.value) : entry.value) : ''
  const id = `quick-${element.id}-${entry.key}`
  const common = {
    id,
    value,
    lang: inBangla ? 'bn' : undefined,
    disabled: readOnly,
    placeholder: english ? t('builderChecks.quick.inEnglish', { text: english }) : undefined,
    onChange: (e: { target: { value: string } }) => setValue(e.target.value),
    onBlur: commit,
  }
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{inBangla ? bnLabel(entry.label) : entry.label}</Label>
      {multiline ? (
        <Textarea {...common} rows={entry.html ? 4 : 3} maxLength={entry.html ? undefined : entry.max} className="text-base" />
      ) : (
        <Input
          {...common}
          maxLength={entry.max}
          className={FIELD}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
          }}
        />
      )}
      {entry.html && hasFormatting(stored) && <p className="text-xs text-muted-foreground">{t('builderChecks.quick.formatting')}</p>}
    </div>
  )
}

/** A picture: what it shows now, and a new one from the gallery or the camera (the gallery always works). */
function PictureField({ label, url, upload, onFile }: { label: string; url: string | null; upload: NodeUpload | undefined; onFile: (file: File) => void }) {
  const t = useT()
  const readOnly = useEditor((s) => s.readOnly)
  const gallery = useRef<HTMLInputElement>(null)
  const camera = useRef<HTMLInputElement>(null)
  const pick = (input: HTMLInputElement) => {
    const file = input.files?.[0]
    input.value = ''
    if (file) onFile(file)
  }
  const busy = upload !== undefined
  let picture: ReactNode = (
    <span className="flex size-full items-center justify-center text-muted-foreground">
      <ImageIcon className="size-6" aria-hidden />
      <span className="sr-only">{t('builderChecks.quick.noPicture')}</span>
    </span>
  )
  if (url) picture = <img src={url} alt="" className="size-full object-cover" />
  return (
    <div className="flex flex-col gap-2" data-testid="quick-picture">
      <span className="text-sm font-medium">{label}</span>
      <div className="flex items-center gap-3">
        <div className="size-16 shrink-0 overflow-hidden rounded-md border bg-muted">{picture}</div>
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <Button type="button" variant="outline" className={TAP} disabled={busy || readOnly} onClick={() => gallery.current?.click()}>
            <ImageIcon /> {t('builderChecks.quick.choosePicture')}
          </Button>
          <Button type="button" variant="ghost" className={TAP} disabled={busy || readOnly} onClick={() => camera.current?.click()}>
            <CameraIcon /> {t('builderChecks.quick.takePhoto')}
          </Button>
        </div>
      </div>
      {busy && (
        <p role="status" className="text-xs text-muted-foreground">
          {t('builderChecks.quick.uploading', { percent: Math.round((upload.progress ?? 0) * 100) })}
        </p>
      )}
      <input ref={gallery} type="file" accept="image/*" className="sr-only" tabIndex={-1} aria-label={`${label}: ${t('builderChecks.quick.choosePicture')}`} onChange={(e) => pick(e.currentTarget)} />
      <input ref={camera} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1} aria-label={`${label}: ${t('builderChecks.quick.takePhoto')}`} onChange={(e) => pick(e.currentTarget)} />
    </div>
  )
}
