import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { useBlocker, useNavigate, useSearchParams } from 'react-router'
import {
  closestCenter,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  pointerWithin,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragMoveEvent,
  type DragStartEvent,
  type KeyboardCoordinateGetter,
} from '@dnd-kit/core'
import { useQueryClient } from '@tanstack/react-query'
import { ChartColumnIcon, FlaskConicalIcon, GlobeIcon, InfoIcon, LayersIcon, LayoutTemplateIcon, ListChecksIcon, MessageSquareIcon, PaletteIcon, PlusIcon, SlidersHorizontalIcon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useCurrentUserQuery } from '@/features/auth/api'
import { errorMessage } from '@/i18n/api-errors'
import { translate, useT } from '@/i18n/use-i18n'
import { useStoreFonts } from '@/features/storefront/api'
import { useCanvasBootstrap } from './checkout-canvas'
import { useCan } from '@/features/auth/use-auth'
import { ApiError } from '@/lib/api/client'
import type { CanvasProduct, SmallTarget } from '@/storefront/builder/canvas/protocol'
import type { CanvasThemeSettings } from '@/storefront/builder/canvas/theme-override'
import type { RenderSection } from '@/storefront/builder/types'
import { AddPanel } from './add-panel'
import { elementsShowingBanners, replaceBanner, requestBannerEdit } from './banner-refs'
import {
  builderAdminKeys,
  discardDraft,
  fetchDocument,
  fetchDocuments,
  renameDocument,
  restoreVersion,
  saveDraft,
  setPopupActive,
  type CanvasContext,
  type DocumentDetail,
  type ElementsMetadata,
} from './api'
import { cancelSchedule, withdrawReview, type VersionEntry } from './publishing-api'
import { formatStoreTime } from './publishing/schedule-time'
import { ReviewChip, ScheduleChip } from './publishing/status-chips'
import { canvasSurroundings } from './publishing/surroundings'
import { AppDesignContext } from './app-design-context'
import { appPartName, partTiles } from './app-parts-edit'
import { adminPageUrl, appPageOf, canvasUrlOf, isAppDocument } from './app-document'
import { ProductPreviewPicker, type PreviewChoice } from './product-preview'
import { entryTitle } from './publishing/version-names'
import type { CompareSupport } from './publishing/versions-panel'
import { Autosave } from './autosave'
import { CanvasFrame, type CanvasEditMessage, type CanvasHandle, type NodeUpload, type SpacingTarget } from './canvas-frame'
import { useInsights } from './insights/use-insights'
import { useExperimentsUi } from './experiments/experiments-context'
import { ExperimentsProvider } from './experiments/experiments-provider'
import { canHaveExperiments, experimentsOf } from './experiments/experiments-model'
import { useCanvasArms } from './experiments/use-canvas-arms'
import { usePageCheck } from './use-page-check'
import { applyTextEdit, firstInlineField } from './inline-edit'
import { dropTargetOf, pictureFileProblem, setNodePicture, uploadErrorMessage, uploadPicture } from './media-upload'
import { useFileDrop } from './use-file-drop'
import { useLockNotes } from './use-lock-notes'
import { canMark, isLocked, lockOf } from './item-marks'
import { RenameDialog } from './item-mark-ui'
import type { PageCheckFix, PageCheckIssue, PageCheckTab } from './page-check'
import { applyPageCheckFix } from './page-check-fix'
import { hasSpacingHandles, setSpacing, spacingAt } from './spacing-drag'
import type { ResizePhase, ResizeRow } from './column-handles'
import { resetColumnWidth, resizeColumns, setColumnWidth } from './column-resize'
import { EditorUiContext, nodeLabel, nodeName, useCommands, useEditorUi, type EditorUi } from './commands'
import { PhoneStacksProvider, phoneStacksIn, usePhoneStacks } from './phone-stacks'
import { ElementIcon } from './element-icon'
import { globalKeys, useGlobalEntries } from './global-api'
import { GlobalDocBar, GlobalDocPanel, GlobalRefPanel, GlobalSectionsPanel } from './global-panel'
import { expandGlobals, globalContextFor, globalRefOf, isGlobalRef, mergedDeviceOrder, referencedGlobals } from './global-sections'
import { documentTemplate, elementContext, isProductZone, kindInfo, productPreviewUrl } from './document-kind'
import { TemplateSampleContext, useTemplateSampleState } from './template-sample-state'
import { hasSamplePicker, templateLivePath } from './store-pages-api'
import { CHECKOUT_FIELD_KINDS } from './inspector/checkout-model'
import { computeDropTarget, layerDropTarget, sameDrop, sameTarget, type Dragged, type DropResult } from './drop-targets'
import { Inspector, withSeo } from './inspector'
import { withScrollProgress } from './inspector/b19-scroll'
import { BREAKPOINT, DEVICE_LABEL, viewOf, widthAt } from './inspector/style-model'
import { flattenLayers } from './layers'
import { LayersPanel, type LayerIndicator } from './layers-panel'
import { MiniToolbar } from './mini-toolbar'
import { elementsShowingMenu, toRenderTree } from './render-tree'
import { hiddenMainNodes } from './store-page-core'
import { useAudienceBadges } from './audience/badges'
import { usePreviewContext } from './audience/use-preview'
import { noteLocked, useEditor, useEditorStoreApi, useSelectedIds } from './store'
import { selectedNodes } from './selection'
import { useCommandItems, type CommandActions } from './use-command-items'
import { canCopySectionsFrom } from './copy-to-pages-api'
import { useUndoMemory } from './undo-memory'
import { deviceView, resolveDeviceDrop } from './device-drop'
import { spacingGuides } from './snapping'
import { useSiteStyles } from './use-site-styles'
import { useAiSwitch } from './inspector/ai-writer-api'
import { applyPageTranslations } from './inspector/ai-writer-page'
import { usePublishFlow } from './publishing/use-publish-flow'
import { Toolbar } from './toolbar'
import { InspectorDock, LeftRail, RAIL_BADGE, type RailEntry, type RailItem } from './left-rail'
import { isNarrowScreen, isTabletWindow, readInspectorFolded, writeInspectorFolded } from './panel-layout'
import { hiddenOnDevice } from './device-hidden'
import { PanelHeader } from './panel-header'
import { isOrderDevice } from './device-order-edit'
import { findNode, setColumnPreset, setNode, type DropTarget } from './tree'
import { naturalPartTarget } from './page-parts-edit'
import { useTemplateInserter, type TemplateInserter } from './templates/use-insert-template'
import { insertSections } from './templates/model'
import { TemplatePreviewBar } from './templates/preview-bar'
import type { BuilderContent, BuilderNode, Column, Device, DocumentSection, InnerRowElement, Section } from '@/storefront/builder/types'
import { usePreviewData } from './use-preview-data'
import { readPopupSettings } from './popup-model'
import { downloadExport } from './collab/collab-api'
import { anchorIn, hitNode, isOpen, KEYBOARD_ANCHOR, otherViewers } from './collab/collab-model'
import type { CommentPinLayer } from './collab/comment-pins'
import { PresenceBanner } from './collab/presence-ui'
import { useComments } from './collab/use-comments'
import { noteBlocked, usePresence } from './collab/use-presence'
import { MotionUiContext, useMotionStudio } from './timeline/motion-ui'
import { LayoutUiContext, useLayoutStudio } from './building/layout-ui'
import { NextStripHost } from './building/next-strip-host'
import type { NextStripPlace } from './building/next-strip'
import { useNextSections } from './building/use-next-sections'
import { EaseContext, useEase } from './easy/ease-context'
import { easyHidesFix } from './easy/ease-store'
import { CanvasTips } from './easy/tips'
import { Later, LoadingBlock, onDemand, whenIdle } from './on-demand'
import { NodeContextMenu, type NodeMenuState } from './node-menu'
import { OpenNodeMenuContext, type MenuPoint } from './node-menu-context'

/*
 * B23a: loaded on first use (own chunks) — dialogs, the command box, the side panels. The editor
 * opens with the toolbar, Add / Layers, the canvas and the inspector only.
 */
/** CB4, OP1: elements a second click opens into their own parts. */
const OPENS_INTO_PARTS: ReadonlySet<string> = new Set(['checkout_body', 'order_summary', 'cart_body', 'blog_post_body', 'not_found_message'])
const panelLoading = <LoadingBlock className="m-4 h-64" />
const PublishDialog = onDemand(() => import('./dialogs').then((m) => m.PublishDialog))
const LinkPrompt = onDemand(() => import('./dialogs').then((m) => m.LinkPrompt))
const ConflictDialog = onDemand(() => import('./dialogs').then((m) => m.ConflictDialog))
const LeaveDialog = onDemand(() => import('./dialogs').then((m) => m.LeaveDialog))
// B24b: the page check's "Translate with AI" (whole page to Bangla).
const TranslatePageDialog = onDemand(() => import('./inspector/ai-writer-page-dialog').then((m) => m.TranslatePageDialog))
const MakeGlobalDialog = onDemand(() => import('./global-dialogs').then((m) => m.MakeGlobalDialog))
const DetachConfirm = onDemand(() => import('./global-dialogs').then((m) => m.DetachConfirm))
const CopyToPagesDialog = onDemand(() => import('./copy-to-pages').then((m) => m.CopyToPagesDialog))
const SaveTemplateDialog = onDemand(() => import('./templates/save-template-dialog').then((m) => m.SaveTemplateDialog))
const ShortcutSheet = onDemand(() => import('./shortcut-sheet').then((m) => m.ShortcutSheet))
const CommandBox = onDemand(() => import('./command-box').then((m) => m.CommandBox))
const SiteStylesDrawer = onDemand(() => import('./site-styles').then((m) => m.SiteStylesDrawer))
const MediaPicker = onDemand(() => import('@/features/media/components/media-picker').then((m) => m.MediaPicker))
const AddressDialog = onDemand(() => import('./collab/address-dialog').then((m) => m.AddressDialog))
const VersionHistoryDialog = onDemand(() => import('./publishing/versions-panel').then((m) => m.VersionHistoryDialog))
const ReviewScreen = onDemand(() => import('./publishing/review-dialogs').then((m) => m.ReviewScreen))
const SubmitReviewDialog = onDemand(() => import('./publishing/review-dialogs').then((m) => m.SubmitReviewDialog))
const MotionThemesDialog = onDemand(() => import('./timeline/motion-themes-dialog').then((m) => m.MotionThemesDialog))
const MotionTimelinePanel = onDemand(() => import('./timeline/motion-timeline').then((m) => m.MotionTimelinePanel))
const LayoutVariantsPanel = onDemand(() => import('./building/layout-panel').then((m) => m.LayoutVariantsPanel))
const GuidedTour = onDemand(() => import('./easy/guided-tour').then((m) => m.GuidedTour))
const CheckPanel = onDemand(() => import('./check-panel').then((m) => m.CheckPanel), panelLoading)
const InsightsPanel = onDemand(() => import('./insights/insights-panel').then((m) => m.InsightsPanel), panelLoading)
const ExperimentsPanel = onDemand(() => import('./experiments/experiments-panel').then((m) => m.ExperimentsPanel), panelLoading)
const CommentsPanel = onDemand(() => import('./collab/comments-panel').then((m) => m.CommentsPanel), panelLoading)
const TemplatesPanel = onDemand(() => import('./templates/templates-panel').then((m) => m.TemplatesPanel), panelLoading)

/*
 * The full-screen store builder editor (B2): toolbar, Add / Layers panel, canvas, inspector;
 * drag and drop (dnd-kit) across the canvas iframe and the layers tree; keyboard shortcuts;
 * autosave with its conflict dialog; the unsaved-change guard.
 */

/** The canvas language by default: base texts are the source language; Bangla is a translation (B10: "Edit in"). */
export const EDITOR_LOCALE = 'en'

const AUTOSCROLL_EDGE = 48

/** Said when something inside a drawn global section is edited here (read when shown: the admin's language). */
const globalNote = () => translate('builderEditor.global.note')

/** Calls the canvas handle when it is mounted. */
function onCanvas(canvas: RefObject<CanvasHandle | null>, run: (handle: CanvasHandle) => void) {
  if (canvas.current) run(canvas.current)
}

/** B12: a dialog opened from a key pressed in the canvas gets the focus (the canvas iframe keeps it otherwise). */
function takeFocusFromCanvas() {
  const active = document.activeElement
  if (active instanceof HTMLIFrameElement) {
    window.focus()
    active.blur()
  }
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  if (target.closest('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]')) return true
  return target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement
}

/** Keyboard dragging in Layers: one row (32 px) per arrow press. */
const LAYER_ROW = 32
const layerKeyboardCoordinates: KeyboardCoordinateGetter = (event, { currentCoordinates }) => {
  if (event.code === 'ArrowUp' || event.key === 'ArrowUp') return { ...currentCoordinates, y: currentCoordinates.y - LAYER_ROW }
  if (event.code === 'ArrowDown' || event.key === 'ArrowDown') return { ...currentCoordinates, y: currentCoordinates.y + LAYER_ROW }
  return undefined
}

/**
 * B22c: sensor options made once — a new options object each render made dnd-kit's context new,
 * and every Layers row (each a draggable) drew again on every keystroke.
 */
const POINTER_SENSOR = { activationConstraint: { distance: 5 } }
const KEYBOARD_SENSOR = { coordinateGetter: layerKeyboardCoordinates }

/** B16: a sensor that never starts a drag, for while someone else edits the page. */
class NoDragSensor extends PointerSensor {
  static override activators: typeof PointerSensor.activators = []
}

/**
 * B22a: read-only keeps a sensor list of the same length (dnd-kit's setup effect depends on each
 * sensor; an empty list changed its size and React warned).
 */
const NO_SENSORS: ReturnType<typeof useSensors> = [
  { sensor: NoDragSensor, options: {} },
  { sensor: NoDragSensor, options: {} },
]

const collision: CollisionDetection = (args) => (args.pointerCoordinates ? pointerWithin(args) : closestCenter(args))

type EditorProps = {
  registry: ElementsMetadata
  canvasContext: CanvasContext
  /** For tests: a different save / fetch. */
  autosaveOverrides?: { save?: typeof saveDraft; fetchDocument?: typeof fetchDocument; delay?: number }
}

