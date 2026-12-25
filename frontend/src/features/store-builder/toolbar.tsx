import { useId, useState, type ComponentProps, type ReactNode } from 'react'
import { toast } from 'sonner'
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
  LaptopIcon,
  MonitorIcon,
  Redo2Icon,
  RocketIcon,
  SmartphoneIcon,
  TabletIcon,
  Undo2Icon,
  UndoDotIcon,
  CheckIcon,
  SendIcon,
  KeyboardIcon,
  SearchIcon,
  LockIcon,
  DownloadIcon,
  SparklesIcon,
  PlayIcon,
  CompassIcon,
  LightbulbIcon,
  WandSparklesIcon,
  ChevronDownIcon,
  ChevronsUpDownIcon,
  QrCodeIcon,
  EyeIcon,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuShortcut, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Switch } from '@/components/ui/switch'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { AdminMessageKey } from '@/i18n/types'
import { useT } from '@/i18n/use-i18n'
import { cn } from '@/lib/utils'
import { viewOf, type View } from './inspector/style-model'
import { isAppDocument, PAGE_DESIGNS_PATH } from './app-document'
import { problemCount } from './autosave'
import { DEVICE_WIDTHS } from './canvas-config'
import { LAPTOP_WIDTHS, PHONE_WIDTHS, previewWidth, setPreviewPrefs, TABLET_WIDTHS, turnedWidth, usePreviewPrefs } from './preview-size'
import { IS_MAC, useRelativeTime } from './format'
import { EDIT_LOCALES } from './inline-edit'
import { isDirty, useEditor, type SaveState } from './store'
import { PreviewAsMenu } from './audience/preview-as-menu'
import { PresenceAvatars } from './collab/presence-ui'
import type { Viewer } from './collab/collab-api'
import { LoadingBlock, onDemand } from './on-demand'
import { useCanvasZoom } from './canvas-zoom'
import { SectionTitle } from './panel-header'

/** B23a: loaded when first opened. */
const PhonePreviewDialog = onDemand(() => import('./phone-preview').then((m) => m.PhonePreviewDialog))

