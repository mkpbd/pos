import { createContext, useCallback, useContext, useMemo, type RefObject } from 'react'
import { toast } from 'sonner'
import { translate } from '@/i18n/use-i18n'
import type { BuilderContent, BuilderNode, Column, DocumentContext, Element, InnerRowElement, Section } from '@/storefront/builder/types'
import type { StoreTemplateKey } from '@/storefront/builder/templates/types'
import { elementName } from './builder-text'
import { coreInsertRefusal } from './store-page-core'
import type { ElementsMetadata } from './api'
import type { CanvasHandle } from './canvas-frame'
import { clipSize, copyNode, copyNodes, copyStyle, parseClip, pasteClip, pasteStyle, readNodesClip, readStyleClip, rememberClip, stylesCompatible, writeSystemClipboard, type NodesClip } from './clipboard'
import { isOrderDevice, moveInDeviceOrder, orderContainerOf } from './device-order-edit'
import { canWrapInInnerRow, canWrapInSection, deleteGroup, duplicateGroup, deletableNodes, groupHides, moveGroup, setHiddenGroup, wrapInInnerRow as wrapInRow, wrapInSection as wrapInOwnSection } from './group-ops'
import { editEach, selectedNodes, siblingGroup } from './selection'
import { globalRefOf, isGlobalRef, type GlobalEntry } from './global-sections'
import { createElement } from './inspector'
import { useEditorStoreApi } from './store'
import { collectIds, deleteNode, duplicateNode, findNode, insertColumn, insertElement, moveBy, moveNode, selectionAfterDelete, setHidden, type DropTarget } from './tree'

/*
 * The editor's actions on the draft, shared by the Add panel, Layers, the canvas mini toolbar and
 * the keyboard shortcuts. Deleting always goes through a confirmation (`requestDelete`).
 */

export type EditorUi = {
  registry: ElementsMetadata
  canvas: RefObject<CanvasHandle | null>
  requestDelete: (id: string) => void
  /** B12: one confirmation for deleting several items. */
  requestDeleteMany?: (ids: string[]) => void
  /** B4: the user may add or change custom HTML (`storefront.custom_html`); default true. */
  canCustomHtml?: boolean
  /** B4: the open document's element context (new elements' setup and defaults). */
  context?: DocumentContext
  /** B14: the store page a template document designs (its main part goes in once); null / absent otherwise. */
  template?: StoreTemplateKey | null
  /** B5: opens Save as template for a section (absent: not offered). */
  requestSaveTemplate?: (sectionId: string) => void
  /** B9: the store (clipboard key and same-store check); '' when unknown. */
  org?: string
  /** B9: a global's own document: exactly one section, no global sections in it. */
  single?: boolean
  /** B9: "page", "header", … (paste messages). */
  noun?: string
  /** B9: the globals this document refers to (names, contexts, drafts). */
  globals?: ReadonlyMap<string, GlobalEntry>
  /** B12: opens "Copy to other pages…" for a section (absent: not offered here). */
  requestCopyToPages?: (sectionId: string) => void
  /** B9: opens "Make global" for a section (absent: not offered here). */
  requestMakeGlobal?: (sectionId: string) => void
  /** B9: asks before detaching a global section reference. */
  requestDetach?: (refId: string) => void
  /** B9: opens a global's document in the editor. */
  openGlobal?: (globalId: string) => void
  /** R23: an element was just added (Add panel, command box, page check). */
  onInserted?: (id: string) => void
}

export const EditorUiContext = createContext<EditorUi | null>(null)

export function useEditorUi(): EditorUi {
  const value = useContext(EditorUiContext)
  if (!value) throw new Error('useEditorUi must be used inside the store builder editor')
  return value
}

/** A node's name for people: its type label, plus a heading's or button's text. */
export function nodeLabel(node: BuilderNode, registry?: ElementsMetadata): string {
  if (isGlobalRef(node)) return translate('builderEditor.type.global')
  if (node.type === 'section') return translate('builderEditor.type.section')
  if (node.type === 'column') return translate('builderEditor.type.column')
  return registry?.types.find((t) => t.type === node.type)?.label ?? elementName(node.type)
}

const SUMMARY_MAX = 48