export function Editor({ registry, canvasContext, autosaveOverrides }: EditorProps) {
  const store = useEditorStoreApi()
  const can = useCan()
  // U1: the design of an application page has its own permissions, and no approvals or code.
  const app = useEditor((s) => isAppDocument(s.document))
  const canPublish = can(app ? 'app_design.publish' : 'storefront.publish')
  // B11: people who may edit but not publish send the draft for approval.
  const canSubmit = !app && can('storefront.manage') && !canPublish
  const canCustomHtml = !app && can('storefront.custom_html')
  const queryClient = useQueryClient()
  const canvas = useRef<CanvasHandle | null>(null)
  const [deleteIds, setDeleteIds] = useState<string[]>([])
  const [copySectionId, setCopySectionId] = useState<string | null>(null)
  const [saveTemplateId, setSaveTemplateId] = useState<string | null>(null)
  // R23: the element added last; the inspector opens it on its Content tab.
  const [insertedId, setInsertedId] = useState<string | null>(null)

  const autosave = useMemo(
    () =>
      new Autosave(store, {
        save: autosaveOverrides?.save ?? ((id, revision, content) => saveDraft(id, revision, content)),
        fetchDocument: autosaveOverrides?.fetchDocument ?? fetchDocument,
        delay: autosaveOverrides?.delay,
      }),
    [store, autosaveOverrides],
  )
  useEffect(() => {
    autosave.start()
    return () => autosave.stop()
  }, [autosave])

  const documentKind = useEditor((s) => s.document.kind)
  const documentKey = useEditor((s) => s.document.key)
  const documentId = useEditor((s) => s.document.id)
  const documentTitle = useEditor((s) => s.document.title)
  const globalContext = useEditor((s) => s.document.context)
  // B9: the store (clipboard), the globals this draft shows (drawn from their drafts) and the global dialogs.
  const org = useCurrentUserQuery().data?.organization?.id ?? ''
  // B12: the undo history survives a reload (per store, document and draft revision).
  useUndoMemory(store, org)
  const refKey = useEditor((s) => referencedGlobals(s.content).join(','))
  const refIds = useMemo(() => (refKey ? refKey.split(',') : []), [refKey])
  const globals = useGlobalEntries(refIds)
  // Leaving a global's own editor: pages that show it draw its latest draft next time.
  useEffect(() => {
    if (documentKind !== 'global') return
    return () => {
      void queryClient.invalidateQueries({ queryKey: globalKeys.content(documentId) })
      void queryClient.invalidateQueries({ queryKey: globalKeys.list })
    }
  }, [documentKind, documentId, queryClient])
  const [makeGlobalId, setMakeGlobalId] = useState<string | null>(null)
  const [detachId, setDetachId] = useState<string | null>(null)
  // U3: the item being renamed, and what a lock stopped.
  const [renameId, setRenameId] = useState<string | null>(null)
  useLockNotes(store, registry)
  const navigate = useNavigate()
  const openGlobal = useCallback(
    (id: string) => void navigate(`/storefront/builder/${id}`, { state: { back: { id: documentId, title: documentTitle } } }),
    [navigate, documentId, documentTitle],
  )
  const ui = useMemo<EditorUi>(() => {
    const single = documentKind === 'global'
    const context = elementContext({ kind: documentKind, key: documentKey, context: globalContext })
    return {
      registry,
      canvas,
      requestDelete: (id: string) => setDeleteIds([id]),
      requestDeleteMany: setDeleteIds,
      requestCopyToPages: single || !canCopySectionsFrom(documentKind) ? undefined : setCopySectionId,
      canCustomHtml,
      context,
      template: documentTemplate({ kind: documentKind, key: documentKey }),
      requestSaveTemplate: isAppDocument({ kind: documentKind }) ? undefined : setSaveTemplateId,
      appPage: appPageOf({ kind: documentKind, key: documentKey }),
      org,
      single,
      noun: kindInfo({ kind: documentKind, key: documentKey }).noun,
      globals,
      requestMakeGlobal: single || !globalContextFor(context) ? undefined : setMakeGlobalId,
      requestDetach: setDetachId,
      requestRename: setRenameId,
      openGlobal,
      onInserted: setInsertedId,
    }
  }, [registry, canCustomHtml, documentKind, documentKey, globalContext, org, globals, openGlobal])
  // RP: columns without a phone width stack on phones, except in the header (its phone layout keeps its row).
  const phoneStacks = phoneStacksIn(elementContext({ kind: documentKind, key: documentKey, context: globalContext }))

  return (
    <AppDesignContext value={isAppDocument({ kind: documentKind })}>
    <EditorUiContext value={ui}>
      {/* Its own provider: the editor renders outside the admin shell. */}
      <TooltipProvider delayDuration={300}>
        <ExperimentsProvider autosave={autosave}>
          <PhoneStacksProvider value={phoneStacks}>
            <EditorLayout autosave={autosave} canPublish={canPublish} canSubmit={canSubmit} canCustomHtml={canCustomHtml} canvasContext={canvasContext} registry={registry} queryClient={queryClient} insertedId={insertedId} />
          </PhoneStacksProvider>
        </ExperimentsProvider>
        <DeleteConfirm ids={deleteIds} onClose={() => setDeleteIds([])} />
        <Later when={copySectionId !== null}>
          <CopyToPages id={copySectionId} onClose={() => setCopySectionId(null)} />
        </Later>
        <Later when={saveTemplateId !== null}>
          <SaveTemplate id={saveTemplateId} onClose={() => setSaveTemplateId(null)} />
        </Later>
        <Later when={makeGlobalId !== null}>
          <MakeGlobalDialog sectionId={makeGlobalId} onClose={() => setMakeGlobalId(null)} />
        </Later>
        <Later when={renameId !== null}>
          <RenameDialog id={renameId} onClose={() => setRenameId(null)} />
        </Later>
        <Later when={detachId !== null}>
          <DetachConfirm refId={detachId} onClose={() => setDetachId(null)} />
        </Later>
      </TooltipProvider>
    </EditorUiContext>
    </AppDesignContext>
  )
}

function DeleteConfirm({ ids, onClose }: { ids: string[]; onClose: () => void }) {
  const content = useEditor((s) => s.content)
  const commands = useCommands()
  const { registry } = useEditorUi()
  const t = useT()
  const id = ids.length === 1 ? ids[0]! : null
  const info = findNode(content, id)
  const label = info ? nodeLabel(info.node, registry) : ''
  // U1: a part of an admin page, by its name; it can be put back.
  const part = info ? appPartName(info.node) : null
  // B12: several items, one confirmation, one undo step.
  const many = ids.length > 1 ? selectedNodes(content, ids).filter((n) => n.kind !== 'column') : []
  if (ids.length > 1) {
    const sections = many.filter((n) => n.kind === 'section').length
    return (
      <ConfirmDialog
        open={many.length > 0}
        onOpenChange={(open) => !open && onClose()}
        title={t('builderEditor.delete.manyTitle', { count: many.length })}
        description={`${sections > 0 ? `${t('builderEditor.delete.manySections', { count: sections })} ` : ''}${t('builderEditor.delete.manyUndo')}`}
        confirmLabel={t('builderEditor.delete.manyConfirm', { count: many.length })}
        onConfirm={() => {
          commands.removeMany(ids)
          onClose()
        }}
      />
    )
  }
  return (
    <ConfirmDialog
      open={id !== null && info !== null}
      onOpenChange={(open) => !open && onClose()}
      title={globalRefOf(info?.node) ? t('builderEditor.delete.globalTitle') : part !== null ? t('appDesigns.delete.title', { part }) : t('builderEditor.delete.oneTitle', { label: label.toLowerCase() })}
      description={
        globalRefOf(info?.node)
          ? t('builderEditor.delete.globalBody')
          : info?.kind === 'section'
            ? t('builderEditor.delete.sectionBody')
            : info?.kind === 'column'
              ? t('builderEditor.delete.columnBody')
              : t(part !== null ? 'appDesigns.delete.body' : 'builderEditor.delete.elementBody')
      }
      confirmLabel={globalRefOf(info?.node) ? t('builderEditor.delete.remove') : t('builderEditor.delete.delete')}
      onConfirm={() => {
        if (id) commands.remove(id)
        onClose()
      }}
    />
  )
}

/** B12: "Copy to other pages…" for the section `id` of the draft as it is now. */
function CopyToPages({ id, onClose }: { id: string | null; onClose: () => void }) {
  const content = useEditor((s) => s.content)
  const documentId = useEditor((s) => s.document.id)
  const info = findNode(content, id)
  const section = info?.kind === 'section' ? (info.node as DocumentSection) : null
  return <CopyToPagesDialog section={section} openId={documentId} onClose={onClose} />
}

/** Save as template (B5) for the section `id` of the draft as it is now. */
function SaveTemplate({ id, onClose }: { id: string | null; onClose: () => void }) {
  const content = useEditor((s) => s.content)
  const { context = 'page' } = useEditorUi()
  const info = findNode(content, id)
  const section = info?.kind === 'section' ? (info.node as Section) : null
  return <SaveTemplateDialog section={section} context={context} onClose={onClose} />
}

type LayoutProps = {
  autosave: Autosave
  canPublish: boolean
  canSubmit: boolean
  canCustomHtml: boolean
  canvasContext: CanvasContext
  registry: ElementsMetadata
  queryClient: ReturnType<typeof useQueryClient>
  /** R23: the element added last (opens on the inspector's Content tab). */
  insertedId: string | null
}

/** Where a published header, footer or zone can be seen on the store (version history's "View"). */
function livePath(doc: { kind: string; key: string; path: string | null; preview_product?: { slug: string } | null }, layoutSlug?: string | null): string | null {
  if (doc.path) return doc.path
  if (doc.kind === 'header' || doc.kind === 'footer') return '/'
  // B14: a store page design on a page that needs no record (shop, search).
  const template = documentTemplate(doc)
  if (template) return templateLivePath(template)
  if (doc.key === 'zone:listing.top' || doc.key === 'zone:listing.bottom') return '/shop'
  // P1b: a product zone (or one of its versions) on the matching live product.
  if (doc.kind === 'zone' && doc.preview_product?.slug) return `/product/${encodeURIComponent(doc.preview_product.slug)}`
  // B22b: a product page layout on its "Preview with" product.
  if (doc.kind === 'product_layout' && layoutSlug) return `/product/${encodeURIComponent(layoutSlug)}`
  return null
}

/** B24b: no publish run of the dialog's dependencies yet. */

