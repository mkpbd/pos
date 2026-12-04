import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { SamplePicker } from './template-sample'
import {
  ArrowLeftIcon,
  CircleAlertIcon,
  CloudOffIcon,
  EllipsisIcon,
  ExternalLinkIcon,
  HistoryIcon,
  Loader2Icon,
  MonitorIcon,
  Redo2Icon,
  RocketIcon,
  SmartphoneIcon,
  TabletIcon,
  Undo2Icon,
  UndoDotIcon,
  CheckIcon,
  ListChecksIcon,
  SendIcon,
  KeyboardIcon,
  SearchIcon,
  ChartColumnIcon,
  FlaskConicalIcon,
  LockIcon,
  MessageSquareIcon,
  DownloadIcon,
  SparklesIcon,
  PlayIcon,
  WavesIcon,
  CompassIcon,
  LightbulbIcon,
  WandSparklesIcon,
  ChevronDownIcon,
  QrCodeIcon,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuShortcut, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { AdminMessageKey } from '@/i18n/types'
import { useT } from '@/i18n/use-i18n'
import { cn } from '@/lib/utils'
import type { Device } from '@/storefront/builder/types'
import { problemCount } from './autosave'
import { DEVICE_WIDTHS } from './canvas-config'
import { PHONE_WIDTHS, previewWidth, setPreviewPrefs, TABLET_WIDTHS, turnedWidth, usePreviewPrefs } from './preview-size'
import { PhonePreviewDialog } from './phone-preview'
import { IS_MAC, useRelativeTime } from './format'
import { EDIT_LOCALES } from './inline-edit'
import { isDirty, useEditor, type SaveState } from './store'
import { PreviewAsMenu } from './audience/preview-as-menu'
import { PresenceAvatars } from './collab/presence-ui'
import type { Viewer } from './collab/collab-api'

const DEVICES: { device: Device; label: AdminMessageKey; icon: typeof MonitorIcon }[] = [
  { device: 'desktop', label: 'builderEditor.device.desktop', icon: MonitorIcon },
  { device: 'tablet', label: 'builderEditor.device.tablet', icon: TabletIcon },
  { device: 'mobile', label: 'builderEditor.device.mobile', icon: SmartphoneIcon },
]

const MOD = IS_MAC ? '⌘' : 'Ctrl'

function Hint({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

export function SaveStatus({ onShowProblem }: { onShowProblem: () => void }) {
  const t = useT()
  const saveState: SaveState = useEditor((s) => s.saveState)
  const dirty = useEditor(isDirty)
  const problems = useEditor((s) => problemCount(s.errors))
  const ago = useRelativeTime(saveState.savedAt)

  let body: ReactNode
  switch (saveState.status) {
    case 'saving':
      body = (
        <>
          <Loader2Icon className="size-3.5 animate-spin" aria-hidden /> {t('builderEditor.save.saving')}
        </>
      )
      break
    case 'invalid':
      return (
        <div role="status" aria-live="polite">
          <Button type="button" variant="ghost" size="sm" className="text-destructive" onClick={onShowProblem} title={t('builderEditor.save.showProblem')}>
            <CircleAlertIcon aria-hidden /> {t('builderEditor.save.cantSaveProblems', { count: problems })}
          </Button>
        </div>
      )
    case 'offline':
      body = (
        <span className="flex items-center gap-1.5 text-warning-soft-foreground">
          <CloudOffIcon className="size-3.5" aria-hidden /> {t('builderEditor.save.offline')}
        </span>
      )
      break
    case 'conflict':
      body = (
        <span className="flex items-center gap-1.5 text-destructive">
          <CircleAlertIcon className="size-3.5" aria-hidden /> {t('builderEditor.save.conflictShort')}
        </span>
      )
      break
    case 'locked':
      body = (
        <span className="flex items-center gap-1.5 text-destructive">
          <LockIcon className="size-3.5" aria-hidden /> {t('builderEditor.save.lockedShort')}
        </span>
      )
      break
    case 'error':
      body = (
        <span className="flex items-center gap-1.5 text-destructive" title={saveState.message}>
          <CircleAlertIcon className="size-3.5" aria-hidden /> {saveState.message ? t('builderEditor.save.cantSaveMessage', { message: saveState.message }) : t('builderEditor.save.cantSave')}
        </span>
      )
      break
    default:
      body = dirty ? (
        <>{t('builderEditor.save.unsaved')}</>
      ) : (
        <>
          <CheckIcon className="size-3.5" aria-hidden /> {ago ? t('builderEditor.save.savedAgo', { ago }) : t('builderEditor.save.saved')}
        </>
      )
  }
  return (
    <p role="status" aria-live="polite" data-testid="save-status" className="flex max-w-60 items-center gap-1.5 truncate px-2 text-xs text-muted-foreground">
      {body}
    </p>
  )
}

function TitleField({ title, canEdit, onRename }: { title: string; canEdit: boolean; onRename: (title: string) => Promise<void> }) {
  const t = useT()
  const [value, setValue] = useState(title)
  const [editing, setEditing] = useState(false)
  if (!editing && value !== title) setValue(title)

  const commit = () => {
    setEditing(false)
    const next = value.trim()
    if (!next || next === title) {
      setValue(title)
      return
    }
    void onRename(next.slice(0, 160)).catch(() => setValue(title))
  }

  if (!canEdit) return <h1 className="truncate text-sm font-semibold">{title}</h1>
  return (
    <Input
      aria-label={t('builderEditor.title.label')}
      title={t('builderEditor.title.rename')}
      value={value}
      maxLength={160}
      onFocus={() => setEditing(true)}
      onChange={(e) => setValue(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
        if (e.key === 'Escape') {
          setValue(title)
          setEditing(false)
          requestAnimationFrame(() => (e.target as HTMLInputElement).blur())
        }
      }}
      className="h-8 w-56 border-transparent bg-transparent font-semibold shadow-none hover:border-input focus-visible:border-input"
    />
  )
}

type ToolbarProps = {
  canPublish: boolean
  /** B11: may edit but not publish — "Submit for review" instead of Publish. */
  canSubmit?: boolean
  onSubmitReview?: () => void
  /** B11: the planned publish and approval chips. */
  status?: ReactNode
  onRename: (title: string) => Promise<void>
  onPreview: () => void
  onPublish: () => void
  onDiscard: () => void
  onHistory: () => void
  onShowProblem: () => void
  /** B10: the store edits Bangla too: offer "Edit in: English | বাংলা". */
  bangla?: boolean
  /** B10: the page check's errors and warnings (the badge); absent = no Check page button. */
  check?: { errors: number; warnings: number; open: boolean; onToggle: () => void }
  /** B12: opens the command box (Ctrl/Cmd+K). */
  onCommandBox?: () => void
  /** B12: opens the keyboard shortcut sheet (?). */
  onShortcuts?: () => void
  /** B15: the Insights panel (pages only); absent = no Insights button. */
  insights?: { open: boolean; onToggle: () => void }
  /** B13: the A/B tests panel (page documents only; `count` = the document's tests); absent = no button. */
  abTests?: { open: boolean; count: number; onToggle: () => void }
  /** B13: "Preview as" a shopper (audiences); false = no control (e.g. compare screens). Default on. */
  previewAs?: boolean
  /** B14: show a store page design's "Preview with" sample picker (a flag, not an element: an inline element prop kept the React Compiler from optimizing the editor). */
  sample?: boolean
  /** B16: someone else is editing — undo, redo, renaming, publishing and discarding are off. */
  readOnly?: boolean
  /** B16: the other people on the page (avatars). */
  people?: Viewer[]
  /** B16: the Comments panel and the number of open comments; absent = no button. */
  comments?: { open: boolean; count: number; onToggle: () => void }
  /** B16: ⋯ "Download a copy (.json)"; absent = not offered. */
  onDownload?: () => void
  /** B18: opens the Motion themes dialog; absent = no Motion button. */
  onMotionThemes?: () => void
  /** B18 (editor A): "▶ Play page" plays every entrance on the canvas, top to bottom; absent = no Preview motion / Play page. */
  onPlayPage?: () => void
  /** B21: ⋯ "Easy mode — fewer controls", "Take the tour" and "Reset tips"; absent = not offered. */
  ease?: { easy: boolean; onEasy: (on: boolean) => void; onTour: () => void; onResetTips: () => void }
}

/**
 * B18: one "Motion" menu keeps the toolbar narrow — Motion themes…, "Preview motion" (loops, text effects
 * and moving dividers run on the canvas while ticked; not saved) and "Play page" (every entrance, top to bottom).
 */
function MotionMenu({ onThemes, onPlayPage }: { onThemes?: () => void; onPlayPage?: () => void }) {
  const t = useT()
  const on = useEditor((s) => s.previewMotion)
  const setOn = useEditor((s) => s.setPreviewMotion)
  return (
    <DropdownMenu>
      <Hint label={t('builderEditor.motion.hint')}>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant={on ? 'secondary' : 'outline'} aria-label={t('builderEditor.motion.label')} data-testid="motion-menu-button" data-tour="motion">
            <SparklesIcon /> <span className="max-[1599px]:sr-only">{t('builderEditor.motion.label')}</span>
          </Button>
        </DropdownMenuTrigger>
      </Hint>
      <DropdownMenuContent align="end">
        {onThemes && (
          <DropdownMenuItem onSelect={onThemes} data-testid="motion-themes-button">
            <SparklesIcon /> {t('builderEditor.motion.themes')}
          </DropdownMenuItem>
        )}
        {onPlayPage && (
          <>
            <DropdownMenuCheckboxItem checked={on} onCheckedChange={(checked) => setOn(checked === true)} data-testid="preview-motion-toggle">
              <WavesIcon /> {t('builderEditor.motion.preview')}
            </DropdownMenuCheckboxItem>
            <DropdownMenuItem onSelect={onPlayPage} data-testid="play-page-button">
              <PlayIcon /> {t('builderEditor.motion.playPage')}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** B10: "Edit in: English | বাংলা" — the language the canvas shows and edits. */
function LocaleToggle() {
  const t = useT()
  const locale = useEditor((s) => s.editLocale)
  const setEditLocale = useEditor((s) => s.setEditLocale)
  const previewAs = useEditor((s) => s.previewAs)
  const setPreviewAs = useEditor((s) => s.setPreviewAs)
  // B13: a "Preview as" shopper reads the language the canvas shows.
  const setLocale = (value: 'en' | 'bn') => {
    setEditLocale(value)
    if (previewAs && previewAs.language !== value) setPreviewAs({ ...previewAs, language: value })
  }
  return (
    <div role="group" aria-label={t('builderEditor.locale.group')} className="flex items-center gap-1 rounded-md border p-0.5" data-testid="edit-locale">
      <span className="hidden px-1.5 text-xs text-muted-foreground xl:inline" aria-hidden>
        {t('builderEditor.locale.group')}
      </span>
      {EDIT_LOCALES.map(({ value, label, lang }) => (
        <Button
          key={value}
          type="button"
          size="sm"
          variant={locale === value ? 'secondary' : 'ghost'}
          className="h-7 px-2"
          lang={lang}
          aria-pressed={locale === value}
          title={value === 'bn' ? t('builderEditor.locale.bnTitle') : t('builderEditor.locale.enTitle')}
          onClick={() => setLocale(value)}
        >
          {label}
        </Button>
      ))}
    </div>
  )
}

/** B22c: the width inside Mobile / Tablet view, turned sideways, the device frame and (phones) small tap targets. */
function PreviewSizeMenu({ device }: { device: 'mobile' | 'tablet' }) {
  const t = useT()
  const prefs = usePreviewPrefs()
  const phone = device === 'mobile'
  const width = previewWidth(device, prefs)
  const usual = DEVICE_WIDTHS[device]
  return (
    <DropdownMenu>
      <Hint label={phone ? t('builderEditor.size.phoneHint') : t('builderEditor.size.tabletHint')}>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="ghost" size="sm" className="h-8 px-2 tabular-nums" aria-label={t('builderEditor.size.label', { width: String(width) })} data-testid="preview-size-button">
            {width} px <ChevronDownIcon aria-hidden />
          </Button>
        </DropdownMenuTrigger>
      </Hint>
      <DropdownMenuContent align="center">
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">{phone ? t('builderEditor.size.phoneWidth') : t('builderEditor.size.tabletWidth')}</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={String(phone ? prefs.phone : prefs.tablet)} onValueChange={(value) => setPreviewPrefs(phone ? { phone: Number(value) } : { tablet: Number(value) })}>
          {(phone ? PHONE_WIDTHS : TABLET_WIDTHS).map((w) => (
            <DropdownMenuRadioItem key={w} value={String(w)}>
              {w === usual ? t('builderEditor.size.widthUsual', { width: String(w) }) : `${w} px`}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        {phone && (
          <DropdownMenuCheckboxItem checked={prefs.turned} onCheckedChange={(checked) => setPreviewPrefs({ turned: checked === true })}>
            {t('builderEditor.size.turn', { width: String(turnedWidth(prefs.phone)) })}
          </DropdownMenuCheckboxItem>
        )}
        <DropdownMenuCheckboxItem checked={prefs.frame[device]} onCheckedChange={(checked) => setPreviewPrefs({ frame: { ...prefs.frame, [device]: checked === true } })}>
          {phone ? t('builderEditor.size.phoneFrame') : t('builderEditor.size.tabletFrame')}
        </DropdownMenuCheckboxItem>
        {phone && (
          <DropdownMenuCheckboxItem checked={prefs.touch} onCheckedChange={(checked) => setPreviewPrefs({ touch: checked === true })}>
            {t('builderEditor.size.touch')}
          </DropdownMenuCheckboxItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** B22c: "Preview on your phone" — a share link to this draft, with a QR code. */
function PhonePreviewButton({ documentId, enabled }: { documentId: string; enabled: boolean }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  return (
    <>
      <Hint label={enabled ? t('builderEditor.phone.hint') : t('builderEditor.phone.noAddress')}>
        <span tabIndex={enabled ? undefined : 0}>
          <Button type="button" variant="outline" size="icon" disabled={!enabled} onClick={() => setOpen(true)} aria-label={t('builderEditor.phone.label')} data-testid="phone-preview-button">
            <QrCodeIcon />
          </Button>
        </span>
      </Hint>
      {open && <PhonePreviewDialog documentId={documentId} onClose={() => setOpen(false)} />}
    </>
  )
}

const PHONE_PREVIEW_KINDS: ReadonlySet<string> = new Set(['page', 'header', 'footer', 'zone', 'product_layout'])

export function Toolbar({ canPublish, canSubmit = false, onSubmitReview, status, onRename, onPreview, onPublish, onDiscard, onHistory, onShowProblem, bangla = false, check, onCommandBox, onShortcuts, insights, abTests, previewAs = true, sample, readOnly = false, people, comments, onDownload, onMotionThemes, onPlayPage, ease }: ToolbarProps) {
  const t = useT()
  const document = useEditor((s) => s.document)
  const device = useEditor((s) => s.device)
  const setDevice = useEditor((s) => s.setDevice)
  const canUndo = useEditor((s) => s.history.past.length > 0) && !readOnly
  const canRedo = useEditor((s) => s.history.future.length > 0) && !readOnly
  const undo = useEditor((s) => s.undo)
  const redo = useEditor((s) => s.redo)
  const isPopup = document.kind === 'popup'
  const previewPrefs = usePreviewPrefs()

  return (
    <header aria-label={t('builderEditor.toolbar.label')} className="flex h-14 shrink-0 items-center gap-2 overflow-x-auto border-b bg-background px-2 [scrollbar-width:thin]">
      <Hint label={t('builderEditor.back.hint')}>
        <Button variant="ghost" size="icon" asChild>
          <Link to="/storefront/pages" aria-label={t('builderEditor.back.label')}>
            <ArrowLeftIcon />
          </Link>
        </Button>
      </Hint>
      <div className="flex min-w-0 flex-col">
        <TitleField title={document.title} canEdit={!readOnly} onRename={onRename} />
      </div>
      <span className="hidden truncate text-xs text-muted-foreground min-[1600px]:inline">{document.path}</span>

      <div className="mx-auto flex items-center gap-1" role="group" aria-label={t('builderEditor.device.group')}>
        {DEVICES.map(({ device: value, label, icon: Icon }) => (
          <Hint key={value} label={t('builderEditor.device.hint', { label: t(label), width: String(previewWidth(value, previewPrefs)) })}>
            <Button type="button" variant={device === value ? 'secondary' : 'ghost'} size="icon" aria-pressed={device === value} aria-label={t('builderEditor.device.view', { label: t(label) })} onClick={() => setDevice(value)} data-tour={value === 'mobile' ? 'phone' : undefined}>
              <Icon />
            </Button>
          </Hint>
        ))}
        {device !== 'desktop' && <PreviewSizeMenu device={device} />}
      </div>

      {people && people.length > 0 && <PresenceAvatars viewers={people} />}

      {bangla && <LocaleToggle />}
      {sample && <SamplePicker />}
      {previewAs && <PreviewAsMenu bangla={bangla} />}

      {onCommandBox && (
        <Hint label={t('builderEditor.cmdBox.hint', { mod: MOD })}>
          <Button type="button" variant="ghost" size="icon" aria-label={t('builderEditor.cmdBox.label')} aria-keyshortcuts={IS_MAC ? 'Meta+K' : 'Control+K'} onClick={onCommandBox} data-testid="command-box-button">
            <SearchIcon />
          </Button>
        </Hint>
      )}

      <div className="flex items-center gap-1">
        <Hint label={t('builderEditor.undo.hint', { mod: MOD })}>
          <Button type="button" variant="ghost" size="icon" aria-label={t('builderEditor.cmd.undo')} disabled={!canUndo} onClick={undo}>
            <Undo2Icon />
          </Button>
        </Hint>
        <Hint label={t('builderEditor.redo.hint', { mod: MOD })}>
          <Button type="button" variant="ghost" size="icon" aria-label={t('builderEditor.cmd.redo')} disabled={!canRedo} onClick={redo}>
            <Redo2Icon />
          </Button>
        </Hint>
      </div>

      <SaveStatus onShowProblem={onShowProblem} />
      {status}

      {(onMotionThemes || onPlayPage) && <MotionMenu onThemes={onMotionThemes} onPlayPage={onPlayPage} />}
      {insights && (
        <Hint label={t('builderEditor.insights.hint')}>
          <Button type="button" variant={insights.open ? 'secondary' : 'outline'} aria-pressed={insights.open} onClick={insights.onToggle} data-testid="insights-button">
            <ChartColumnIcon /> <span className="max-[1599px]:sr-only">{t('builderEditor.insights.label')}</span>
          </Button>
        </Hint>
      )}
      {comments && (
        <Hint label={t('builderEditor.comments.hint')}>
          <Button type="button" variant={comments.open ? 'secondary' : 'outline'} aria-pressed={comments.open} onClick={comments.onToggle} data-testid="comments-button">
            <MessageSquareIcon /> <span className="max-[1599px]:sr-only">{t('builderEditor.comments.label')}</span>
            {comments.count > 0 && (
              <span data-testid="comments-count" className="ml-0.5 rounded-full bg-blue-700 px-1.5 text-xs font-semibold text-white tabular-nums">
                <span aria-hidden>{comments.count}</span>
                <span className="sr-only">{t('builderEditor.comments.open', { count: comments.count })}</span>
              </span>
            )}
          </Button>
        </Hint>
      )}
      {abTests && (
        <Hint label={t('builderEditor.ab.hint')}>
          <Button type="button" variant={abTests.open ? 'secondary' : 'outline'} aria-pressed={abTests.open} onClick={abTests.onToggle} data-testid="ab-tests-button">
            <FlaskConicalIcon /> <span className="max-[1599px]:sr-only">{t('builderEditor.ab.label')}</span>
            {abTests.count > 0 && (
              <span data-testid="ab-tests-count" className="ml-0.5 rounded-full bg-primary px-1.5 text-xs font-semibold text-primary-foreground tabular-nums">
                <span aria-hidden>{abTests.count}</span>
                <span className="sr-only">{t('builderEditor.ab.count', { count: abTests.count })}</span>
              </span>
            )}
          </Button>
        </Hint>
      )}
      {check && (
        <Hint label={t('builderEditor.check.hint')}>
          <Button type="button" variant={check.open ? 'secondary' : 'outline'} aria-pressed={check.open} onClick={check.onToggle} data-testid="check-page-button">
            <ListChecksIcon /> <span className="max-[1599px]:sr-only">{t('builderEditor.cmd.check')}</span>
            {check.errors + check.warnings > 0 && (
              <span
                data-testid="check-badge"
                className={cn('ml-0.5 rounded-full px-1.5 text-xs font-semibold tabular-nums', check.errors > 0 ? 'bg-destructive text-white' : 'bg-amber-500 text-amber-950')}
              >
                <span aria-hidden>{check.errors + check.warnings}</span>
                <span className="sr-only">
                  {[check.errors > 0 && t('builderEditor.check.errors', { count: check.errors }), check.warnings > 0 && t('builderEditor.check.warnings', { count: check.warnings })].filter(Boolean).join(', ')}
                </span>
              </span>
            )}
          </Button>
        </Hint>
      )}
      <Hint label={document.preview_url ? (isPopup ? t('builderEditor.preview.popupHint') : t('builderEditor.cmd.previewHint')) : t('builderEditor.preview.noAddress')}>
        {/* A span keeps the tooltip working on the disabled button. */}
        <span tabIndex={document.preview_url ? undefined : 0}>
          <Button type="button" variant="outline" disabled={!document.preview_url} onClick={onPreview} aria-label={isPopup ? t('builderEditor.preview.onStore') : t('builderEditor.preview.draft')}>
            <ExternalLinkIcon /> <span className="max-[1599px]:sr-only">{isPopup ? t('builderEditor.preview.onStore') : t('builderEditor.cmd.preview')}</span>
          </Button>
        </span>
      </Hint>
      {PHONE_PREVIEW_KINDS.has(document.kind) && <PhonePreviewButton documentId={document.id} enabled={!!document.preview_url} />}
      {!canPublish && canSubmit ? (
        <Hint label={readOnly ? t('builderEditor.readOnly') : t('builderEditor.cmd.submitHint')}>
          <Button type="button" onClick={onSubmitReview} disabled={readOnly} data-tour="publish">
            <SendIcon /> {t('builderEditor.cmd.submit')}
          </Button>
        </Hint>
      ) : (
        <Hint label={readOnly ? t('builderEditor.readOnly') : canPublish ? t('builderEditor.publish.hint') : t('builderEditor.publish.noPermission')}>
          <span tabIndex={canPublish && !readOnly ? undefined : 0}>
            <Button type="button" disabled={!canPublish || readOnly} onClick={onPublish} data-tour="publish">
              <RocketIcon /> {t('builderEditor.cmd.publish')}
            </Button>
          </span>
        </Hint>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="ghost" size="icon" aria-label={t('builderEditor.more')} title={t('builderEditor.more')}>
            <EllipsisIcon />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem onSelect={onHistory}>
            <HistoryIcon /> {t('builderEditor.cmd.history')}
          </DropdownMenuItem>
          <DropdownMenuItem disabled={!document.published || readOnly} onSelect={onDiscard} className={cn((!document.published || readOnly) && 'opacity-50')}>
            <UndoDotIcon /> {t('builderEditor.discard.confirm')}
          </DropdownMenuItem>
          {onDownload && (
            <DropdownMenuItem onSelect={onDownload}>
              <DownloadIcon /> {t('builderEditor.download')}
            </DropdownMenuItem>
          )}
          {ease && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuCheckboxItem checked={ease.easy} onCheckedChange={(checked) => ease.onEasy(checked === true)} data-testid="easy-mode-toggle">
                <WandSparklesIcon /> {t('builderEditor.easyMode')}
              </DropdownMenuCheckboxItem>
              <DropdownMenuItem onSelect={ease.onTour} data-testid="take-tour">
                <CompassIcon /> {t('builderEditor.cmd.tour')}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={ease.onResetTips} data-testid="reset-tips">
                <LightbulbIcon /> {t('builderEditor.cmd.resetTips')}
              </DropdownMenuItem>
            </>
          )}
          {onShortcuts && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={onShortcuts}>
                <KeyboardIcon /> {t('builderEditor.cmd.shortcuts')}
                <DropdownMenuShortcut>?</DropdownMenuShortcut>
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  )
}