function clip(text: string): string {
  return text.length > SUMMARY_MAX ? `${text.slice(0, SUMMARY_MAX - 1).trimEnd()}…` : text
}

/** An element's own text: a heading's or button's text, a text's words, a wrapped section's title. */
function elementSummary(node: BuilderNode): string | null {
  const props = (node as Element).props as Record<string, unknown> | undefined
  if (!props) return null
  if (node.type === 'heading' && typeof props.text === 'string') return props.text
  if (node.type === 'button' && typeof props.label === 'string') return props.label
  if (node.type === 'text' && typeof props.html === 'string') return props.html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').replace(/\s+([.,!?;:])/g, '$1').trim()
  if (node.type === 'image' && typeof props.alt === 'string' && props.alt) return props.alt
  if (typeof props.title === 'string' && props.title) return props.title
  return null
}

/** The first element of a section (depth-first, into inner rows). */
function firstElement(columns: readonly Column[]): Element | null {
  for (const column of columns) {
    for (const element of column.elements) {
      if (element.type !== 'inner_row') return element
      const inner = firstElement((element as InnerRowElement).columns as Column[])
      if (inner) return inner
    }
  }
  return null
}

/**
 * What a node shows: an element's text, or for a section what it starts with ("Product grid: New
 * arrivals", the first element's type and text).
 */
export function nodeSummary(node: BuilderNode, registry?: ElementsMetadata, globals?: ReadonlyMap<string, GlobalEntry>): string | null {
  const ref = globalRefOf(node)
  if (ref) {
    const title = globals?.get(ref.ref)?.title
    return title ? clip(title) : null
  }
  if (node.type === 'section') {
    const first = firstElement((node as Section).columns)
    if (!first) return null
    const text = elementSummary(first)
    return clip(text ? `${nodeLabel(first, registry)}: ${text}` : nodeLabel(first, registry))
  }
  if (node.type === 'column') return null
  const text = elementSummary(node)
  return text ? clip(text) : null
}

/** A node's name in Layers and on the canvas: "Section · Product grid: New arrivals", "Heading: Fresh today", "Column". */
export function nodeName(node: BuilderNode, registry?: ElementsMetadata, globals?: ReadonlyMap<string, GlobalEntry>): string {
  const label = nodeLabel(node, registry)
  const summary = nodeSummary(node, registry, globals)
  if (isGlobalRef(node)) return summary ? `${label} · ${summary}` : label
  if (!summary) return node.type === 'section' ? translate('builderEditor.node.emptySection') : label
  return node.type === 'section' ? `${label} · ${summary}` : `${label}: ${summary}`
}

/** Where a click in the Add panel puts a new element: after the selected element, at the end of the selected column, after the selected section, else at the end of the page. */
export function insertionTarget(content: Parameters<typeof findNode>[0], selection: string | null, type: string): DropTarget {
  const info = findNode(content, selection)
  if (info?.kind === 'element') {
    const parentColumn = findNode(content, info.parentId)
    if (!(type === 'inner_row' && parentColumn?.inner)) return { kind: 'column', columnId: info.parentId!, index: info.index + 1 }
    return { kind: 'new-section', index: content.sections.findIndex((s) => s.id === info.sectionId) + 1 }
  }
  if (info?.kind === 'column' && !(type === 'inner_row' && info.inner)) return { kind: 'column', columnId: info.node.id, index: (info.node as { elements: unknown[] }).elements.length }
  if (info) return { kind: 'new-section', index: content.sections.findIndex((s) => s.id === info.sectionId) + 1 }
  return { kind: 'new-section', index: content.sections.length }
}

/** Whether a node is or holds a custom HTML element (B4). */
export function containsCustomHtml(node: BuilderNode): boolean {
  if (node.type === 'custom_html') return true
  const columns = (node as { columns?: Column[] }).columns
  if (Array.isArray(columns)) return columns.some((column) => column.elements.some(containsCustomHtml))
  const elements = (node as { elements?: Element[] }).elements
  return Array.isArray(elements) && elements.some(containsCustomHtml)
}