function EditorLayout({ autosave, canPublish, canSubmit, canCustomHtml, canvasContext, registry, queryClient, insertedId }: LayoutProps) {
  const t = useT()
  const store = useEditorStoreApi()
  const commands = useCommands()
  const content = useEditor((s) => s.content)
  const selection = useEditor((s) => s.selection)
  const selectedIds = useSelectedIds()
  const several = selectedIds.length > 1
  const hover = useEditor((s) => s.hover)
  const device = useEditor((s) => s.device)
  // U3: the device, or the computer at laptop width (what the canvas shows and styles are written for).
  const designView = useEditor(viewOf)
  const errors = useEditor((s) => s.errors)
  const localMedia = useEditor((s) => s.localMedia)
  const documentInfo = useEditor((s) => s.document)
  const saveStatus = useEditor((s) => s.saveState.status)
  const select = useEditor((s) => s.select)
  const setHover = useEditor((s) => s.setHover)
  const editLocale = useEditor((s) => s.editLocale)
  const { canvas, globals, single = false, appPage = null, requestRename } = useEditorUi()
  const bangla = canvasContext.locales.includes('bn')
  // B10: Bangla on the canvas only while the store has it.
  const canvasLocale = bangla ? editLocale : EDITOR_LOCALE
  // B4: what this document is (page, header, footer, zone) and which elements it may hold.
  const info = useMemo(() => kindInfo(documentInfo), [documentInfo])
  const context = elementContext(documentInfo)
  // B14: a store page design previews with a sample (category, brand, post, order …); normal pages give live text the store's fields.
  // Only the two fields it needs (passing documentInfo itself makes the React Compiler treat it as mutable).
  const template = documentTemplate({ kind: documentInfo.kind, key: documentInfo.key })
  const templateSample = useTemplateSampleState({ template, lang: canvasLocale, bootstrap: canvasContext.bootstrap })
  // CF3: the checkout design's canvas shows the store's checkout fields.
  const canvasBootstrap = useCanvasBootstrap(canvasContext.bootstrap, template)
  const showSample = hasSamplePicker(template)
  const livesText = context === 'page' || context === 'cms' || context === 'template'
  const surroundings = canvasSurroundings(documentInfo)
  // P1b: a product page zone is previewed on a matching live product (a version: one of its category's, or that product).
  const productZone = documentInfo.kind === 'zone' && isProductZone(surroundings)
  const previewProduct = documentInfo.preview_product
  const canvasProduct = useMemo<CanvasProduct | null>(
    () => (productZone && previewProduct ? { name: previewProduct.name, price: previewProduct.price ?? null, image_url: previewProduct.image_url ?? null } : null),
    [productZone, previewProduct],
  )
  // B22b: a product page layout is drawn with a product: the server's pick, or the one chosen under "Preview with".
  const productLayout = documentInfo.kind === 'product_layout'
  const [chosenProduct, setChosenProduct] = useState<PreviewChoice | null>(null)
  const layoutProduct: PreviewChoice | null = productLayout ? (chosenProduct ?? (previewProduct ? { id: previewProduct.id, slug: previewProduct.slug, name: previewProduct.name } : null)) : null
  const layoutSlug = layoutProduct?.slug ?? null
  // B8b: a popup is drawn in its layout over a dimmed sample page.
  const isPopup = documentInfo.kind === 'popup'
  // U1: the design of an application (admin) page: its canvas is that page, and nothing of the store is around it.
  const app = isAppDocument(documentInfo)
  const popupSettings = useMemo(() => (isPopup ? readPopupSettings(content.popup) : undefined), [isPopup, content.popup])
  const [activePending, setActivePending] = useState(false)

  const [tab, setTab] = useState<'add' | 'layers' | 'templates' | 'global'>('add')
  // B23b: the left panel hidden by pressing its rail item again (until another panel opens).
  const [collapsed, setCollapsed] = useState<{ item: RailItem; key: string } | null>(null)
  // B24c: the settings panel folded to a strip (per session); the focus key (Ctrl/⌘ + \) hides both panels.
  const [inspectorFolded, setInspectorFolded] = useState(readInspectorFolded)
  const foldInspector = (folded: boolean) => {
    writeInspectorFolded(folded)
    setInspectorFolded(folded)
  }
  const [focusMode, setFocusMode] = useState(false)
  // B9: the Global tab where global sections fit (not in popups or in a global itself); no templates inside a global.
  const showGlobalTab = !single && globalContextFor(context) !== null
  const showTemplatesTab = !single && !app
  const templates = useTemplateInserter()
  const [historyOpen, setHistoryOpen] = useState(false)
  const [discardOpen, setDiscardOpen] = useState(false)
  const [leaveOpen, setLeaveOpen] = useState(false)
  const [conflictPending, setConflictPending] = useState(false)
  const [stylesOpen, setStylesOpen] = useState(false)
  // B12: the command box (Ctrl/Cmd+K) and the keyboard shortcut sheet (?).
  const [commandOpen, setCommandOpen] = useState(false)
  // R14 (G22): the command box's code loads while the editor is idle, so the first Ctrl+K opens it at once
  // and no key typed right after it reaches the page (where "c" starts a comment). A failed load is tried again on open.
  // R16: the link box (Ctrl+K in a text being edited) too.
  useEffect(
    () =>
      whenIdle(() => {
        void CommandBox.preload().catch(() => {})
        void LinkPrompt.preload().catch(() => {})
      }),
    [],
  )
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  // B18: the Motion themes dialog and the section's Motion timeline panel.
  const { ui: motionUi, themesOpen: motionThemesOpen, setThemesOpen: setMotionThemesOpen, openThemes: openMotionThemes, timelineId, closeTimeline } = useMotionStudio()
  const openTimeline = motionUi.openTimeline
  // B21: "Try another layout" for a section (mini toolbar, inspector header; the strip under the canvas).
  const { ui: layoutUi, sectionId: layoutSectionId, close: closeLayouts } = useLayoutStudio()
  // Escape that reaches the editor from the canvas (focus not yet moved into the dialog) closes them too.
  const overlaysOpen = useRef(false)
  useEffect(() => {
    overlaysOpen.current = commandOpen || shortcutsOpen
  }, [commandOpen, shortcutsOpen])
  // B11: approval and the store's timezone (planned publishes are chosen in it).
  const organization = useCurrentUserQuery().data?.organization
  const timeZone = organization?.timezone
  const org = organization?.id ?? ''
  // U2: read once, so a record remembered in another tab doesn't reload the canvas while someone edits.
  const livePage = adminPageUrl(documentInfo, org)
  const canvasSrc = useMemo(() => canvasUrlOf({ kind: documentInfo.kind, key: documentInfo.key }, org), [documentInfo.kind, documentInfo.key, org])
  // B15: Insights for builder pages (home, campaign and content pages).
  const canViewInsights = useCan()('storefront.view')
  const insights = useInsights({ documentId: documentInfo.id, available: documentInfo.kind === 'page' && template === null && canViewInsights, timeZone })
  const setInsightsOpen = insights.setOpen
  // B13: the A/B tests panel (pages and shop areas).
  const ab = useExperimentsUi()
  const abAvailable = ab !== null && canHaveExperiments(documentInfo.kind)
  const abCount = useEditor((s) => experimentsOf(s.content).length)
  const [reviewId, setReviewId] = useState<string | null>(null)

  /* ---------------------------------------------------------------- B16 presence & comments - */
  const currentUser = useCurrentUserQuery().data
  const meId = currentUser?.user.id ?? null
  const canManage = useCan()(app ? 'app_design.manage' : 'storefront.manage')
  const presenceUi = usePresence({ store, autosave, org: currentUser?.organization?.id ?? '', canManage, canPublish })
  const readOnly = useEditor((s) => s.readOnly)
  const presence = presenceUi.presence
  const people = useMemo(() => otherViewers(presence?.viewers ?? [], meId), [presence, meId])
  const comments = useComments({ documentId: documentInfo.id, stamp: presence?.comments?.updated_at, presenceOpen: presence?.comments?.open })
  const setCommentsOpen = comments.setOpen
  const [addressOpen, setAddressOpen] = useState(false)

  /* ---------------------------------------------------------------- B21 easy building ------- */
  // Easy mode (fewer controls), the guided tour and the one-line tips — remembered per person.
  const ease = useEase({ userId: meId, editLocale, bangla, tour: !app })
  const easy = ease.easy
  const setEasy = ease.setEasy
  const startTour = ease.startTour
  const resetTips = ease.resetTips
  // B24a: Easy mode on a laptop screen (≤ 1366 px) opens in phone view with Templates in the left panel —
  // once, when we know who it is; what the person picks afterwards stays.
  const [phoneStart, setPhoneStart] = useState<boolean | null>(null)
  if (phoneStart === null && meId !== null) {
    // Laptop screens draw the desktop frame at about half size.
    const phone = easy && !app && isNarrowScreen()
    setPhoneStart(phone)
    if (phone && showTemplatesTab && tab === 'add') setTab('templates')
  }
  useEffect(() => {
    if (!phoneStart) return
    const state = store.getState()
    if (state.device === 'desktop') state.setDevice('mobile')
  }, [phoneStart, store])

  /* ---------------------------------------------------------------- site styles (B3) ------- */
  const siteStyles = useSiteStyles(undefined, !app)
  const themeSettings = siteStyles.settings
  // G7: publish, publish later and send for approval (shared with the phone editor).
  const flow = usePublishFlow({ store, autosave, siteStyles, canPublish, noun: info.noun, timeZone })
  const { show: showPublish } = flow.publishDialog
  const { show: showSubmit } = flow.submitDialog

  /* ---------------------------------------------------------------- B24b header & footer --- */
  // Pages (and product page layouts) are drawn inside the store's header and footer — the drafts the canvas context carries.
  const framed = documentInfo.kind === 'page' || documentInfo.kind === 'product_layout'
  const parts = canvasContext.bootstrap.builder
  const chrome = useMemo(() => (framed ? { header: parts?.header ?? null, footer: parts?.footer ?? null } : null), [framed, parts])
  const navigateTo = useNavigate()
  const backTitle = documentInfo.title
  const openPart = useCallback(
    (part: 'header' | 'footer') => {
      queryClient
        .fetchQuery({ queryKey: builderAdminKeys.documents, queryFn: ({ signal }) => fetchDocuments({ signal }), staleTime: 30_000 })
        .then((list) => {
          const target = list.find((d) => d.kind === part)
          if (target) void navigateTo(`/storefront/builder/${target.id}`, { state: { back: { id: documentInfo.id, title: backTitle } } })
        })
        .catch((error: unknown) => toast.error(error instanceof Error ? errorMessage(error) : translate('builderEditor.load.failed')))
    },
    [queryClient, navigateTo, documentInfo.id, backTitle],
  )
  // Leaving the header or footer: the pages draw its latest draft next time.
  const ownKind = documentInfo.kind
  useEffect(() => {
    if (ownKind !== 'header' && ownKind !== 'footer') return
    return () => void queryClient.invalidateQueries({ queryKey: builderAdminKeys.canvasContext })
  }, [ownKind, queryClient])
  const inspectorTheme = useMemo(() => {
    const colors = (themeSettings?.colors ?? canvasContext.bootstrap.theme.colors) as Record<string, string | null | undefined>
    return {
      colors: Object.fromEntries(Object.entries(colors).filter((entry): entry is [string, string] => typeof entry[1] === 'string')),
      palette: themeSettings?.palette ?? [],
    }
  }, [themeSettings, canvasContext.bootstrap.theme.colors])

  /* ---------------------------------------------------------------- column widths (B3) ----- */
  const breakpoint = BREAKPOINT[designView]
  // RP: phone widths that apply (columns stack on phones, except in the header's phone layout).
  const phoneStacks = usePhoneStacks()
  const resizeRow = useMemo<ResizeRow | null>(() => {
    if (several) return null
    const info = findNode(content, selection)
    if (!info) return null
    const row = info.kind === 'column' ? findNode(content, info.parentId)?.node : info.node
    if (!row || (row.type !== 'section' && row.type !== 'inner_row')) return null
    const columns = (row as Section | InnerRowElement).columns as Column[]
    if (columns.length < 2 || lockOf(content, row.id) || columns.some(isLocked)) return null
    return { rowId: row.id, columns: columns.map((column) => ({ id: column.id, width: widthAt(column.width, breakpoint, phoneStacks).value ?? 100 })) }
  }, [content, selection, breakpoint, several, phoneStacks])
  // One drag = one undo step, however long it takes.
  const resizeSession = useRef<string | null>(null)
  const onResize = useCallback(
    (rowId: string, index: number, left: number, phase: ResizePhase) => {
      resizeSession.current ??= `resize:${rowId}:${index}:${Date.now()}`
      store.getState().apply((c) => resizeColumns(c, rowId, index, left, breakpoint, 0, phoneStacks), { coalesceKey: resizeSession.current, coalesceWindow: Number.POSITIVE_INFINITY })
      if (phase === 'end') resizeSession.current = null
    },
    [breakpoint, store, phoneStacks],
  )

  /* ---------------------------------------------------------------- canvas data ------------ */
  // B9: each global section reference is drawn as its global's draft (see global-sections.ts).
  // B24c: a previewed template is drawn in place, never added to the draft (no undo step, no autosave).
  const ghost = templates.preview ?? null
  const drawnContent = useMemo(() => (ghost ? insertSections(content, ghost.sections, Math.min(ghost.at, content.sections.length)) : content), [content, ghost])
  const expanded = useMemo(() => expandGlobals(drawnContent, globals ?? new Map(), context), [drawnContent, globals, context])
  const preview = usePreviewData(expanded.content, { locale: canvasLocale, localMedia, enabled: true })
  // Scheduled nodes change state with time: the clock the canvas tree is computed with ticks each minute.
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(timer)
  }, [])
  // A store page's hidden main part (the checkout form, the order summary) stays drawn, marked "Hidden".
  const hiddenMain = useMemo(() => (template ? hiddenMainNodes(expanded.content, template) : []), [expanded, template])
  const revealKey = [...selectedIds, ...hiddenMain].join(',')
  const sections = useMemo<RenderSection[]>(
    () => toRenderTree(expanded.content, { locale: canvasLocale, now, reveal: revealKey ? revealKey.split(',') : null }),
    [expanded, revealKey, now, canvasLocale],
  )
  // B13: "Preview as" (null = show everything) and the "Who sees this" badges on the canvas.
  const previewContext = usePreviewContext()
  const audience = useAudienceBadges(expanded.content, previewContext)
  // R15: what the device in view doesn't show (the canvas draws it faded; the overlay tags it).
  const deviceHidden = useMemo(() => hiddenOnDevice(expanded.content.sections, device), [expanded.content.sections, device])
  // B18 (editor A): "Preview motion" runs loops and text effects on the canvas; "▶ Play page" plays every entrance in order.
  const previewMotion = useEditor((s) => s.previewMotion)
  const playPage = () => onCanvas(canvas, (handle) => handle.playMotion(store.getState().content.sections[0]?.id ?? '', 'page'))
  // B13: one version of each A/B test on the canvas, with its "Showing version A | B" switch.
  const canvasArms = useCanvasArms(sections)
  // B12: the phone / tablet order the canvas draws with (globals' column orders merged in).
  const canvasDeviceOrder = useMemo(() => mergedDeviceOrder(content, globals ?? new Map()), [content, globals])
  // The inspector looks things up in the drawn document; nodes it can't show (unavailable globals) are left out.
  const inspectorContent = useMemo(
    () => (expanded.content === content ? content : { ...expanded.content, sections: expanded.content.sections.filter((s) => Array.isArray(s.columns)) }),
    [expanded, content],
  )
  /** A canvas id inside a drawn global section is its reference's. */
  const ownerOf = useCallback((id: string | null) => (id ? (expanded.owners.get(id) ?? id) : null), [expanded])
  const errorIds = useMemo(() => [...Object.keys(errors), ...Object.keys(preview.errors)].filter((id) => id !== ''), [errors, preview.errors])
  const selectedInfo = findNode(content, selection)

  /* ---------------------------------------------------------------- B10 edit on the page -- */
  const [uploads, setUploads] = useState<Record<string, NodeUpload>>({})
  // B21: picture files dropped from the computer (replace, background, new pictures, gallery items).
  // A banner of the page was saved (inspector form, B24c picture drop): a copy replaces the
  // original in this draft (one undo step, autosaved as usual) and the elements showing it resolve again.
  const refreshPreview = preview.refresh
  const bannerEdited = useCallback(
    (bannerId: string, replaced: { old_id: string; new_id: string } | null) => {
      if (replaced) store.getState().apply((c) => replaceBanner(c, replaced.old_id, replaced.new_id), { locks: 'keep' })
      const ids = replaced ? [replaced.old_id, replaced.new_id] : [bannerId]
      return refreshPreview(elementsShowingBanners(store.getState().content, ids))
    },
    [store, refreshPreview],
  )
  const dropFiles = useFileDrop({ store, registry, context, setUploads, documentId: documentInfo.id, onBannerEdited: bannerEdited })
  const [replaceId, setReplaceId] = useState<string | null>(null)
  // R24: an image with no picture yet chooses one; an image that has one replaces it; anything else, its background.
  const replaceNode = replaceId ? findNode(content, replaceId)?.node : undefined
  const replaceKind = replaceNode?.type !== 'image' ? 'background' : typeof replaceNode.props?.media_id === 'string' && replaceNode.props.media_id !== '' ? 'image' : 'choose'
  const [linkRequest, setLinkRequest] = useState<{ url: string | null } | null>(null)
  const fontsQuery = useStoreFonts(!app)
  const fonts = fontsQuery.data?.fonts

  /** A node of a drawn global section is edited in the global's own document. */
  const insideGlobal = useCallback((id: string) => ownerOf(id) !== id, [ownerOf])
  /** U3: the node is locked (or in a locked one): it isn't edited on the page, and the editor says why. */
  const heldByLock = useCallback(
    (id: string) => {
      const lock = lockOf(store.getState().content, id)
      if (lock) noteLocked(store, lock)
      return lock !== null
    },
    [store],
  )

  const applyPicture = useCallback(
    (id: string, mediaId: string, media?: { url: string; srcset: string; width: number; height: number; alt: string | null; focal?: { x: number; y: number } | null }) => {
      const state = store.getState()
      const bp = BREAKPOINT[viewOf(state)]
      return state.apply((c) => setNodePicture(c, id, mediaId, bp), { select: id, ...(media ? { media: { [mediaId]: media } } : {}) })
    },
    [store],
  )

  const dropPicture = useCallback(
    async (id: string, file: File) => {
      if (store.getState().readOnly) return void noteBlocked(store)
      if (insideGlobal(id)) return void toast.info(globalNote())
      if (heldByLock(id)) return
      const problem = pictureFileProblem(file)
      if (problem) return void toast.error(problem)
      if (!dropTargetOf(findNode(store.getState().content, id)?.node, BREAKPOINT[viewOf(store.getState())])) {
        return void toast.error(translate('builderEditor.picture.dropWrong'))
      }
      setUploads((u) => ({ ...u, [id]: { progress: null, name: file.name } }))
      try {
        const item = await uploadPicture(file, { onProgress: (progress) => setUploads((u) => (u[id] ? { ...u, [id]: { ...u[id]!, progress } } : u)) })
        if (applyPicture(id, item.id, item)) toast.success(translate('builderEditor.picture.dropped', { name: file.name }))
      } catch (error) {
        toast.error(uploadErrorMessage(error, file.name))
      } finally {
        setUploads((u) => {
          const next = { ...u }
          delete next[id]
          return next
        })
      }
    },
    [applyPicture, insideGlobal, heldByLock, store],
  )

  // The inspector field to show (page check "Fix it", B24c a double-clicked banner).
  const [focus, setFocus] = useState<{ nodeId: string | null; tab: PageCheckTab; field: string | null; token: number } | null>(null)
  const onCanvasEdit = useCallback(
    (message: CanvasEditMessage) => {
      const state = store.getState()
      // B16: someone else is editing — nothing changes on the page; say why.
      if (state.readOnly && message.type !== 'text-edit-cancel' && message.type !== 'text-edit-link') {
        if (message.type === 'text-edit-start') onCanvas(canvas, (c) => c.endTextEdit(false))
        if (message.type === 'text-edit-commit') onCanvas(canvas, (c) => c.rerender())
        return void noteBlocked(store)
      }
      switch (message.type) {
        case 'text-edit-start':
          if (insideGlobal(message.id)) {
            onCanvas(canvas, (c) => c.endTextEdit(false))
            return void toast.info(globalNote())
          }
          if (state.selection !== message.id) state.select(message.id)
          if (heldByLock(message.id)) return void onCanvas(canvas, (c) => c.endTextEdit(false))
          // R16: a rich text can ask for a link (Ctrl+K): the link box's code is fetched now, so it opens at once.
          if (message.kind === 'html') void LinkPrompt.preload().catch(() => {})
          return
        case 'text-edit-commit': {
          // A refused or unchanged commit still gets a render, so the canvas shows the text as it is at once.
          const redraw = () => onCanvas(canvas, (c) => c.rerender())
          if (insideGlobal(message.id)) {
            redraw()
            return void toast.info(globalNote())
          }
          const result = applyTextEdit(state.content, message, { context, bangla })
          if (!result.ok) {
            redraw()
            return void toast.error(result.message)
          }
          if (!result.changed || !state.apply(() => result.content, { select: message.id })) redraw()
          if (result.note) toast.info(result.note)
          return
        }
        case 'text-edit-cancel':
          return
        case 'text-edit-link':
          setLinkRequest({ url: message.url })
          return
        case 'image-drop':
          return void dropPicture(message.id, message.file)
        case 'drop-files':
          if (insideGlobal(message.target.node_id)) return void toast.info(globalNote())
          return void dropFiles(message.target, message.files)
        case 'image-replace':
          if (insideGlobal(message.id)) return void toast.info(globalNote())
          if (state.selection !== message.id) state.select(message.id)
          if (heldByLock(message.id)) return
          setReplaceId(message.id)
          return
        case 'banner-edit':
          // B24c: a double-clicked slide / tile — the Content tab, with that banner's form open.
          if (insideGlobal(message.id)) return void toast.info(globalNote())
          if (state.selection !== message.id) state.select(message.id)
          if (heldByLock(message.id)) return
          requestBannerEdit(message.id, message.banner_id)
          setFocus((f) => ({ nodeId: message.id, tab: 'content', field: null, token: (f?.token ?? 0) + 1 }))
          return
      }
    },
    [store, insideGlobal, heldByLock, canvas, context, bangla, dropPicture, dropFiles, setLinkRequest, setReplaceId, setFocus],
  )

  // An edit in progress ends when another node is chosen (committed), on a device switch (committed) or an undo / redo (cancelled).
  useEffect(() => {
    onCanvas(canvas, (c) => {
      const editing = c.editing()
      if (editing && editing !== selection) c.endTextEdit(true)
    })
  }, [selection, canvas])
  useEffect(() => {
    onCanvas(canvas, (c) => c.endTextEdit(true))
  }, [designView, canvas])
  useEffect(
    () =>
      store.subscribe((state, previous) => {
        if (state.history.future.length !== previous.history.future.length && state.history.future.length > 0 && state.content !== previous.content && state.lastEdit === null) {
          onCanvas(canvas, (c) => c.endTextEdit(false))
        }
      }),
    [store, canvas],
  )

  /** Starts editing the selected element's text on the canvas (Enter, the mini toolbar). */
  const editText = useCallback(
    (id: string) => {
      if (store.getState().readOnly) return void noteBlocked(store)
      if (insideGlobal(id)) return void toast.info(globalNote())
      if (heldByLock(id)) return
      const field = firstInlineField(store.getState().content, id)
      if (field === null) return
      onCanvas(canvas, (c) => c.editText(id))
    },
    [store, canvas, insideGlobal, heldByLock],
  )

  /* ---------------------------------------------------------------- PB3 right-click menu --- */
  const [nodeMenu, setNodeMenu] = useState<NodeMenuState | null>(null)
  /**
   * Selects the node (only it) and opens its actions menu at `at`; read only: selects it. PB9: on
   * an item of a selection of several, the selection stays and the menu acts on all of them.
   */
  const openNodeMenu = useCallback(
    (id: string, at: MenuPoint) => {
      const state = store.getState()
      if (!findNode(state.content, id)) return
      const ids = state.selectedIds.length > 1 && state.selectedIds.includes(id) ? [...state.selectedIds] : undefined
      if (!ids) state.select(id)
      if (state.readOnly) return
      setNodeMenu({ id, ids, x: at.x, y: at.y, returnTo: document.activeElement instanceof HTMLElement ? document.activeElement : null })
    },
    [store, setNodeMenu],
  )

  /* ---------------------------------------------------------------- B10 spacing handles ---- */
  const spacingSession = useRef<string | null>(null)
  const onSpacing = useCallback<SpacingTarget['onChange']>(
    (box, side, px, phase) => {
      const state = store.getState()
      const id = state.selection
      if (!id) return
      spacingSession.current ??= `spacing:${id}:${box}:${side}:${Date.now()}`
      state.apply((c) => setSpacing(c, id, BREAKPOINT[viewOf(state)], box, side, px), { coalesceKey: spacingSession.current, coalesceWindow: Number.POSITIVE_INFINITY })
      if (phase === 'end') spacingSession.current = null
    },
    [store],
  )
  const spacing = useMemo<SpacingTarget | null>(() => {
    if (several) return null
    const info = findNode(content, selection)
    if (!info || globalRefOf(info.node) || !hasSpacingHandles(info.node) || lockOf(content, info.node.id)) return null
    const style = (info.node as { style?: Parameters<typeof spacingAt>[0] }).style
    const at = (box: 'padding' | 'margin', side: 'top' | 'bottom') => spacingAt(style, breakpoint, box, side)
    return {
      nodeId: info.node.id,
      label: nodeLabel(info.node, registry).toLowerCase(),
      deviceLabel: DEVICE_LABEL[designView].toLowerCase(),
      values: { padding: { top: at('padding', 'top'), bottom: at('padding', 'bottom') }, margin: { top: at('margin', 'top'), bottom: at('margin', 'bottom') } },
      onChange: onSpacing,
      guides: spacingGuides(content, info.node.id, breakpoint),
    }
  }, [content, selection, breakpoint, designView, registry, onSpacing, several])

  /* ---------------------------------------------------------------- B10 page check --------- */
  const [checkOpen, setCheckOpen] = useState(false)
  // B13: opening the A/B tests panel puts away Check page and Insights.
  const setAbBeforeOpen = ab?.setBeforeOpen
  useLayoutEffect(() => {
    setAbBeforeOpen?.(() => {
      setCheckOpen(false)
      setInsightsOpen(false)
      setCommentsOpen(false)
      setCollapsed(null)
    })
    return () => setAbBeforeOpen?.(null)
  }, [setAbBeforeOpen, setInsightsOpen, setCommentsOpen, setCollapsed])
  const checkTheme = useMemo(() => {
    // B15: the fonts in use feed the speed check ("Use fewer fonts").
    const typo = (themeSettings?.typography ?? canvasContext.bootstrap.theme.typography) as
      | { heading_font?: string; body_font?: string; bangla_heading_font?: string | null; bangla_body_font?: string | null }
      | undefined
    const layout = (themeSettings?.layout as { container_width?: number; full_width?: boolean } | undefined) ?? canvasContext.bootstrap.theme.layout
    return {
      colors: inspectorTheme.colors,
      container_width: layout?.container_width ?? canvasContext.bootstrap.theme.layout?.container_width,
      // FW: full width = the content spans the screen (the checks size pictures for it).
      full_width: layout?.full_width === true,
      fonts: {
        heading: typo?.heading_font,
        body: typo?.body_font,
        bangla_heading: typo?.bangla_heading_font ?? null,
        bangla_body: typo?.bangla_body_font ?? null,
        // Unknown (undefined) while the list loads: an empty list would count fonts in use as deleted.
        custom: fonts?.map((f) => ({ key: f.key, name: f.name, size: f.size })),
      },
    }
  }, [inspectorTheme.colors, themeSettings, canvasContext.bootstrap.theme.layout, canvasContext.bootstrap.theme.typography, fonts])
  // B22c: the tap targets smaller than 44 × 44 px the canvas last reported in Mobile view.
  const [smallTargets, setSmallTargets] = useState<SmallTarget[] | null>(null)
  // B24b: the countdowns' data (ended promotions), the store's Bangla and whether AI may translate the page.
  const aiOn = useAiSwitch()
  const checkBangla = bangla ? (canvasContext.bootstrap.store.default_locale === 'bn' ? 'main' : 'extra') : undefined
  const check = usePageCheck({ content: expanded.content, draft: content, documentId: documentInfo.id, document: { kind: documentInfo.kind, key: documentInfo.key }, theme: checkTheme, media: preview.media, touch: app ? null : smallTargets, data: preview.data, bangla: checkBangla, ai: aiOn && canManage && !app })
  const runServerCheck = check.runServer
  const [translateOpen, setTranslateOpen] = useState(false)
  const openCheck = useCallback(() => {
    setCheckOpen(true)
    setCollapsed(null)
    setInsightsOpen(false)
    setCommentsOpen(false)
    void runServerCheck(store.getState().content)
  }, [runServerCheck, store, setCheckOpen, setInsightsOpen, setCommentsOpen, setCollapsed])
  const showIssue = useCallback(
    (issue: PageCheckIssue) => {
      const id = issue.node_id ? ownerOf(issue.node_id) : null
      const state = store.getState()
      state.select(id && findNode(state.content, id) ? id : null)
      if (id) commands.reveal(id)
    },
    [ownerOf, store, commands],
  )
  const runFix = useCallback(
    (issue: PageCheckIssue, chosen?: PageCheckFix) => {
      // B24b: an issue may offer more fixes ("Edit · Hide"); `chosen` is the one pressed.
      const fix = chosen ?? issue.fix
      if (!fix) return
      const state = store.getState()
      if (fix.kind === 'site-styles') return setStylesOpen(true)
      if (fix.kind === 'translate-page') return setTranslateOpen(true)
      // B14: a store page's missing main part, added as from the Add panel.
      // PP2: a missing part of the blog post or "page not found" page goes where it stands on the standard page.
      if (fix.kind === 'insert') return void commands.insert(fix.type, naturalPartTarget(state.content, fix.type) ?? undefined, undefined, fix.part)
      if (fix.kind === 'apply') {
        if (insideGlobal(fix.node_id)) return void toast.info(globalNote())
        if (state.apply((c) => applyPageCheckFix(c, fix), { select: fix.node_id })) {
          // (B24b "Delete": the node is gone.)
          if (findNode(store.getState().content, fix.node_id)) commands.reveal(fix.node_id)
          toast.success(translate('builderEditor.check.fixed'))
        }
        return
      }
      const owner = fix.node_id ? ownerOf(fix.node_id) : null
      if (fix.node_id && owner !== fix.node_id) {
        state.select(owner)
        return void toast.info(globalNote())
      }
      // B21: a fix that needs a control Easy mode hides switches to full mode first.
      if (easy && easyHidesFix(fix.tab, fix.field)) {
        setEasy(false)
        toast.info(translate('builderEditor.check.easyOff'))
      }
      state.select(owner)
      if (owner) commands.reveal(owner)
      setFocus((f) => ({ nodeId: owner, tab: fix.tab, field: fix.field, token: (f?.token ?? 0) + 1 }))
    },
    [store, commands, ownerOf, insideGlobal, easy, setEasy, setTranslateOpen],
  )

  /* ---------------------------------------------------------------- shortcuts -------------- */
  // B16: "C" adds a comment on the selection (or the page); Esc leaves comment mode.
  const commentKeys = useRef<{ mode: boolean; add: () => void; stop: () => void }>({ mode: false, add: () => undefined, stop: () => undefined })
  const startComment = comments.startDraft
  const setCommentMode = comments.setMode
  useLayoutEffect(() => {
    commentKeys.current = {
      mode: comments.mode,
      add: () => {
        const selected = store.getState().selection
        const owner = ownerOf(selected)
        startComment(owner ? { nodeId: owner, anchor: KEYBOARD_ANCHOR } : { nodeId: null, anchor: null })
      },
      stop: () => setCommentMode(false),
    }
  })
  const handleKey = useCallback(
    (key: { key: string; ctrl: boolean; shift: boolean; meta: boolean; alt?: boolean }): boolean => {
      const state = store.getState()
      const mod = key.ctrl || key.meta
      const k = key.key.toLowerCase()
      if (key.key === 'Escape' && overlaysOpen.current) {
        setCommandOpen(false)
        setShortcutsOpen(false)
        return true
      }
      if (key.key === 'Escape' && commentKeys.current.mode) {
        commentKeys.current.stop()
        return true
      }
      if (!mod && k === 'c') {
        takeFocusFromCanvas()
        commentKeys.current.add()
        return true
      }
      // B16: someone else is editing — undo, redo, duplicate, paste, delete and text editing are off.
      if (state.readOnly && ((mod && ['z', 'y', 'd', 'v'].includes(k)) || (!mod && ['delete', 'backspace', 'enter', 'f2'].includes(k)))) {
        noteBlocked(store)
        return true
      }
      if (mod && k === 'z') {
        if (key.shift) state.redo()
        else state.undo()
        return true
      }
      if (mod && k === 'y') {
        state.redo()
        return true
      }
      // B24c: the focus key hides both panels; pressed again it shows them.
      if (mod && key.key === '\\') {
        setFocusMode((on) => !on)
        return true
      }
      // B12: the command box and the shortcut sheet.
      if (mod && k === 'k') {
        takeFocusFromCanvas()
        setCommandOpen(true)
        return true
      }
      if (!mod && key.key === '?') {
        takeFocusFromCanvas()
        setShortcutsOpen(true)
        return true
      }
      const several = state.selectedIds.length > 1
      if (mod && k === 'd' && state.selection) {
        if (several) commands.duplicateMany(state.selectedIds)
        else commands.duplicate(state.selection)
        return true
      }
      // B9: from the canvas (the editor's own copy / paste events handle the rest of the window).
      if (mod && k === 'c') {
        if (several) commands.copyMany(state.selectedIds)
        else if (state.selection) commands.copy(state.selection)
        return true
      }
      if (mod && k === 'v') {
        commands.paste(null)
        return true
      }
      if (mod) return false
      // PB3: the menu key or Shift+F10 opens the selected node's actions menu at the node (PB9: the group's, when several).
      if ((k === 'contextmenu' || (k === 'f10' && key.shift)) && state.selection) {
        const at = canvas.current?.menuPoint(state.selection)
        if (at) openNodeMenu(state.selection, at)
        return true
      }
      if ((k === 'delete' || k === 'backspace') && several) {
        commands.requestDeleteMany(state.selectedIds)
        return true
      }
      if ((k === 'delete' || k === 'backspace') && state.selection) {
        // CB4, OP1: a clicked field of the checkout or line of an order card is what goes, not the part around it.
        if (commands.removePickedField()) return true
        if (findNode(state.content, state.selection)) commands.requestDelete(state.selection)
        return true
      }
      // U3: F2 names the selected item.
      if (k === 'f2' && state.selection && !several) {
        const node = findNode(state.content, state.selection)?.node
        if (node && canMark(node) && !commands.held([node.id])) {
          takeFocusFromCanvas()
          requestRename?.(node.id)
        }
        return true
      }
      // B10: Enter edits the selected element's text on the canvas.
      if (k === 'enter' && state.selection && !key.shift && !several) {
        if (firstInlineField(state.content, state.selection) === null) return false
        editText(state.selection)
        return true
      }
      if (k === 'escape') {
        // B12: Esc clears a selection of several items.
        if (several) {
          state.clearSelection()
          return true
        }
        const info = findNode(state.content, state.selection)
        state.select(info?.parentId ?? null)
        return true
      }
      if ((k === 'arrowup' || k === 'arrowdown') && key.alt) {
        // R19: Alt+↑ / Alt+↓ move the selection one place, as in Layers and the toolbar's Move up / Move down
        // (tablet / phone view: in that device's order; columns move only in the computer order, as in Layers).
        const direction = k === 'arrowdown' ? 1 : -1
        if (several) commands.stepMany(state.selectedIds, direction)
        else if (state.selection) {
          const info = findNode(state.content, state.selection)
          if (info && !(info.kind === 'column' && isOrderDevice(state.device)) && !commands.stepPickedLine(direction)) commands.step(state.selection, direction)
        }
        return true
      }
      if (k === 'arrowup' || k === 'arrowdown') {
        // B12: on a tablet or phone the canvas shows things in that device's order.
        const rows = flattenLayers(state.content, state.device)
        const index = rows.findIndex((row) => row.node.id === state.selection)
        const next = rows[index < 0 ? 0 : Math.max(0, Math.min(rows.length - 1, index + (k === 'arrowdown' ? 1 : -1)))]
        if (next) {
          state.select(next.node.id)
          commands.reveal(next.node.id)
        }
        return true
      }
      return false
    },
    [commands, store, editText, setFocusMode, canvas, openNodeMenu, requestRename],
  )

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isTypingTarget(event.target)) return
      // B9: Ctrl/Cmd + C, X and V go on to the browser's copy / paste events (below).
      if ((event.ctrlKey || event.metaKey) && ['c', 'v', 'x'].includes(event.key.toLowerCase())) return
      const target = event.target as HTMLElement | null
      // Arrows move focus inside menus, tabs and the layers tree; only plain page focus moves the selection.
      if ((event.key === 'ArrowUp' || event.key === 'ArrowDown') && target && target !== document.body && !target.closest('[data-canvas-keys]')) return
      if ((event.key === 'Delete' || event.key === 'Backspace' || event.key === 'Escape') && target?.closest('[role="tree"]')) return
      // PB3: the menu key on a button or a Layers row is the browser's (a row opens its own menu).
      if ((event.key === 'ContextMenu' || event.key === 'F10') && target && target !== document.body && !target.closest('[data-canvas-keys]')) return
      // Enter on a button, link or tree row is theirs; on the page it edits the selected text.
      if (event.key === 'Enter' && target && target !== document.body && (target.closest('button, a, [role="tree"], [role="slider"], [role="separator"]') || !target.closest('[data-canvas-keys]'))) return
      if (handleKey({ key: event.key, ctrl: event.ctrlKey, shift: event.shiftKey, meta: event.metaKey, alt: event.altKey })) event.preventDefault()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [handleKey])

  /* ---------------------------------------------------------------- copy & paste (B9) ------ */
  useEffect(() => {
    const busy = (event: ClipboardEvent) => isTypingTarget(event.target) || (window.getSelection()?.toString() ?? '') !== ''
    const onCopy = (event: ClipboardEvent) => {
      if (busy(event)) return
      const { selection: selected, selectedIds: ids } = store.getState()
      if (!selected) return
      const text = ids.length > 1 ? commands.copyMany(ids, { system: false }) : commands.copy(selected, { system: false })
      if (!text) return
      event.clipboardData?.setData('text/plain', text)
      event.preventDefault()
    }
    const onPaste = (event: ClipboardEvent) => {
      if (isTypingTarget(event.target)) return
      event.preventDefault()
      commands.paste(event.clipboardData?.getData('text/plain') ?? null)
    }
    window.addEventListener('copy', onCopy)
    window.addEventListener('paste', onPaste)
    return () => {
      window.removeEventListener('copy', onCopy)
      window.removeEventListener('paste', onPaste)
    }
  }, [commands, store])

  /* ---------------------------------------------------------------- saving & leaving ------- */
  useEffect(() => {
    const onBlur = () => void autosave.flush()
    const onVisibility = () => document.visibilityState === 'hidden' && void autosave.flush()
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!autosave.pending) return
      void autosave.flush()
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('blur', onBlur)
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => {
      window.removeEventListener('blur', onBlur)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('beforeunload', onBeforeUnload)
    }
  }, [autosave])

  const blocker = useBlocker(({ currentLocation, nextLocation }) => autosave.pending && currentLocation.pathname !== nextLocation.pathname)
  useEffect(() => {
    if (blocker.state !== 'blocked') return
    let active = true
    void autosave.flush().then((ok) => {
      if (!active) return
      if (ok) blocker.proceed()
      else setLeaveOpen(true)
    })
    return () => {
      active = false
    }
  }, [blocker, autosave])

  const chooseConflict = (choice: 'theirs' | 'mine') => {
    setConflictPending(true)
    autosave
      .resolveConflict(choice)
      .catch((error: unknown) => toast.error(error instanceof Error ? errorMessage(error) : translate('builderEditor.load.failed')))
      .finally(() => setConflictPending(false))
  }

  const refreshList = flow.refreshList

  const rename = async (title: string) => {
    try {
      const updated = await renameDocument(documentInfo.id, title)
      store.getState().setDocument({ title: updated.title ?? title })
      refreshList()
    } catch (error) {
      toast.error(error instanceof Error ? errorMessage(error) : translate('builderEditor.rename.failed'))
      throw error
    }
  }

  const showProblem = () => {
    const state = store.getState()
    const first = Object.keys(state.errors).find((id) => id !== '' && findNode(state.content, id))
    state.select(first ?? null)
    if (first) commands.reveal(first)
  }

  const openPreviewRef = useRef<() => Promise<void>>(async () => undefined)
  const openPreview = async () => {
    // B22b: a product page layout previews on its "Preview with" product.
    const url = productPreviewUrl(store.getState().document.preview_url, layoutSlug)
    if (!url) return
    // Opened before the save so the browser does not block it as a pop-up.
    const win = window.open('', '_blank')
    const saved = await autosave.flush()
    if (!saved) toast.warning(translate('builderEditor.preview.unsaved'))
    if (win) {
      win.opener = null
      win.location.href = url
    } else {
      window.open(url, '_blank', 'noopener')
    }
  }

  useLayoutEffect(() => {
    openPreviewRef.current = openPreview
  })

  const cancelPlanned = async () => {
    const planned = store.getState().document.schedule
    try {
      const detail = await cancelSchedule(documentInfo.id)
      store.getState().setDocument({ schedule: detail?.schedule ?? null })
      toast.success(translate('builderEditor.schedule.cancelled', { noun: info.noun, time: formatStoreTime(planned?.publish_at, timeZone) }))
      refreshList()
    } catch (error) {
      if (error instanceof ApiError && error.code === 'NOTHING_SCHEDULED') {
        store.getState().setDocument({ schedule: null })
        toast.info(translate('builderEditor.schedule.nothing'))
        refreshList()
        return
      }
      toast.error(error instanceof Error ? errorMessage(error) : translate('builderEditor.schedule.cancelFailed'))
    }
  }

  /** B11: the submitter takes a pending request back (the draft stays). */
  const withdraw = async () => {
    const review = store.getState().document.review
    if (!review) return
    try {
      await withdrawReview(review.id)
      store.getState().setDocument({ review: null })
      toast.success(translate('builderEditor.review.withdrawn'))
      refreshList()
    } catch (error) {
      if (error instanceof ApiError && error.code === 'REVIEW_NOT_PENDING') {
        toast.info(translate('builderEditor.review.decided'))
        void reviewDecided()
        return
      }
      toast.error(error instanceof Error ? errorMessage(error) : translate('builderEditor.review.withdrawFailed'))
    }
  }

  /** After a decision on this document's review: where it stands now (the draft stays as it is). */
  const reviewDecided = async () => {
    try {
      const detail = await fetchDocument(documentInfo.id)
      store.getState().setDocument({ published: detail.published, schedule: detail.schedule ?? null, review: detail.review ?? null })
    } catch {
      // The chips catch up on the next open.
    }
    refreshList()
  }

  const replaceDraft = async (load: () => Promise<DocumentDetail>, message: string) => {
    autosave.reset()
    try {
      const detail = await load()
      store.getState().load(detail)
      toast.success(message)
      refreshList()
    } catch (error) {
      toast.error(error instanceof Error ? errorMessage(error) : translate('builderEditor.generic.failed'))
    }
  }

  /** B8b: the popup's on / off switch (not versioned, takes effect at once). */
  const switchPopup = async (active: boolean) => {
    setActivePending(true)
    try {
      const updated = await setPopupActive(documentInfo.id, active)
      store.getState().setDocument({ active: updated?.active ?? active })
      toast.success(active ? translate('builderEditor.popup.on') : translate('builderEditor.popup.off'))
      refreshList()
    } catch (error) {
      toast.error(error instanceof ApiError && error.status === 422 ? errorMessage(error) : translate('builderEditor.popup.switchFailed'))
    } finally {
      setActivePending(false)
    }
  }

  const restore = (entry: VersionEntry) =>
    replaceDraft(
      () => restoreVersion(documentInfo.id, entry.id),
      entry.kind === 'version' && entry.number !== null && !entry.name
        ? translate('builderEditor.restore.version', { number: String(entry.number) })
        : translate('builderEditor.restore.named', { name: entryTitle(entry) }),
    ).then(() => setHistoryOpen(false))

  /** B11: what compare needs (the draft as drawn now, the theme, element names). */
  const compareSupport: CompareSupport = {
    src: canvasSrc,
    bootstrap: canvasContext.bootstrap,
    surroundings,
    emptyText: t('builderEditor.compare.empty', { noun: info.noun }),
    theme: themeSettings as CanvasThemeSettings | null,
    draft: () => ({ sections: toRenderTree(expanded.content, { locale: EDITOR_LOCALE, now: Date.now() }), data: preview.data, media: preview.media, popup: popupSettings ?? null }),
    typeLabel: (type) => registry.types.find((t) => (t.type as string) === type)?.label ?? (type === 'section' ? t('builderEditor.type.section') : type === 'column' ? t('builderEditor.type.column') : type),
  }

  /* ---------------------------------------------------------------- drag & drop ------------ */
  const sensors = useSensors(useSensor(PointerSensor, POINTER_SENSOR), useSensor(KeyboardSensor, KEYBOARD_SENSOR))
  const [dragged, setDragged] = useState<Dragged | null>(null)
  /** A pointer drag (the canvas overlay catches the pointer); keyboard drags work in Layers only. */
  const [pointerDrag, setPointerDrag] = useState(false)
  const [canvasDrop, setCanvasDrop] = useState<DropResult | null>(null)
  const [layerDrop, setLayerDrop] = useState<{ target: DropTarget; indicator: LayerIndicator } | null>(null)
  const start = useRef<{ x: number; y: number } | null>(null)
  /** What is being dragged: the canvas bar's grip unmounts once a drag starts, taking its draggable data with it. */
  const draggedNow = useRef<Dragged | null>(null)
  const edge = useRef(0)
  /*
   * B23a: smooth on long pages. The canvas's place on screen is read once per drag; pointer moves
   * are worked out once per animation frame (onDragMove and onDragOver of one move count once); an
   * unchanged drop place keeps its state, so the editor draws again only when the indicator moves.
   * `drop` holds what a drop lands on now.
   */
  const toCanvas = useRef<ReturnType<CanvasHandle['pointMapper']> | null>(null)
  const drop = useRef<{ canvas: DropResult | null; layer: { target: DropTarget; indicator: LayerIndicator } | null }>({ canvas: null, layer: null })
  const pendingMove = useRef<DragMoveEvent | null>(null)
  const moveFrame = useRef(0)
  const view = useRef<{ content: BuilderContent; device: Device; view: BuilderContent } | null>(null)
  useEffect(() => () => cancelAnimationFrame(moveFrame.current), [])

  useEffect(() => {
    if (!dragged) return
    const timer = setInterval(() => {
      if (edge.current !== 0) canvas.current?.scrollBy(edge.current * 18)
    }, 40)
    return () => clearInterval(timer)
  }, [dragged, canvas])

  const resetDrag = () => {
    draggedNow.current = null
    setDragged(null)
    setPointerDrag(false)
    setCanvasDrop(null)
    setLayerDrop(null)
    start.current = null
    edge.current = 0
    toCanvas.current = null
    drop.current = { canvas: null, layer: null }
    pendingMove.current = null
    cancelAnimationFrame(moveFrame.current)
    moveFrame.current = 0
    view.current = null
  }

  const onDragStart = (event: DragStartEvent) => {
    const data = event.active.data.current as { dragged?: Dragged } | undefined
    if (!data?.dragged) return
    draggedNow.current = data.dragged
    setDragged(data.dragged)
    const activator = event.activatorEvent
    start.current = activator && 'clientX' in activator ? { x: (activator as PointerEvent).clientX, y: (activator as PointerEvent).clientY } : null
    setPointerDrag(start.current !== null)
    toCanvas.current = start.current ? (canvas.current?.pointMapper() ?? null) : null
  }

  const showDrop = (canvasNext: DropResult | null, layerNext: { target: DropTarget; indicator: LayerIndicator } | null) => {
    const now = drop.current
    if (!sameDrop(now.canvas, canvasNext)) setCanvasDrop(canvasNext)
    else canvasNext = now.canvas
    const sameLayer = now.layer === layerNext || (!!now.layer && !!layerNext && now.layer.indicator?.rowId === layerNext.indicator?.rowId && now.layer.indicator?.position === layerNext.indicator?.position && sameTarget(now.layer.target, layerNext.target))
    if (!sameLayer) setLayerDrop(layerNext)
    else layerNext = now.layer
    drop.current = { canvas: canvasNext, layer: layerNext }
  }

  /** The content positions are worked out on (B12: a tablet's or phone's own order), kept while it is the same. */
  const dropView = () => {
    const { content, device } = store.getState()
    if (view.current?.content !== content || view.current.device !== device) view.current = { content, device, view: deviceView(content, device) }
    return view.current.view
  }

  const applyMove = () => {
    const event = pendingMove.current
    pendingMove.current = null
    const item = (event?.active.data.current as { dragged?: Dragged } | undefined)?.dragged ?? draggedNow.current
    if (!event || !item) return
    if (start.current) {
      const x = start.current.x + event.delta.x
      const y = start.current.y + event.delta.y
      const point = toCanvas.current?.(x, y)
      if (point && canvas.current) {
        const viewport = canvas.current.viewport()
        edge.current = point.y < AUTOSCROLL_EDGE ? -1 : viewport.h > 0 && point.y > viewport.h - AUTOSCROLL_EDGE ? 1 : 0
        return showDrop(computeDropTarget(dropView(), canvas.current.rects(), point, item, viewport.w, canvas.current.itemRects?.()), null)
      }
      edge.current = 0
    }
    const over = event.over
    const overData = over?.data.current as { nodeId?: string } | undefined
    if (!over || !overData?.nodeId) return showDrop(null, null)
    const active = event.active.rect.current.translated
    const middle = active ? active.top + active.height / 2 : 0
    const half = middle < over.rect.top + over.rect.height / 2 ? 'top' : 'bottom'
    const result = layerDropTarget(dropView(), overData.nodeId, half, item)
    showDrop(null, result ? { target: result.target, indicator: { rowId: result.rowId, position: result.position } } : null)
  }

  const onDragMove = (event: DragMoveEvent) => {
    pendingMove.current = event
    moveFrame.current ||= requestAnimationFrame(() => {
      moveFrame.current = 0
      applyMove()
    })
  }

  const onDragEnd = (event: DragEndEvent) => {
    const item = (event.active.data.current as { dragged?: Dragged } | undefined)?.dragged ?? draggedNow.current
    // A move still waiting for its frame is where the pointer is now.
    applyMove()
    const layers = drop.current.canvas === null
    const dropped = drop.current.canvas?.target ?? drop.current.layer?.target ?? null
    resetDrag()
    if (!item || !dropped) return
    // U3: a locked item stays where it is.
    if (item.kind === 'node' && commands.held([item.id])) return
    // CB4: an own input among a checkout part's fields, the same on every device.
    if (dropped.kind === 'checkout-box') {
      if (item.kind === 'new') void commands.insert(item.type, dropped, item.fieldKind, item.part).then((ok) => ok && hideAfterInsert())
      else {
        commands.move(item.id, dropped)
        commands.reveal(item.id)
      }
      return
    }
    // B12: in Tablet / Mobile view a move within its own place changes only that device's order.
    const state = store.getState()
    const resolved = resolveDeviceDrop(state.content, state.device, item, dropped)
    if (resolved.kind === 'device') {
      if (item.kind === 'node' && state.apply(resolved.edit, { select: item.id })) commands.reveal(item.id)
      return
    }
    const target = resolved.target
    if (resolved.movesEverywhere && item.kind === 'node') toast.info(translate('builderEditor.drop.allDevices', { device: DEVICE_LABEL[state.device].toLowerCase() }))
    if (item.kind === 'template') {
      if (single) return
      // Templates are whole sections: they only go between sections.
      if (target.kind === 'new-section') void templateInserter.insert({ id: item.id, name: item.name }, target.index)
    } else if (item.kind === 'new') void commands.insert(item.type, target, item.fieldKind, item.part).then((ok) => ok && hideAfterInsert())
    else {
      commands.move(item.id, target, layers)
      commands.reveal(item.id)
    }
  }

  const draggedLabel = dragged ? (dragged.kind === 'template' ? dragged.name : dragged.kind === 'new' ? (partTiles(content, dragged.part ? appPage : null).find((part) => part.id === dragged.part)?.label ?? CHECKOUT_FIELD_KINDS.find((field) => field.kind === dragged.fieldKind)?.label ?? registry.types.find((t) => t.type === dragged.type)?.label ?? dragged.type) : (() => {
    const info = findNode(content, dragged.id)
    return info ? nodeLabel(info.node, registry) : ''
  })()) : ''

  const selectedNode = selectedInfo?.node ?? null
  // B12: several selected — the inspector shows the Common style form for them (global section references left out).
  const inspectorNodes = useMemo<BuilderNode[] | undefined>(
    () => (several ? selectedNodes(content, selectedIds).map((n) => n.node).filter((node) => !isGlobalRef(node)) : undefined),
    [several, content, selectedIds],
  )
  const selectedRef = globalRefOf(selectedNode)
  const globalSettings = single && selectedNode === null
  const inspectorDocument = {
    id: documentInfo.id,
    // B9: inside a global the inspector treats it as the context it is made for.
    kind: documentInfo.kind === 'global' ? (documentInfo.context ?? 'page') : documentInfo.kind,
    key: documentInfo.key,
    title: documentInfo.title,
    path: documentInfo.path,
    published: documentInfo.published ? { number: documentInfo.published.number, published_at: documentInfo.published.published_at ?? '' } : null,
    active: documentInfo.active,
    target: documentInfo.target,
    canPublish,
    activePending,
    storeUrl: canvasContext.store_url,
  }
  /* ---------------------------------------------------------------- B12 command box --------- */
  const commandActions = useMemo<CommandActions>(
    () => ({
      publish: canPublish && !readOnly
        ? () => {
            showPublish()
            void runServerCheck(store.getState().content)
          }
        : null,
      submit:
        !canPublish && canSubmit && !readOnly
          ? () => {
              showSubmit()
              void runServerCheck(store.getState().content)
            }
          : null,
      preview: documentInfo.preview_url ? () => void openPreviewRef.current() : null,
      check: openCheck,
      history: () => setHistoryOpen(true),
      styles: app ? null : () => setStylesOpen(true),
      shortcuts: () => setShortcutsOpen(true),
      motion: app ? null : openMotionThemes,
      tour: app ? null : startTour,
      easy: { on: easy, set: setEasy },
      resetTips,
    }),
    [canPublish, canSubmit, runServerCheck, showPublish, showSubmit, store, documentInfo.preview_url, openCheck, readOnly, openMotionThemes, startTour, easy, setEasy, resetTips, app],
  )
  const insightsShown = insights.open && !checkOpen
  const abShown = abAvailable && ab.open && !checkOpen && !insightsShown
  const commentsShown = comments.open && !checkOpen && !insightsShown && !abShown
  const baseCommandItems = useCommandItems(commandOpen, commandActions, showTemplatesTab ? templates : null)
  // B21 "What next?": the canvas strip under the last section and Ctrl+K "Suggested next" (pages only).
  const next = useNextSections(showTemplatesTab ? templates : null, !readOnly)
  const nextCommands = next.commandItems
  const commandItems = useMemo(() => (commandOpen && nextCommands.length > 0 ? [...nextCommands, ...baseCommandItems] : baseCommandItems), [commandOpen, nextCommands, baseCommandItems])
  const nextStrip = useCallback(
    (place: NextStripPlace) => (
      <NextStripHost
        place={place}
        next={next}
        onMore={() => {
          setCollapsed(null)
          setTab('templates')
        }}
      />
    ),
    [next, setTab, setCollapsed],
  )

  const labelOf = useCallback((id: string) => {
    const info = findNode(store.getState().content, ownerOf(id))
    return info ? nodeName(info.node, registry, globals) : ''
  }, [registry, store, ownerOf, globals])

  /* ---------------------------------------------------------------- B16 comments ----------- */
  /** A global section reference is drawn as its global's section: the first drawn id it owns. */
  const drawIds = useMemo(() => {
    const result = new Map<string, string>()
    for (const [inner, owner] of expanded.owners) if (!result.has(owner)) result.set(owner, inner)
    return result
  }, [expanded])
  const showNode = useCallback(
    (id: string) => {
      const state = store.getState()
      if (!findNode(state.content, id)) return
      state.select(id)
      commands.reveal(id)
    },
    [store, commands],
  )
  const commentLabel = useCallback((id: string) => {
    const found = findNode(content, id)
    return found ? nodeName(found.node, registry, globals) : null
  }, [content, registry, globals])
  const { threads: commentThreads, numbers: commentNumbers, activeId: activeThread, setActiveId: setActiveThread, setFilter: setCommentFilter } = comments
  const pickThread = useCallback(
    (id: string) => {
      const thread = commentThreads.find((t) => t.id === id)
      setActiveThread(id)
      setCommentFilter(thread && !isOpen(thread) ? 'resolved' : 'open')
      if (thread?.node_id) showNode(thread.node_id)
    },
    [commentThreads, setActiveThread, setCommentFilter, showNode],
  )
  const pinLayer = useMemo<CommentPinLayer | null>(() => {
    if (!commentsShown) return null
    const pins = commentThreads
      .filter((t) => (isOpen(t) || t.id === activeThread) && t.node_id !== null && !t.node_removed && findNode(content, t.node_id) !== null)
      .map((t) => {
        const number = commentNumbers.get(t.id) ?? 0
        const nodeId = t.node_id!
        const body = t.body.length > 80 ? `${t.body.slice(0, 80)}…` : t.body
        return {
          id: t.id,
          number,
          drawId: drawIds.get(nodeId) ?? nodeId,
          anchor: t.anchor,
          active: t.id === activeThread,
          label: t.author ? translate('builderEditor.comment.labelBy', { number: String(number), author: t.author.name, body }) : translate('builderEditor.comment.label', { number: String(number), body }),
        }
      })
    return { pins, onPick: pickThread }
  }, [commentsShown, commentThreads, activeThread, commentNumbers, content, drawIds, pickThread])
  /** Comment mode: the part of the page clicked on gets a pin where it was clicked. */
  const dropComment = useCallback(
    (point: { x: number; y: number }) => {
      const rects = canvas.current?.rects() ?? {}
      const hit = hitNode(rects, point, (id) => {
        const found = findNode(expanded.content, id)
        return found !== null && found.kind !== 'column'
      })
      if (!hit) return void toast.info(translate('builderEditor.comment.clickTarget'))
      const owner = ownerOf(hit) ?? hit
      const rect = rects[owner === hit ? hit : (drawIds.get(owner) ?? hit)] ?? rects[hit]!
      store.getState().select(owner)
      startComment({ nodeId: owner, anchor: anchorIn(rect, point) })
    },
    [canvas, expanded, ownerOf, drawIds, store, startComment],
  )
  // B16: a bell notification opens the editor at a comment (`?comment=<thread id>`).
  const [searchParams, setSearchParams] = useSearchParams()
  const deepComment = searchParams.get('comment')
  const deepTried = useRef<string | null>(null)
  const refreshComments = comments.refresh
  const commentsLoading = comments.loading
  useEffect(() => {
    if (!deepComment || commentsLoading) return
    const thread = commentThreads.find((t) => t.id === deepComment || t.replies.some((r) => r.id === deepComment))
    if (!thread && deepTried.current !== deepComment) {
      // Maybe newer than what we have: fetch again once.
      deepTried.current = deepComment
      void refreshComments()
      return
    }
    setSearchParams((params) => {
      params.delete('comment')
      return params
    }, { replace: true })
    setCheckOpen(false)
    setInsightsOpen(false)
    ab?.setOpen(false)
    setCommentsOpen(true)
    setCollapsed(null)
    if (!thread) return void toast.info(translate('builderEditor.comment.deleted'))
    pickThread(thread.id)
  }, [deepComment, commentsLoading, commentThreads, refreshComments, setSearchParams, setInsightsOpen, ab, setCommentsOpen, pickThread, setCollapsed])
  /* ---------------------------------------------------------------- B23b left rail --------- */
  const railActive: RailItem = checkOpen ? 'check' : insightsShown ? 'insights' : abShown ? 'ab' : commentsShown ? 'comments' : tab
  // What is open; a change (any panel opened from anywhere) shows a hidden panel again.
  const railKey = `${checkOpen}|${insights.open}|${ab?.open ?? false}|${comments.open}|${tab}`
  // B24c: the focus key hides it too (a rail press ends that).
  // R13: a tablet-sized window opens with the left panel closed, so the canvas gets the room (set before the first paint).
  // Its rail item, or any panel opened from elsewhere, shows it again. After Easy mode's start (B24a), which may pick Templates.
  const [tabletStart, setTabletStart] = useState(isTabletWindow)
  if (tabletStart && phoneStart !== null) {
    setTabletStart(false)
    setCollapsed({ item: railActive, key: railKey })
  }
  const panelHidden = focusMode || (collapsed !== null && collapsed.item === railActive && collapsed.key === railKey)
  const pickRail = (item: RailItem) => {
    // B24a: Colours & fonts opens the Site styles drawer; the panel stays as it is.
    if (item === 'styles') return setStylesOpen(true)
    if (focusMode) {
      setFocusMode(false)
      if (item === railActive) return setCollapsed(null)
    }
    if (item === railActive) return setCollapsed(panelHidden ? null : { item, key: railKey })
    setCollapsed(null)
    if (item === 'check') return openCheck()
    if (item === 'ab') return ab?.setOpen(true)
    setCheckOpen(false)
    if (item !== 'insights') setInsightsOpen(false)
    if (item !== 'comments') comments.setOpen(false)
    ab?.setOpen(false)
    if (item === 'insights') return insights.setOpen(true)
    if (item === 'comments') return comments.setOpen(true)
    setTab(item)
  }
  // B24c: on a laptop screen (≤ 1366 px) the Add / Templates panel steps aside after an insert from it (its rail item shows it again).
  const hideAfterInsert = () => {
    if ((railActive === 'add' || railActive === 'templates') && !panelHidden && isNarrowScreen()) setCollapsed({ item: railActive, key: railKey })
  }
  const templateInserter: TemplateInserter = {
    ...templates,
    insert: (template, index) =>
      templates.insert(template, index).then((ok) => {
        if (ok) hideAfterInsert()
        return ok
      }),
  }
  const railTabs: Record<'add' | 'layers' | 'templates' | 'global', RailEntry> = {
    add: { id: 'add', label: t('builderEditor.tab.add'), icon: PlusIcon },
    layers: { id: 'layers', label: t('builderEditor.tab.layers'), icon: LayersIcon },
    templates: { id: 'templates', label: t('builderEditor.tab.templates'), icon: LayoutTemplateIcon },
    global: { id: 'global', label: t('builderEditor.tab.global'), icon: GlobeIcon },
  }
  const TabIcon = railTabs[tab].icon
  const checkCount = check.counts.errors + check.counts.warnings
  const railGroups: RailEntry[][] = [
    [
      railTabs.add,
      railTabs.layers,
      ...(showTemplatesTab ? [railTabs.templates] : []),
      ...(showGlobalTab ? [railTabs.global] : []),
      ...(app ? [] : [{ id: 'styles' as const, label: t('builderEditor.rail.styles'), icon: PaletteIcon, testId: 'styles-button', tour: 'styles' as const, dialog: true }]),
    ],
    [
      {
        id: 'check',
        label: t('builderEditor.cmd.check'),
        icon: ListChecksIcon,
        testId: 'check-page-button',
        badge:
          checkCount > 0 ? (
            <Badge variant={check.counts.errors > 0 ? 'destructive' : 'warning'} className={RAIL_BADGE} data-testid="check-badge">
              <span aria-hidden>{checkCount}</span>
              <span className="sr-only">
                {[check.counts.errors > 0 && t('builderEditor.check.errors', { count: check.counts.errors }), check.counts.warnings > 0 && t('builderEditor.check.warnings', { count: check.counts.warnings })].filter(Boolean).join(', ')}
              </span>
            </Badge>
          ) : undefined,
      },
      {
        id: 'comments',
        label: t('builderEditor.comments.label'),
        icon: MessageSquareIcon,
        testId: 'comments-button',
        badge:
          comments.openCount > 0 ? (
            <Badge variant="info" className={RAIL_BADGE} data-testid="comments-count">
              <span aria-hidden>{comments.openCount}</span>
              <span className="sr-only">{t('builderEditor.comments.open', { count: comments.openCount })}</span>
            </Badge>
          ) : undefined,
      },
      ...(insights.available ? [{ id: 'insights' as const, label: t('builderEditor.insights.label'), icon: ChartColumnIcon, testId: 'insights-button' }] : []),
      ...(abAvailable && (!easy || abCount > 0)
        ? [
            {
              id: 'ab' as const,
              label: t('builderEditor.ab.label'),
              icon: FlaskConicalIcon,
              testId: 'ab-tests-button',
              badge:
                abCount > 0 ? (
                  <Badge variant="secondary" className={RAIL_BADGE} data-testid="ab-tests-count">
                    <span aria-hidden>{abCount}</span>
                    <span className="sr-only">{t('builderEditor.ab.count', { count: abCount })}</span>
                  </Badge>
                ) : undefined,
            },
          ]
        : []),
    ],
  ]
  const selectionForComment = useMemo(() => {
    const owner = ownerOf(selection)
    const found = owner ? findNode(content, owner) : null
    return found && found.kind !== 'column' ? { id: found.node.id, label: nodeName(found.node, registry, globals) } : null
  }, [selection, ownerOf, content, registry, globals])

  /* ---------------------------------------------------------------- B16 download a copy ---- */
  const downloadCopy = async () => {
    if (!(await autosave.flush())) toast.warning(translate('builderEditor.download.unsaved'))
    try {
      const name = await downloadExport(documentInfo.id, documentInfo.title)
      toast.success(translate('builderEditor.download.done', { name }))
    } catch (error) {
      if (error instanceof ApiError && error.code === 'EXPORT_TOO_LARGE') {
        toast.error(translate('builderEditor.download.tooLarge'))
      } else toast.error(error instanceof Error ? errorMessage(error) : translate('builderEditor.download.failed'))
    }
  }

  return (
    <OpenNodeMenuContext value={readOnly ? null : openNodeMenu}>
    <TemplateSampleContext value={templateSample}>
    <MotionUiContext value={app ? null : motionUi}>
    <EaseContext value={ease.ui}>
    <LayoutUiContext value={app ? null : layoutUi}>
    <DndContext sensors={readOnly ? NO_SENSORS : sensors} collisionDetection={collision} onDragStart={onDragStart} onDragMove={onDragMove} onDragOver={(e) => onDragMove(e as unknown as DragMoveEvent)} onDragEnd={onDragEnd} onDragCancel={resetDrag} autoScroll={{ layoutShiftCompensation: false }}>
      <div className="fixed inset-0 z-40 flex flex-col bg-background text-foreground" data-testid="store-builder-editor">
        <Toolbar
          canPublish={canPublish}
          livePage={livePage}
          canSubmit={canSubmit}
          onSubmitReview={() => {
            showSubmit()
            void runServerCheck(store.getState().content)
          }}
          status={
            <>
              <ScheduleChip
                schedule={documentInfo.schedule}
                timeZone={timeZone}
                canChange={canPublish}
                onCancel={cancelPlanned}
                onReschedule={() => {
                  showPublish()
                }}
              />
              <ReviewChip
                review={documentInfo.review}
                canPublish={canPublish}
                onOpenReview={() => setReviewId(documentInfo.review?.id ?? null)}
                onResubmit={() => {
                  showSubmit()
                }}
                onWithdraw={withdraw}
              />
            </>
          }
          onRename={rename}
          onPreview={() => void openPreview()}
          onPublish={() => {
            showPublish()
            // B10: the server checks the content about to be published (errors never block it).
            void runServerCheck(store.getState().content)
          }}
          onDiscard={() => setDiscardOpen(true)}
          onHistory={() => setHistoryOpen(true)}
          onShowProblem={showProblem}
          bangla={bangla}
          onCommandBox={() => setCommandOpen(true)}
          onShortcuts={() => setShortcutsOpen(true)}
          previewAs={!app && (!easy || previewContext !== null)}
          ease={{ easy, onEasy: setEasy, onTour: app ? undefined : startTour, onResetTips: resetTips }}
          sample={showSample}
          readOnly={readOnly}
          people={people}
          onDownload={canManage && !app && documentInfo.kind !== 'theme' ? () => void downloadCopy() : undefined}
          onMotionThemes={app ? undefined : openMotionThemes}
          onPlayPage={app ? undefined : playPage}
        />
        <PresenceBanner ui={presenceUi} />
        <div className="flex min-h-0 flex-1">
          <nav aria-label={t('builderEditor.panels.label')} data-tour="add" className="flex shrink-0 border-r bg-background">
            <LeftRail groups={railGroups} active={railActive} open={!panelHidden} onPick={pickRail} />
            <div hidden={panelHidden} className="flex w-72 min-w-0 flex-col" data-testid="left-panel">
            {checkOpen && (
              <CheckPanel
                check={check}
                speed={!app}
                labelOf={(id) => {
                  const info = findNode(expanded.content, id)
                  return info ? nodeName(info.node, registry, globals) : null
                }}
                onShow={showIssue}
                onFix={runFix}
                onClose={() => setCheckOpen(false)}
              />
            )}
            {insightsShown && (
              <InsightsPanel
                insights={insights}
                noun={info.noun}
                published={documentInfo.published !== null}
                timeZone={timeZone}
                device={device}
                onDevice={(next) => store.getState().setDevice(next)}
                nameOf={(id) => {
                  const found = findNode(content, id)
                  return found ? nodeName(found.node, registry, globals) : null
                }}
                onShowSection={(id) => {
                  store.getState().select(id)
                  commands.reveal(id)
                }}
                onClose={() => insights.setOpen(false)}
              />
            )}
            {abShown && <ExperimentsPanel canPublish={canPublish} canView={canViewInsights} timeZone={timeZone} onClose={() => ab.setOpen(false)} />}
            {commentsShown && (
              <CommentsPanel
                ui={comments}
                documentId={documentInfo.id}
                labelOf={commentLabel}
                onShowNode={showNode}
                selection={selectionForComment}
                timeZone={timeZone}
                flush={() => autosave.flush()}
                onClose={() => comments.setOpen(false)}
              />
            )}
            <div hidden={checkOpen || insightsShown || abShown || commentsShown} className="flex min-h-0 flex-1 flex-col">
              <PanelHeader
                title={railTabs[tab].label}
                icon={<TabIcon />}
                onClose={() => setCollapsed({ item: tab, key: railKey })}
                closeLabel={t('builderEditor.rail.hidePanel')}
              />
              {tab === 'add' && (
                // B16: nothing can be added while someone else edits.
                <fieldset disabled={readOnly} className="m-0 flex min-h-0 min-w-0 flex-1 flex-col border-0 p-0">
                  <AddPanel registry={registry} context={context} template={template} canCustomHtml={canCustomHtml} onInserted={hideAfterInsert} />
                </fieldset>
              )}
              {tab === 'layers' && <LayersPanel indicator={layerDrop?.indicator ?? null} />}
              {tab === 'global' && showGlobalTab && (
                <fieldset disabled={readOnly} className="m-0 flex min-h-0 min-w-0 flex-1 flex-col border-0 p-0">
                  <GlobalSectionsPanel context={context} enabled />
                </fieldset>
              )}
              {tab === 'templates' && (
                <fieldset disabled={readOnly} className="m-0 flex min-h-0 min-w-0 flex-1 flex-col border-0 p-0">
                  <TemplatesPanel context={context} currentPreset={themeSettings?.preset ?? null} inserter={templateInserter} enabled />
                </fieldset>
              )}
            </div>
            </div>
          </nav>
          <main aria-label={t('builderEditor.canvas.label')} className="flex min-w-0 flex-1 flex-col" data-canvas-keys data-tour="canvas">
            {documentInfo.kind === 'global' ? <GlobalDocBar /> : info.placement && (
              <div className="flex h-10 shrink-0 items-center gap-2 border-b bg-background px-3">
                <Popover>
                  <PopoverTrigger asChild>
                    <Button type="button" variant="ghost" size="icon-sm" aria-label={t('builderEditor.placement.details')} className="text-muted-foreground">
                      <InfoIcon />
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent align="start" className="w-96 text-sm">
                    <p>{info.placement}</p>
                    {productLayout && !layoutProduct && <p className="text-xs text-muted-foreground">{t('builderEditor.product.noneYet')}</p>}
                    {productZone && <p className="text-xs text-muted-foreground">{canvasProduct ? t('builderEditor.product.canvasOn', { name: canvasProduct.name }) : t('builderEditor.product.noMatch')}</p>}
                  </PopoverContent>
                </Popover>
                <p role="note" data-testid="document-placement" className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
                  {info.placement}
                  {productLayout && !layoutProduct && (
                    <span data-testid="preview-product-note">
                      {' · '}
                      {t('builderEditor.product.noneYet')}
                    </span>
                  )}
                  {productZone && (
                    <span data-testid="preview-product-note">
                      {' · '}
                      {canvasProduct ? t('builderEditor.product.canvasOn', { name: canvasProduct.name }) : t('builderEditor.product.noMatch')}
                    </span>
                  )}
                </p>
                {productLayout && <ProductPreviewPicker value={layoutProduct} onChange={setChosenProduct} />}
                {isPopup && (
                  <Button type="button" variant="outline" size="sm" onClick={() => select(null)} aria-pressed={selection === null}>
                    <SlidersHorizontalIcon data-icon="inline-start" /> {t('builderEditor.popup.settings')}
                  </Button>
                )}
              </div>
            )}
            {ghost && (
              <TemplatePreviewBar
                name={ghost.template.name}
                pending={templates.pendingId !== null}
                onInsert={() => void templateInserter.insert(ghost.template)}
                onCancel={() => templates.cancelPreview?.()}
              />
            )}
            <CanvasFrame
              src={canvasSrc}
              surroundings={surroundings}
              chrome={chrome}
              onOpenPart={openPart}
              popup={popupSettings}
              product={canvasProduct}
              previewProduct={layoutSlug}
              scrollProgress={content.scroll_progress}
              emptyText={info.empty}
              bootstrap={canvasBootstrap}
              locale={canvasLocale}
              sections={canvasArms.sections}
              data={preview.data}
              media={preview.media}
              pending={preview.pending}
              selection={selection}
              selectedIds={selectedIds}
              deviceOrder={canvasDeviceOrder}
              hover={hover}
              errorIds={errorIds}
              device={device}
              laptop={designView === 'laptop'}
              dragging={dragged !== null && pointerDrag}
              indicator={canvasDrop?.indicator ?? null}
              onSelect={(id, gesture, item) => {
                const owner = ownerOf(id)
                const state = store.getState()
                // B24c: a previewed template's sections are not on the page yet.
                if (owner && ghost && !findNode(state.content, owner)) return
                // CB4, OP1: a second click on the one checkout form or order summary goes into it: the clicked field or part, by itself.
                if (item && owner && owner === state.selection && state.selectedIds.length <= 1 && !gesture?.toggle && !gesture?.range && !readOnly && OPENS_INTO_PARTS.has(findNode(state.content, owner)?.node.type ?? '')) {
                  commands.openParts(item)
                  return
                }
                // B12: Ctrl/Cmd+click adds or takes out, Shift+click adds the items between.
                if (owner && gesture?.toggle) state.toggleSelect(owner)
                else if (owner && gesture?.range) state.selectRange(owner)
                else if (owner || !(gesture?.toggle || gesture?.range)) select(owner)
              }}
              onHover={(id) => setHover(ownerOf(id))}
              onKey={handleKey}
              onContextMenu={(id, at) => {
                const owner = ownerOf(id)
                // B24c: a previewed template's sections are not on the page yet.
                if (owner) openNodeMenu(owner, at)
              }}
              toolbar={() => (readOnly ? null : <MiniToolbar theme={inspectorTheme} onEditText={editText} onReplacePicture={setReplaceId} />)}
              hoverLabel={labelOf}
              handleRef={canvas}
              theme={themeSettings as CanvasThemeSettings | null}
              resizeRow={readOnly ? null : resizeRow}
              onResize={onResize}
              fonts={fonts}
              onEdit={onCanvasEdit}
              spacing={readOnly ? null : spacing}
              uploads={uploads}
              heat={checkOpen ? null : insights.heat}
              previewAs={previewContext}
              previewMotion={previewMotion}
              audienceBadges={audience.badges}
              deviceHidden={deviceHidden}
              arms={canvasArms.layer}
              pageContext={livesText ? templateSample.context : undefined}
              pageSample={templateSample.sample}
              pins={pinLayer}
              onCommentAt={comments.mode && commentsShown ? dropComment : null}
              nextStrip={readOnly || single || isPopup || app ? null : nextStrip}
              onSmallTargets={setSmallTargets}
            />
            <Later when={timelineId !== null}>
              <MotionTimelinePanel nodeId={timelineId} onClose={closeTimeline} />
            </Later>
            <Later when={layoutSectionId !== null}>
              <LayoutVariantsPanel sectionId={layoutSectionId} onClose={closeLayouts} />
            </Later>
            {!app && <CanvasTips />}
          </main>
          <InspectorDock folded={inspectorFolded} overlay={selection !== null || selectedIds.length > 0} hidden={focusMode} onFold={foldInspector}>
            {/* B9: a global section reference has its own panel; so does a global's document with nothing selected. */}
            {selectedRef ? <GlobalRefPanel node={selectedRef} /> : globalSettings && <GlobalDocPanel onOpenSiteStyles={() => setStylesOpen(true)} />}
            {/* The inspector stays mounted (it hosts the new-element setup dialog). */}
            <div hidden={selectedRef !== null || globalSettings} className="flex min-h-0 flex-1 flex-col">
              <Inspector
                content={inspectorContent}
                node={selectedRef ? null : selectedNode}
                document={inspectorDocument}
                registry={registry}
                locales={canvasContext.locales}
                errors={errors[selection ?? ''] ?? []}
                onChange={(next, options) => store.getState().apply((c) => setNode(c, next), { coalesceKey: options?.coalesceKey, media: options?.media })}
                nodes={inspectorNodes && inspectorNodes.length > 1 ? inspectorNodes : undefined}
                onChangeMany={(next, options) => store.getState().apply((c) => next.reduce((acc, node) => setNode(acc, node), c), { coalesceKey: options?.coalesceKey, media: options?.media })}
                device={designView}
                theme={inspectorTheme}
                canCustomHtml={canCustomHtml}
                focus={focus}
                freshNodeId={insertedId}
                readOnly={readOnly}
                onCommand={(command) => {
                  const state = store.getState()
                  switch (command.type) {
                    case 'select':
                      return state.select(command.nodeId)
                    case 'set-column-preset':
                      return void state.apply((c) => setColumnPreset(c, command.nodeId, command.preset))
                    case 'add-column':
                      return void commands.addColumn(command.rowId, command.afterId ?? null)
                    case 'delete-column':
                      return commands.requestDelete(command.columnId)
                    case 'set-device':
                      return state.setDevice(command.device)
                    case 'set-column-width': {
                      const bp = BREAKPOINT[command.device]
                      if (command.width === null) {
                        if (bp !== 'base') state.apply((c) => resetColumnWidth(c, command.columnId, bp))
                        return
                      }
                      const width = command.width
                      return void state.apply((c) => setColumnWidth(c, command.columnId, bp, width, phoneStacks))
                    }
                    case 'open-site-styles':
                      return setStylesOpen(true)
                    case 'open-motion-timeline':
                      return openTimeline(command.sectionId)
                    case 'preview-motion':
                      canvas.current?.scrollTo(command.nodeId)
                      return canvas.current?.playMotion(command.nodeId, command.scope)
                    case 'preview-scroll':
                      // B19: the canvas scrolls the node through the screen once.
                      return canvas.current?.previewScroll(command.nodeId)
                    case 'set-quick-buy-bar': {
                      // B22b: a product layout's quick-buy bar (absent = on).
                      const on = command.value
                      return void state.apply((c) => ({ ...c, quick_buy_bar: on }))
                    }
                    case 'set-scroll-progress': {
                      const value = command.value
                      return void state.apply((c) => withScrollProgress(c, value), { coalesceKey: command.coalesceKey })
                    }
                    case 'set-popup': {
                      const settings = command.settings
                      return void state.apply((c) => ({ ...c, popup: settings }), { coalesceKey: command.coalesceKey })
                    }
                    case 'set-popup-active':
                      return void switchPopup(command.active)
                    case 'set-seo': {
                      // B9 (editor B): the page's Search & sharing settings.
                      const seo = command.seo
                      return void state.apply((c) => withSeo(c, seo), { coalesceKey: command.coalesceKey })
                    }
                    case 'change-address':
                      return setAddressOpen(true)
                    case 'banner-edited':
                      return bannerEdited(command.bannerId, command.replaced)
                    case 'split-parts':
                      return void commands.openParts(null)
                    case 'add-checkout-field':
                      return void commands.insert('checkout_field', { kind: 'checkout-box', place: command.place, before: null }, command.fieldKind)
                    case 'place-checkout-field':
                      return void commands.placeCheckoutField(command.nodeId, command.place)
                    case 'set-checkout-field':
                      return void commands.setCheckoutField(command.nodeId, command.field, command.hidden)
                    case 'set-locked':
                      return commands.setLocked(command.nodeIds, command.locked)
                    case 'delete-element':
                      return commands.requestDelete(command.nodeId)
                    case 'menu-edited':
                      // MB: the menu's items were saved; its elements on the canvas (globals' too) draw them again.
                      return refreshPreview(elementsShowingMenu(expanded.content, command.menuId))
                  }
                }}
              />
            </div>
          </InspectorDock>
        </div>
      </div>
      <DragOverlay dropAnimation={null}>
        {dragged ? (
          <div className="pointer-events-none flex items-center gap-2 rounded-md border bg-background px-3 py-2 text-sm font-medium shadow-lg">
            <ElementIcon type={dragged.type} className="size-4" /> {draggedLabel}
          </div>
        ) : null}
      </DragOverlay>

      <Later when={stylesOpen}>
        <SiteStylesDrawer open={stylesOpen} onOpenChange={setStylesOpen} styles={siteStyles} canPublish={canPublish} />
      </Later>
      <Later when={commandOpen}>
        <CommandBox open={commandOpen} onOpenChange={setCommandOpen} items={commandItems} />
      </Later>
      <Later when={motionThemesOpen}>
        <MotionThemesDialog open={motionThemesOpen} onOpenChange={setMotionThemesOpen} />
      </Later>
      <Later when={shortcutsOpen}>
        <ShortcutSheet open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
      </Later>
      <Later when={ease.tourOpen}>
        <GuidedTour open={ease.tourOpen} onClose={ease.closeTour} />
      </Later>
      <Later when={translateOpen}>
        {translateOpen && (
          <TranslatePageDialog
            documentId={documentInfo.id}
            content={() => store.getState().content}
            flush={() => autosave.flush()}
            onApply={(proposals) => {
              // B24b: every translation in one change: one undo step.
              if (store.getState().apply((c) => applyPageTranslations(c, proposals), { locks: 'keep' })) {
                toast.success(translate('builderInspector.ai.done', { count: proposals.length, action: translate('builderInspector.ai.done.bn') }))
              }
            }}
            onClose={() => setTranslateOpen(false)}
          />
        )}
      </Later>
      <Later when={flow.publishDialog.open}>
        <PublishDialog
          open={flow.publishDialog.open}
          onOpenChange={flow.publishDialog.onOpenChange}
          pending={flow.publishDialog.pending}
          error={flow.publishDialog.error}
          onPublish={(note, options, also) => void flow.publishDialog.publish(note, options, also)}
          also={flow.publishDialog.also}
          popup={isPopup}
          usedOn={documentInfo.kind === 'global' ? (documentInfo.usage?.usage_count ?? 0) : null}
          check={check}
          onShowCheck={() => {
            flow.publishDialog.onOpenChange(false)
            setCheckOpen(true)
            setCollapsed(null)
          }}
          later={canPublish ? { timeZone, current: documentInfo.schedule, onSchedule: (at, note, also) => void flow.publishDialog.scheduleLater(at, note, also) } : undefined}
        />
      </Later>
      <Later when={flow.submitDialog.open}>
        <SubmitReviewDialog
          open={flow.submitDialog.open}
          onOpenChange={flow.submitDialog.onOpenChange}
          pending={flow.submitDialog.pending}
          error={flow.submitDialog.error}
          onSubmit={(note) => void flow.submitDialog.submit(note)}
          noun={info.noun}
          current={documentInfo.review}
          check={check}
        />
      </Later>
      <Later when={reviewId !== null}>
        <ReviewScreen reviewId={reviewId} onClose={() => setReviewId(null)} onDecided={() => void reviewDecided()} />
      </Later>
      <Later when={linkRequest !== null}>
        <LinkPrompt
          request={linkRequest}
          onAnswer={(url) => {
            setLinkRequest(null)
            onCanvas(canvas, (c) => c.linkResult(url))
          }}
        />
      </Later>
      <Later when={replaceId !== null}>
        <MediaPicker
          open={replaceId !== null}
          onOpenChange={(open) => !open && setReplaceId(null)}
          title={replaceKind === 'choose' ? t('builderEditor.picture.chooseTitle') : replaceKind === 'image' ? t('builderEditor.picture.replaceTitle') : t('builderEditor.picture.replaceBackground')}
          selected={[]}
          onConfirm={(ids) => {
            const id = replaceId
            setReplaceId(null)
            if (id && ids[0] && applyPicture(id, ids[0])) toast.success(translate(replaceKind === 'choose' ? 'builderEditor.picture.added' : 'builderEditor.picture.replaced'))
          }}
        />
      </Later>
      <Later when={addressOpen}>
        <AddressDialog
          open={addressOpen}
          onOpenChange={setAddressOpen}
          documentId={documentInfo.id}
          slug={documentInfo.key.startsWith('landing:') ? documentInfo.key.slice('landing:'.length) : ''}
          storeUrl={canvasContext.store_url}
          onChanged={(result) => {
            const previous = store.getState().document
            const oldSlug = previous.key.slice('landing:'.length)
            const newSlug = result.key.slice('landing:'.length)
            store.getState().setDocument({ key: result.key, path: result.path, preview_url: result.preview_url ?? previous.preview_url?.replace(`/p/${oldSlug}`, `/p/${newSlug}`) ?? null })
            refreshList()
            toast.success(translate('builderEditor.address.moved', { path: result.path ?? `/p/${newSlug}` }))
          }}
        />
      </Later>
      <Later when={saveStatus === 'conflict'}>
        <ConflictDialog open={saveStatus === 'conflict'} pending={conflictPending} onChoose={chooseConflict} />
      </Later>
      <Later when={historyOpen}>
        <VersionHistoryDialog
          documentId={documentInfo.id}
          open={historyOpen}
          onOpenChange={setHistoryOpen}
          liveVersionId={documentInfo.published?.version_id ?? null}
          liveUrl={isAppDocument(documentInfo) ? livePage : canvasContext.store_url && livePath(documentInfo, layoutSlug) ? `${canvasContext.store_url}${livePath(documentInfo, layoutSlug)}` : null}
          canRestore={!readOnly}
          canManage={!readOnly}
          activity
          onRestore={restore}
          flush={() => autosave.flush()}
          compare={compareSupport}
        />
      </Later>
      <ConfirmDialog
        open={discardOpen}
        onOpenChange={setDiscardOpen}
        title={t('builderEditor.discard.title')}
        description={t('builderEditor.discard.body')}
        confirmLabel={t('builderEditor.discard.confirm')}
        onConfirm={() => {
          setDiscardOpen(false)
          void replaceDraft(() => discardDraft(documentInfo.id), translate('builderEditor.discard.done'))
        }}
      />
      <Later when={leaveOpen}>
        <LeaveDialog
          open={leaveOpen}
          onStay={() => {
            setLeaveOpen(false)
            if (blocker.state === 'blocked') blocker.reset()
          }}
          onLeave={() => {
            setLeaveOpen(false)
            if (blocker.state === 'blocked') blocker.proceed()
          }}
        />
      </Later>
      <NodeContextMenu menu={nodeMenu} onClose={() => setNodeMenu(null)} onEditText={editText} onReplacePicture={setReplaceId} />
    </DndContext>
    </LayoutUiContext>
    </EaseContext>
    </MotionUiContext>
    </TemplateSampleContext>
    </OpenNodeMenuContext>
  )
}