const DEVICES: { device: View; label: AdminMessageKey; icon: typeof MonitorIcon }[] = [
  { device: 'desktop', label: 'builderEditor.device.desktop', icon: MonitorIcon },
  { device: 'laptop', label: 'builderEditor.device.laptop', icon: LaptopIcon },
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

/**
 * R11: a toolbar button that can't be used now (`reason`) stays focusable itself — no wrapper tab
 * stop without a name. It keeps its name, is `aria-disabled` with the reason as its description,
 * and pressing it shows the reason. The tooltip around it keeps working.
 */
function ReasonButton({ reason, onClick, className, children, ...props }: ComponentProps<typeof Button> & { reason: string | null }) {
  const id = useId()
  return (
    <Button
      {...props}
      aria-disabled={reason ? true : undefined}
      aria-describedby={reason ? id : undefined}
      onClick={reason ? () => toast.info(reason) : onClick}
      className={[className, reason ? 'cursor-not-allowed opacity-50' : ''].filter(Boolean).join(' ') || undefined}
    >
      {children}
      {reason && (
        <span id={id} hidden>
          {reason}
        </span>
      )}
    </Button>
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
          <Button type="button" variant="ghost" size="xs" className="-ml-2 text-destructive" onClick={onShowProblem} title={t('builderEditor.save.showProblem')}>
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
    <p role="status" aria-live="polite" data-testid="save-status" className="flex h-4 max-w-60 min-w-0 items-center gap-1.5 truncate text-xs text-muted-foreground">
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

  if (!canEdit) return <h1 className="truncate text-sm leading-7 font-semibold">{title}</h1>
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
      className="-ml-2 h-7 w-44 border-transparent bg-transparent px-2 font-semibold shadow-none hover:border-input focus-visible:border-input min-[1440px]:w-56"
    />
  )
}

const AppPageList = onDemand(() => import('./app-page-list').then((m) => m.AppPageList), <LoadingBlock className="m-3 h-60" />)

/** U4: from one admin page's design to another's, without the way over the list of pages. */
function AppPagePicker({ current }: { current: string }) {
  const t = useT()
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Hint label={t('appDesigns.pick.hint')}>
        <PopoverTrigger asChild>
          <Button type="button" variant="ghost" size="icon-sm" aria-label={t('appDesigns.pick.label')} data-testid="app-page-picker">
            <ChevronsUpDownIcon />
          </Button>
        </PopoverTrigger>
      </Hint>
      <PopoverContent align="start" className="w-96 p-0">
        <AppPageList current={current} onDone={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  )
}

type ToolbarProps = {
  canPublish: boolean
  /** U1: the live admin page an application page's design is for (editor's adminPageUrl). */
  livePage?: string | null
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
  /** B12: opens the command box (Ctrl/Cmd+K). */
  onCommandBox?: () => void
  /** B12: opens the keyboard shortcut sheet (?). */
  onShortcuts?: () => void
  /** B13: "Preview as" a shopper (audiences); false = no control (e.g. compare screens). Default on. */
  previewAs?: boolean
  /** B14: show a store page design's "Preview with" sample picker (a flag, not an element: an inline element prop kept the React Compiler from optimizing the editor). */
  sample?: boolean
  /** B16: someone else is editing — undo, redo, renaming, publishing and discarding are off. */
  readOnly?: boolean
  /** B16: the other people on the page (avatars). */
  people?: Viewer[]
  /** B16: ⋯ "Download a copy (.json)"; absent = not offered. */
  onDownload?: () => void
  /** B18: opens the Motion themes dialog; absent = no Motion button. */
  onMotionThemes?: () => void
  /** B18 (editor A): "▶ Play page" plays every entrance on the canvas, top to bottom; absent = no Preview motion / Play page. */
  onPlayPage?: () => void
  /** B21: ⋯ "Easy mode — fewer controls", "Take the tour" and "Reset tips"; absent = not offered. */
  ease?: { easy: boolean; onEasy: (on: boolean) => void; onTour?: () => void; onResetTips: () => void }
}

/**
 * B18: Motion themes…, "Preview motion" (loops, text effects and moving dividers run on the canvas while
 * on; not saved) and "Play page" (every entrance, top to bottom). B23b: a part of the View menu.
 */
function MotionControls({ onThemes, onPlayPage }: { onThemes?: () => void; onPlayPage?: () => void }) {
  const t = useT()
  const on = useEditor((s) => s.previewMotion)
  const setOn = useEditor((s) => s.setPreviewMotion)
  return (
    <section className="flex flex-col gap-2" aria-label={t('builderEditor.motion.label')}>
      <SectionTitle>{t('builderEditor.motion.label')}</SectionTitle>
      {onPlayPage && (
        <label className="flex h-8 items-center justify-between gap-2 text-sm">
          {t('builderEditor.motion.preview')}
          <Switch checked={on} onCheckedChange={setOn} data-testid="preview-motion-toggle" />
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        {onThemes && (
          <Button type="button" variant="outline" size="sm" onClick={onThemes} data-testid="motion-themes-button">
            <SparklesIcon /> {t('builderEditor.motion.themes')}
          </Button>
        )}
        {onPlayPage && (
          <Button type="button" variant="outline" size="sm" onClick={onPlayPage} data-testid="play-page-button">
            <PlayIcon /> {t('builderEditor.motion.playPage')}
          </Button>
        )}
      </div>
    </section>
  )
}

/** B10: "Edit in: English | বাংলা" — the language the canvas shows and edits. B24a: a chip on the toolbar itself (stores with Bangla). */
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
    <div role="group" aria-label={t('builderEditor.locale.group')} className="flex items-center gap-0.5 rounded-lg border p-0.5" data-testid="edit-locale">
      <span className="hidden px-1.5 text-xs text-muted-foreground min-[1440px]:inline" aria-hidden>
        {t('builderEditor.locale.chip')}
      </span>
      {EDIT_LOCALES.map(({ value, label, lang }) => (
        <Hint key={value} label={value === 'bn' ? t('builderEditor.locale.bnTitle') : t('builderEditor.locale.enTitle')}>
          <Button type="button" size="sm" variant={locale === value ? 'secondary' : 'ghost'} lang={lang} aria-pressed={locale === value} onClick={() => setLocale(value)}>
            {label}
          </Button>
        </Hint>
      ))}
    </div>
  )
}

/** B23b: one "View" menu for how the canvas is shown — Preview as, the sample and Motion (B24a: Edit in is a toolbar chip). */
function ViewMenu({ bangla, previewAs, sample, always, onMotionThemes, onPlayPage }: { bangla: boolean; previewAs: boolean; sample: boolean; /** U1: an admin page has the dark preview only. */ always: boolean; onMotionThemes?: () => void; onPlayPage?: () => void }) {
  const t = useT()
  const shopper = useEditor((s) => s.previewAs) !== null
  const motionOn = useEditor((s) => s.previewMotion)
  const motion = Boolean(onMotionThemes || onPlayPage)
  const darkOn = usePreviewPrefs().dark === true
  if (!previewAs && !sample && !motion && !always) return null
  // The canvas differs from the live page while a shopper preview, moving parts or the dark preview are on.
  const on = (previewAs && shopper) || motionOn || darkOn
  return (
    <Popover>
      <Hint label={t('builderEditor.view.hint')}>
        <PopoverTrigger asChild>
          <Button type="button" variant={on ? 'secondary' : 'ghost'} aria-label={on ? t('builderEditor.view.on') : t('builderEditor.view.label')} data-testid="view-menu-button">
            <EyeIcon /> {t('builderEditor.view.label')}
            {on && <span className="size-1.5 rounded-full bg-primary" aria-hidden />}
            <ChevronDownIcon aria-hidden />
          </Button>
        </PopoverTrigger>
      </Hint>
      <PopoverContent align="center" className="flex w-72 flex-col gap-4" data-testid="view-menu">
        {(previewAs || sample) && (
          <section className="flex flex-col items-start gap-2">
            <SectionTitle as="p">{t('builderTools.preview.title')}</SectionTitle>
            {previewAs && <PreviewAsMenu bangla={bangla} />}
            {sample && <SamplePicker />}
          </section>
        )}
        {motion && <MotionControls onThemes={onMotionThemes} onPlayPage={onPlayPage} />}
        {/* D1: the store's dark colours on the canvas (remembered in this browser; not saved). */}
        <label className="flex h-8 items-center justify-between gap-2 text-sm">
          {t(always ? 'appDesigns.dark' : 'storeTheme.darkMode.previewCanvas')}
          <Switch checked={darkOn} onCheckedChange={(dark) => setPreviewPrefs({ dark })} data-testid="preview-dark-toggle" />
        </label>
      </PopoverContent>
    </Popover>
  )
}

/** B23b: the canvas's fit scale ("49 %"); the canvas always fits the space, so this is a readout only. */
function ZoomReadout() {
  const t = useT()
  const percent = String(Math.round(useCanvasZoom() * 100))
  return (
    <p className="w-12 text-center text-xs text-muted-foreground tabular-nums" title={t('builderEditor.zoom.hint')} data-testid="canvas-zoom">
      <span className="sr-only">{t('builderEditor.zoom.label', { percent })}</span>
      <span aria-hidden>{percent} %</span>
    </p>
  )
}

const SIZES = {
  mobile: { widths: PHONE_WIDTHS, pref: 'phone', hint: 'builderEditor.size.phoneHint', title: 'builderEditor.size.phoneWidth' },
  tablet: { widths: TABLET_WIDTHS, pref: 'tablet', hint: 'builderEditor.size.tabletHint', title: 'builderEditor.size.tabletWidth' },
  laptop: { widths: LAPTOP_WIDTHS, pref: 'laptop', hint: 'builderEditor.size.laptopHint', title: 'builderEditor.size.laptopWidth' },
} as const

/** B22c: the width inside Mobile / Tablet view, turned sideways, the device frame and (phones) small tap targets. U3: a laptop's width. */
function PreviewSizeMenu({ device }: { device: 'mobile' | 'tablet' | 'laptop' }) {
  const t = useT()
  const prefs = usePreviewPrefs()
  const phone = device === 'mobile'
  const width = previewWidth(device, prefs)
  const usual = DEVICE_WIDTHS[device]
  const size = SIZES[device]
  return (
    <DropdownMenu>
      <Hint label={t(size.hint)}>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="ghost" size="sm" className="h-8 px-2 tabular-nums" aria-label={t('builderEditor.size.label', { width: String(width) })} data-testid="preview-size-button">
            {width} px <ChevronDownIcon aria-hidden />
          </Button>
        </DropdownMenuTrigger>
      </Hint>
      <DropdownMenuContent align="center" className="w-max">
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">{t(size.title)}</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={String(prefs[size.pref])} onValueChange={(value) => setPreviewPrefs({ [size.pref]: Number(value) })}>
          {size.widths.map((w) => (
            <DropdownMenuRadioItem key={w} value={String(w)}>
              {w === usual ? t('builderEditor.size.widthUsual', { width: String(w) }) : `${w} px`}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        {device !== 'laptop' && <DropdownMenuSeparator />}
        {phone && (
          <DropdownMenuCheckboxItem checked={prefs.turned} onCheckedChange={(checked) => setPreviewPrefs({ turned: checked === true })}>
            {t('builderEditor.size.turn', { width: String(turnedWidth(prefs.phone)) })}
          </DropdownMenuCheckboxItem>
        )}
        {device !== 'laptop' && (
          <DropdownMenuCheckboxItem checked={prefs.frame[device]} onCheckedChange={(checked) => setPreviewPrefs({ frame: { ...prefs.frame, [device]: checked === true } })}>
            {phone ? t('builderEditor.size.phoneFrame') : t('builderEditor.size.tabletFrame')}
          </DropdownMenuCheckboxItem>
        )}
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
        <ReasonButton type="button" variant="outline" size="icon" reason={enabled ? null : t('builderEditor.phone.noAddress')} onClick={() => setOpen(true)} aria-label={t('builderEditor.phone.label')} data-testid="phone-preview-button">
          <QrCodeIcon />
        </ReasonButton>
      </Hint>
      {open && <PhonePreviewDialog documentId={documentId} onClose={() => setOpen(false)} />}
    </>
  )
}

const PHONE_PREVIEW_KINDS: ReadonlySet<string> = new Set(['page', 'header', 'footer', 'zone', 'product_layout'])

/**
 * B23b: three zones — the page (back, title, save status) | the canvas (devices, width, zoom, View) |
 * the actions (undo / redo, chips, Preview, phone QR, Publish, ⋯). Fits 1280 px; below 1440 px some
 * labels collapse to icons (their tooltips say what they do).
 */
export function Toolbar({ canPublish, canSubmit = false, onSubmitReview, status, onRename, onPreview, onPublish, onDiscard, onHistory, onShowProblem, bangla = false, onCommandBox, onShortcuts, previewAs = true, sample = false, readOnly = false, people, onDownload, onMotionThemes, onPlayPage, ease, livePage = null }: ToolbarProps) {
  const t = useT()
  const document = useEditor((s) => s.document)
  const device = useEditor(viewOf)
  const setDevice = useEditor((s) => s.setDevice)
  const canUndo = useEditor((s) => s.history.past.length > 0) && !readOnly
  const canRedo = useEditor((s) => s.history.future.length > 0) && !readOnly
  const undo = useEditor((s) => s.undo)
  const redo = useEditor((s) => s.redo)
  const isPopup = document.kind === 'popup'
  // U1: an application page's design: back to the list of admin pages, and the page itself (`livePage`) instead of a store preview.
  const app = isAppDocument(document)
  const path = document.path ?? livePage
  const publishHint = t(app ? 'appDesigns.publishHint' : 'builderEditor.publish.hint')
  const previewPrefs = usePreviewPrefs()

  return (
    <header aria-label={t('builderEditor.toolbar.label')} className="flex h-14 shrink-0 items-center gap-3 border-b bg-background px-2">
      <div className="flex min-w-0 flex-1 basis-0 items-center gap-1">
        <Hint label={t(app ? 'appDesigns.back' : 'builderEditor.back.hint')}>
          <Button variant="ghost" size="icon" asChild>
            <Link to={app ? PAGE_DESIGNS_PATH : '/storefront/pages'} aria-label={t(app ? 'appDesigns.back' : 'builderEditor.back.label')}>
              <ArrowLeftIcon />
            </Link>
          </Button>
        </Hint>
        <div className="flex min-w-0 flex-col">
          <TitleField title={document.title} canEdit={!readOnly} onRename={onRename} />
          <div className="flex min-w-0 items-center gap-1.5">
            <SaveStatus onShowProblem={onShowProblem} />
            {path && <span className="hidden truncate text-xs text-muted-foreground min-[1600px]:inline">· {path}</span>}
          </div>
        </div>
        {app && <AppPagePicker current={document.key} />}
      </div>

      <div className="flex shrink-0 items-center gap-1">
        <div className="flex items-center gap-0.5 rounded-lg border p-0.5" role="group" aria-label={t('builderEditor.device.group')}>
          {DEVICES.map(({ device: value, label, icon: Icon }) => (
            <Hint key={value} label={t('builderEditor.device.hint', { label: t(label), width: String(previewWidth(value, previewPrefs)) })}>
              <Button type="button" variant={device === value ? 'secondary' : 'ghost'} size="icon-sm" aria-pressed={device === value} aria-label={t('builderEditor.device.view', { label: t(label) })} onClick={() => setDevice(value)} data-tour={value === 'mobile' ? 'phone' : undefined}>
                <Icon />
              </Button>
            </Hint>
          ))}
        </div>
        {device !== 'desktop' && <PreviewSizeMenu device={device} />}
        <ZoomReadout />
        {bangla && <LocaleToggle />}
        <ViewMenu bangla={bangla} previewAs={previewAs} sample={sample} always={app} onMotionThemes={onMotionThemes} onPlayPage={onPlayPage} />
      </div>

      <div className="flex flex-1 basis-0 items-center justify-end gap-1">
        {people && people.length > 0 && <PresenceAvatars viewers={people} />}
        {onCommandBox && (
          <Hint label={t('builderEditor.cmdBox.hint', { mod: MOD })}>
            <Button type="button" variant="ghost" size="icon" aria-label={t('builderEditor.cmdBox.label')} aria-keyshortcuts={IS_MAC ? 'Meta+K' : 'Control+K'} onClick={onCommandBox} data-testid="command-box-button">
              <SearchIcon />
            </Button>
          </Hint>
        )}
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
        {status}
        {app ? (
          livePage && (
            <Hint label={t('appDesigns.openHint')}>
              <Button variant="outline" asChild>
                <a href={livePage} target="_blank" rel="noopener">
                  <ExternalLinkIcon /> <span className="max-[1439px]:sr-only">{t('appDesigns.open')}</span>
                </a>
              </Button>
            </Hint>
          )
        ) : (
          <Hint label={document.preview_url ? (isPopup ? t('builderEditor.preview.popupHint') : t('builderEditor.cmd.previewHint')) : t('builderEditor.preview.noAddress')}>
            <ReasonButton type="button" variant="outline" reason={document.preview_url ? null : t('builderEditor.preview.noAddress')} onClick={onPreview} aria-label={isPopup ? t('builderEditor.preview.onStore') : t('builderEditor.preview.draft')}>
              <ExternalLinkIcon /> <span className="max-[1439px]:sr-only">{isPopup ? t('builderEditor.preview.onStore') : t('builderEditor.cmd.preview')}</span>
            </ReasonButton>
          </Hint>
        )}
        {PHONE_PREVIEW_KINDS.has(document.kind) && <PhonePreviewButton documentId={document.id} enabled={!!document.preview_url} />}
        {!canPublish && canSubmit ? (
          <Hint label={readOnly ? t('builderEditor.readOnly') : t('builderEditor.cmd.submitHint')}>
            <Button type="button" onClick={onSubmitReview} disabled={readOnly} data-tour="publish">
              <SendIcon /> {t('builderEditor.cmd.submit')}
            </Button>
          </Hint>
        ) : (
          <Hint label={readOnly ? t('builderEditor.readOnly') : canPublish ? publishHint : t('builderEditor.publish.noPermission')}>
            <ReasonButton type="button" reason={readOnly ? t('builderEditor.readOnly') : canPublish ? null : t('builderEditor.publish.noPermission')} onClick={onPublish} data-tour="publish">
              <RocketIcon /> {t('builderEditor.cmd.publish')}
            </ReasonButton>
          </Hint>
        )}
        <DropdownMenu>
          <Hint label={t('builderEditor.more')}>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="ghost" size="icon" aria-label={t('builderEditor.more')}>
                <EllipsisIcon />
              </Button>
            </DropdownMenuTrigger>
          </Hint>
          <DropdownMenuContent align="end" className="w-max max-w-72">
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
                {ease.onTour && (
                  <DropdownMenuItem onSelect={ease.onTour} data-testid="take-tour">
                    <CompassIcon /> {t('builderEditor.cmd.tour')}
                  </DropdownMenuItem>
                )}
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
      </div>
    </header>
  )
}