/** English, for callers that still read the constant; shown text comes from `customHtmlDenied()` (the admin's language). */
export const CUSTOM_HTML_DENIED = 'Only people allowed to use custom HTML can add or copy it. You can still move, hide or delete it.'

export const customHtmlDenied = () => translate('builderEditor.customHtmlDenied')

/** B9: in a global's own document new things go into its one section, never into a new section. */
export function singleSectionTarget(content: BuilderContent, target: DropTarget): DropTarget {
  if (target.kind !== 'new-section') return target
  const section = content.sections[0]
  if (!section || isGlobalRef(section)) return target
  const last = (section as Section).columns[(section as Section).columns.length - 1]
  return last ? { kind: 'column', columnId: last.id, index: target.index === 0 ? 0 : last.elements.length } : target
}

const singleSectionNote = () => translate('builderEditor.singleSectionNote')

export function useCommands() {
  const store = useEditorStoreApi()
  const ui = useEditorUi()
  const { registry, canvas, requestDelete: askDelete, canCustomHtml = true, context = 'page', template = null, requestSaveTemplate, org = '', single = false, noun = 'page', globals, requestMakeGlobal, requestDetach, openGlobal, onInserted } = ui

  const reveal = useCallback(
    (id: string | null) => {
      if (!id) return
      // After the canvas has drawn the new node.
      setTimeout(() => canvas.current?.scrollTo(id), 50)
    },
    [canvas],
  )

  const insert = useCallback(
    async (type: string, target?: DropTarget): Promise<boolean> => {
      if (type === 'custom_html' && !canCustomHtml) {
        toast.error(customHtmlDenied())
        return false
      }
      const state = store.getState()
      // B14: a store page holds its main part once.
      const refusal = coreInsertRefusal(state.content, type, template)
      if (refusal) {
        toast.error(refusal)
        return false
      }
      const existing = collectIds(state.content)
      // B24a: added while editing Bangla, it starts with Bangla texts.
      const node = await createElement(type, { registry, existingIds: existing, context, locale: state.editLocale })
      if (!node) return false
      const current = store.getState()
      let where = target ?? insertionTarget(current.content, current.selection, type)
      if (single) where = singleSectionTarget(current.content, where)
      const ok = current.apply((content) => insertElement(content, node as Element, where, new Set([...collectIds(content), ...existing])), { select: node.id })
      if (ok) {
        reveal(node.id)
        onInserted?.(node.id)
      }
      return ok
    },
    [registry, reveal, store, canCustomHtml, context, single, template, onInserted],
  )

  const move = useCallback(
    (id: string, target: DropTarget) => {
      const state = store.getState()
      const where = single && findNode(state.content, id)?.kind === 'element' ? singleSectionTarget(state.content, target) : target
      return state.apply((content) => moveNode(content, id, where), { select: id })
    },
    [store, single],
  )

  /** One place up or down; B12: in tablet / phone view sections and elements move in that device's order only. */
  const step = useCallback(
    (id: string, direction: -1 | 1) => {
      const state = store.getState()
      const ok =
        isOrderDevice(state.device) && orderContainerOf(state.content, id)
          ? state.apply((content) => moveInDeviceOrder(content, state.device, id, direction), { select: id })
          : state.apply((content) => moveBy(content, id, direction), { select: id })
      if (ok) reveal(id)
      return ok
    },
    [reveal, store],
  )

  const duplicate = useCallback(
    (id: string) => {
      const state = store.getState()
      const info = findNode(state.content, id)
      if (info && !canCustomHtml && containsCustomHtml(info.node)) {
        toast.error(customHtmlDenied())
        return false
      }
      if (single && info?.kind === 'section') {
        toast.info(singleSectionNote())
        return false
      }
      // B14, CB1: what a store page holds once can't be copied beside itself.
      const refusal = info?.kind === 'element' ? coreInsertRefusal(state.content, info.node.type, template) : null
      if (refusal) {
        toast.error(refusal)
        return false
      }
      const result = duplicateNode(state.content, id)
      if (!result.id) return false
      const ok = state.apply(() => result.content, { select: result.id })
      if (ok) reveal(result.id)
      return ok
    },
    [reveal, store, canCustomHtml, single, template],
  )

  const requestDelete = useCallback(
    (id: string) => {
      if (single && findNode(store.getState().content, id)?.kind === 'section') {
        toast.info(singleSectionNote())
        return
      }
      askDelete(id)
    },
    [askDelete, single, store],
  )

  const toggleHidden = useCallback(
    (id: string) => {
      const state = store.getState()
      const info = findNode(state.content, id)
      if (!info || info.kind === 'column') return false
      return state.apply((content) => setHidden(content, id, !(info.node as { hidden: boolean }).hidden))
    },
    [store],
  )

  /** Deletes without asking (after the confirmation). */
  const remove = useCallback(
    (id: string) => {
      const state = store.getState()
      const next = selectionAfterDelete(state.content, id)
      return state.apply((content) => deleteNode(content, id), { select: next })
    },
    [store],
  )

  /** Adds an empty column to a row (section or inner row) after `afterId` (null: at the end) and selects it. */
  const addColumn = useCallback(
    (rowId: string, afterId: string | null = null) => {
      const state = store.getState()
      const { content, id } = insertColumn(state.content, rowId, afterId)
      if (!id) return false
      return state.apply(() => content, { select: id })
    },
    [store],
  )

  const selectParent = useCallback(
    (id: string) => {
      const state = store.getState()
      const info = findNode(state.content, id)
      if (info?.parentId) state.select(info.parentId)
    },
    [store],
  )

  /* ---------------------------------------------------------------- B9 clipboard ----------- */

  /** Copies a section, global section, inner row or element; returns the clip's text (null: nothing to copy). */
  const copy = useCallback(
    (id: string, options: { system?: boolean; quiet?: boolean } = {}): string | null => {
      const state = store.getState()
      const info = findNode(state.content, id)
      if (info && !canCustomHtml && containsCustomHtml(info.node)) {
        toast.error(customHtmlDenied())
        return null
      }
      const clip = copyNode(state.content, id, org, (ref) => globals?.get(ref)?.context ?? null)
      if (!clip || !info) return null
      const text = rememberClip(clip)
      if (options.system !== false) writeSystemClipboard(text)
      if (!options.quiet) toast.success(translate('builderEditor.copy.one', { label: nodeLabel(info.node, registry) }))
      return text
    },
    [store, org, globals, registry, canCustomHtml],
  )

  /** Pastes `text` when it is a builder copy, else the app clipboard (after the selection; one undo step). */
  const paste = useCallback(
    (text?: string | null): boolean => {
      const fromText = parseClip(text)
      const clip: NodesClip | null = fromText && fromText.kind !== 'style' ? fromText : readNodesClip(org)
      if (!clip) {
        toast.info(translate('builderEditor.paste.nothing'))
        return false
      }
      const state = store.getState()
      const result = pasteClip(clip, { content: state.content, selection: state.selection, context, org, registry, canCustomHtml, single, noun })
      if (!result.ok) {
        toast.error(result.message)
        return false
      }
      const ok = state.apply(() => result.content, result.ids.length > 1 ? { selectMany: result.ids } : { select: result.id })
      if (ok) reveal(result.id)
      return ok
    },
    [store, org, context, registry, canCustomHtml, single, noun, reveal],
  )

  const copyStyleOf = useCallback(
    (id: string): boolean => {
      const state = store.getState()
      const clip = copyStyle(state.content, id, org)
      const info = findNode(state.content, id)
      if (!clip || !info) return false
      rememberClip(clip)
      toast.success(translate('builderEditor.style.copied', { label: nodeLabel(info.node, registry).toLowerCase() }))
      return true
    },
    [store, org, registry],
  )

  /** R22: why the copied style cannot go on the node `id` (null: it can); the menus show it under Paste style. */
  const pasteStyleReason = useCallback(
    (id: string): string | null => {
      const clip = readStyleClip(org)
      const info = findNode(store.getState().content, id)
      if (!clip || !info) return translate('builderEditor.style.nothing')
      if (isGlobalRef(info.node) || !stylesCompatible(clip.node_type, info.node.type))
        return translate('builderEditor.style.mismatch', { from: typeLabel(clip.node_type, registry).toLowerCase(), to: typeLabel(info.node.type, registry).toLowerCase() })
      return null
    },
    [store, org, registry],
  )

  const pasteStyleTo = useCallback(
    (id: string): boolean => {
      const clip = readStyleClip(org)
      const state = store.getState()
      const info = findNode(state.content, id)
      if (!clip || !info) {
        toast.info(translate('builderEditor.style.nothing'))
        return false
      }
      if (isGlobalRef(info.node) || !stylesCompatible(clip.node_type, info.node.type)) {
        toast.error(translate('builderEditor.style.mismatch', { from: typeLabel(clip.node_type, registry).toLowerCase(), to: nodeLabel(info.node, registry).toLowerCase() }))
        return false
      }
      const ok = state.apply((content) => pasteStyle(content, id, clip))
      if (ok) toast.success(translate('builderEditor.style.pasted'))
      return ok
    },
    [store, org, registry],
  )

  /* ---------------------------------------------------------------- B12 several selected --- */

  /** Moves several siblings one place as a block (tablet / phone view: in that device's order). One undo step. */
  const stepMany = useCallback(
    (ids: string[], direction: -1 | 1): boolean => {
      const state = store.getState()
      const primary = state.selection ?? ids[ids.length - 1] ?? null
      const deviceOnly = isOrderDevice(state.device) && ids.length > 0 && orderContainerOf(state.content, ids[0]!) !== null
      if (deviceOnly && !siblingGroup(state.content, ids)) return false
      const ok = deviceOnly ? state.apply((c) => moveInDeviceOrder(c, state.device, ids, direction)) : state.apply((c) => moveGroup(c, ids, direction))
      if (ok && primary) reveal(primary)
      return ok
    },
    [store, reveal],
  )

  const duplicateMany = useCallback(
    (ids: string[]): boolean => {
      const state = store.getState()
      const nodes = selectedNodes(state.content, ids)
      if (!canCustomHtml && nodes.some((n) => containsCustomHtml(n.node))) {
        toast.error(customHtmlDenied())
        return false
      }
      if (single && nodes.some((n) => n.kind === 'section')) {
        toast.info(singleSectionNote())
        return false
      }
      const result = duplicateGroup(state.content, ids)
      if (result.ids.length === 0) {
        toast.error(translate('builderEditor.copies.noRoom'))
        return false
      }
      const ok = state.apply(() => result.content, { selectMany: result.ids })
      if (ok) reveal(result.ids[0]!)
      return ok
    },
    [store, canCustomHtml, single, reveal],
  )

  /** Asks once before deleting several items (columns are left out: they go with the column layout). */
  const requestDeleteMany = useCallback(
    (ids: string[]) => {
      const nodes = deletableNodes(store.getState().content, ids)
      if (nodes.length === 0) return
      if (single && nodes.some((n) => n.kind === 'section')) {
        toast.info(singleSectionNote())
        return
      }
      if (nodes.length === 1 || !ui.requestDeleteMany) return requestDelete(nodes[0]!.node.id)
      ui.requestDeleteMany(nodes.map((n) => n.node.id))
    },
    [store, single, requestDelete, ui],
  )

  /** Deletes several items without asking (after the confirmation); one undo step. */
  const removeMany = useCallback(
    (ids: string[]): boolean => {
      const state = store.getState()
      const result = deleteGroup(state.content, ids)
      return state.apply(() => result.content, { select: result.next })
    },
    [store],
  )

  /** Hides all (when any is shown) or shows all; one undo step. */
  const toggleHiddenMany = useCallback(
    (ids: string[]): boolean => {
      const state = store.getState()
      const hide = groupHides(state.content, ids)
      return state.apply((c) => setHiddenGroup(c, ids, hide))
    },
    [store],
  )

  const copyMany = useCallback(
    (ids: string[], options: { system?: boolean; quiet?: boolean } = {}): string | null => {
      const state = store.getState()
      const nodes = selectedNodes(state.content, ids)
      if (!canCustomHtml && nodes.some((n) => containsCustomHtml(n.node))) {
        toast.error(customHtmlDenied())
        return null
      }
      const clip = copyNodes(state.content, ids, org, (ref) => globals?.get(ref)?.context ?? null)
      if (!clip) return null
      const text = rememberClip(clip)
      if (options.system !== false) writeSystemClipboard(text)
      const count = clipSize(clip)
      if (!options.quiet) toast.success(translate('builderEditor.copy.many', { count }))
      return text
    },
    [store, org, globals, canCustomHtml],
  )

  /** Pastes the copied style on every selected item it fits; one undo step. */
  const pasteStyleToMany = useCallback(
    (ids: string[]): boolean => {
      const clip = readStyleClip(org)
      if (!clip) {
        toast.info(translate('builderEditor.style.nothing'))
        return false
      }
      const state = store.getState()
      const fits = selectedNodes(state.content, ids).filter((n) => !isGlobalRef(n.node) && stylesCompatible(clip.node_type, n.node.type))
      if (fits.length === 0) {
        toast.error(translate('builderEditor.style.mismatchMany', { from: typeLabel(clip.node_type, registry).toLowerCase() }))
        return false
      }
      const ok = state.apply((c) => editEach(c, fits.map((n) => n.node.id), (acc, id) => pasteStyle(acc, id, clip)))
      const skipped = ids.length - fits.length
      if (ok) toast.success(skipped > 0 ? translate('builderEditor.style.pastedSkipped', { count: fits.length, skipped }) : translate('builderEditor.style.pastedMany', { count: fits.length }))
      return ok
    },
    [store, org, registry],
  )

  /** R22: why the copied style fits none of the items (null: it fits at least one). */
  const pasteStyleManyReason = useCallback(
    (ids: string[]): string | null => {
      const clip = readStyleClip(org)
      if (!clip) return translate('builderEditor.style.nothing')
      const fits = selectedNodes(store.getState().content, ids).some((n) => !isGlobalRef(n.node) && stylesCompatible(clip.node_type, n.node.type))
      return fits ? null : translate('builderEditor.style.mismatchMany', { from: typeLabel(clip.node_type, registry).toLowerCase() })
    },
    [store, org, registry],
  )

  const wrapInInnerRow = useCallback(
    (ids: string[]): boolean => {
      const state = store.getState()
      const reason = canWrapInInnerRow(state.content, ids)
      if (reason) {
        toast.info(reason)
        return false
      }
      const result = wrapInRow(state.content, ids)
      if (!result.id) return false
      const ok = state.apply(() => result.content, { select: result.id })
      if (ok) reveal(result.id)
      return ok
    },
    [store, reveal],
  )

  const wrapInSection = useCallback(
    (ids: string[]): boolean => {
      const state = store.getState()
      const reason = canWrapInSection(state.content, ids, single)
      if (reason) {
        toast.info(reason)
        return false
      }
      const result = wrapInOwnSection(state.content, ids, single)
      if (!result.id) return false
      const ok = state.apply(() => result.content, { select: result.id })
      if (ok) reveal(result.id)
      return ok
    },
    [store, reveal, single],
  )

  return useMemo(
    () => ({
      insert, move, step, duplicate, toggleHidden, remove, requestDelete, addColumn, selectParent, reveal, requestSaveTemplate,
      copy, paste, copyStyleOf, pasteStyleReason, pasteStyleTo, requestMakeGlobal, requestDetach, openGlobal,
      stepMany, duplicateMany, requestDeleteMany, removeMany, toggleHiddenMany, copyMany, pasteStyleToMany, pasteStyleManyReason, wrapInInnerRow, wrapInSection,
    }),
    [
      insert, move, step, duplicate, toggleHidden, remove, requestDelete, addColumn, selectParent, reveal, requestSaveTemplate,
      copy, paste, copyStyleOf, pasteStyleReason, pasteStyleTo, requestMakeGlobal, requestDetach, openGlobal,
      stepMany, duplicateMany, requestDeleteMany, removeMany, toggleHiddenMany, copyMany, pasteStyleToMany, pasteStyleManyReason, wrapInInnerRow, wrapInSection,
    ],
  )
}

function typeLabel(type: string, registry?: ElementsMetadata): string {
  if (type === 'section') return translate('builderEditor.type.section')
  if (type === 'column') return translate('builderEditor.type.column')
  return registry?.types.find((t) => t.type === type)?.label ?? elementName(type)
}

export type Commands = ReturnType<typeof useCommands>
