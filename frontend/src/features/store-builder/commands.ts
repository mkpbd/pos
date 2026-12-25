import { createContext, useCallback, useContext, useMemo, type RefObject } from 'react'
import { toast } from 'sonner'
import { translate } from '@/i18n/use-i18n'
import type { BuilderContent, BuilderNode, Column, DocumentContext, Element, InnerRowElement, Section } from '@/storefront/builder/types'
import type { StoreTemplateKey } from '@/storefront/builder/templates/types'
import { wholePart, type AppPageDefinition } from '@/features/app-designs/define-page'
import { APP_PART_TYPE } from '@/storefront/builder/app/app-parts'
import { elementName } from './builder-text'
import { CHECKOUT_OPTIONAL_FIELDS, isCheckoutPartType, placePart, type CheckoutFieldKind, type CheckoutFieldPlace, type CheckoutFieldProps, type CheckoutPartField } from '@/storefront/builder/templates/checkout-parts'
import { isCartPartType } from '@/storefront/builder/templates/cart-parts'
import { isListingPartType } from '@/storefront/builder/templates/listing-parts'
import { isPagePartType, pagePartTemplate } from '@/storefront/builder/templates/page-parts'
import { isOrderPartType, type OrderPartType } from '@/storefront/builder/templates/order-parts'
import { boxOf, clickedBoxTarget, elementOfType, insertOwnField, layerBoxTarget, moveOwnField, moveOwnFieldOut, openCheckoutForm, setFieldHidden, stepOwnField, stepsPast, type BoxTarget } from './checkout-fields-edit'
import { partFieldName, withFieldKind } from './inspector/checkout-model'
import { pickedItem, revealItem } from './inspector/item-reveal'
import { orderEntryName } from './inspector/order-model'
import { appPartName, newPartProps, openPage, partEntry, partsRefusal, setPartFieldHidden, stepPartField } from './app-parts-edit'
import { openCartBody } from './cart-parts-edit'
import { isListingTemplate } from './inspector/b14-model'
import { openProductListing } from './listing-parts-edit'
import { openPageParts } from './page-parts-edit'
import { openOrderSummary, orderEntry, removeOrderLine, setOrderEntryHidden, stepOrderEntry } from './order-parts-edit'
import { coreInsertRefusal } from './store-page-core'
import type { ElementsMetadata } from './api'
import type { CanvasHandle } from './canvas-frame'
import { clipSize, copyNode, copyNodes, copyStyle, parseClip, pasteClip, pasteStyle, readNodesClip, readStyleClip, rememberClip, stylesCompatible, writeSystemClipboard, type NodesClip } from './clipboard'
import { deviceView } from './device-drop'
import { lockOf, lockRefusal, ownName, setLocked as lockNodes } from './item-marks'
import { isOrderDevice, moveInDeviceOrder, orderContainerOf } from './device-order-edit'
import { canUngroup, canWrapInInnerRow, canWrapInSection, deleteGroup, duplicateGroup, deletableNodes, groupHides, moveGroup, setHiddenGroup, ungroup as takeApart, wrapInInnerRow as wrapInRow, wrapInSection as wrapInOwnSection } from './group-ops'
import { editEach, selectedNodes, siblingGroup } from './selection'
import { globalRefOf, isGlobalRef, type GlobalEntry } from './global-sections'
import { createElement } from './inspector'
import { hasStyle, resetStyle } from './inspector/style-reset'
import { noteLocked, useEditorStoreApi } from './store'
import { collectIds, deleteNode, duplicateNode, findNode, insertColumn, insertElement, moveBy, moveNode, selectionAfterDelete, setHidden, setNode, type DropTarget } from './tree'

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
  /** U1: the application page the document designs (its parts stand on it once); null / absent for the store's documents. */
  appPage?: AppPageDefinition | null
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
  /** U3: opens the name of an item (absent: not offered here). */
  requestRename?: (id: string) => void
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
  // U1: a part of an application page by its own name ("Customer list").
  const part = appPartName(node)
  if (part) return part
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

/** A node's name in Layers, on the canvas and in menus: the one people gave it (U3), else what it is. */
export function nodeName(node: BuilderNode, registry?: ElementsMetadata, globals?: ReadonlyMap<string, GlobalEntry>): string {
  return ownName(node) ?? autoName(node, registry, globals)
}

/** What a node is: "Section · Product grid: New arrivals", "Heading: Fresh today", "Column". */
export function autoName(node: BuilderNode, registry?: ElementsMetadata, globals?: ReadonlyMap<string, GlobalEntry>): string {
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
  const { registry, canvas, requestDelete: askDelete, canCustomHtml = true, context = 'page', template = null, appPage = null, requestSaveTemplate, org = '', single = false, noun = 'page', globals, requestMakeGlobal, requestDetach, openGlobal, onInserted } = ui

  const reveal = useCallback(
    (id: string | null) => {
      if (!id) return
      // After the canvas has drawn the new node.
      setTimeout(() => canvas.current?.scrollTo(id), 50)
    },
    [canvas],
  )

  /** U3: the item is locked, or in a locked one: says so (true), and it stays where and as it is. */
  const held = useCallback(
    (ids: readonly string[]): boolean => {
      const locked = ids.map((id) => lockOf(store.getState().content, id)).find((id) => id !== null)
      if (locked) noteLocked(store, locked)
      return Boolean(locked)
    },
    [store],
  )

  /** Says why the draft cannot become `next` (true: refused): a locked item would change (U3), or an application page would lose what it needs (U1). */
  const refused = useCallback(
    (next: BuilderContent): boolean => {
      const locked = lockRefusal(store.getState().content, next)
      if (locked) {
        noteLocked(store, locked)
        return true
      }
      const reason = appPage && partsRefusal(store.getState().content, next, appPage)
      if (reason) toast.error(reason)
      return Boolean(reason)
    },
    [appPage, store],
  )

  /**
   * CB4, OP1: the one checkout form (or order summary) opened into its parts (one undo step), at
   * the clicked field or part — a second click on it, or a part or field wanted from it. U4: an
   * application page designed as a whole, the same way.
   */
  const openParts = useCallback(
    (item: string | null): boolean => {
      const state = store.getState()
      const form = appPage ? null : openCheckoutForm(state.content, item)
      const cart = appPage || form ? null : openCartBody(state.content, item)
      // LP1: a listing page's one product listing.
      const listing = appPage || form || cart || !isListingTemplate(template) ? null : openProductListing(state.content, item)
      // PP1: the blog post page's one post, the "page not found" page's one message.
      const pageParts = appPage || form || cart || listing ? null : openPageParts(state.content, template, item)
      const opened = appPage ? openPage(state.content, appPage, item) : (form ?? cart ?? listing ?? pageParts ?? openOrderSummary(state.content, item))
      if (!opened || !state.apply(() => opened.content, { select: opened.id })) return false
      revealItem(opened.id, form?.field)
      reveal(opened.id)
      toast.info(translate(appPage ? 'appDesigns.opened' : form ? 'builderEditor.checkout.opened' : cart ? 'builderEditor.cart.opened' : listing ? 'builderEditor.listing.opened' : pageParts ? (template === 'blog_post' ? 'builderEditor.post.opened' : 'builderEditor.notFound.opened') : 'builderEditor.order.opened'))
      return true
    },
    [appPage, reveal, store, template],
  )

  /** `fieldKind`: what a new own checkout input asks for (CB4); `part`: which part of the application page (U1). */
  const insert = useCallback(
    async (type: string, target?: DropTarget | BoxTarget, fieldKind?: CheckoutFieldKind, part?: string): Promise<boolean> => {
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
      // CB4: the whole form is there: the part is in it already.
      const wholeForm = template === 'checkout' && isCheckoutPartType(type) && elementOfType(state.content, 'checkout_body') !== null
      if (wholeForm && type !== 'checkout_field') return openParts(type)
      if (template === 'order' && isOrderPartType(type) && elementOfType(state.content, 'order_summary')) return openParts(type)
      // CP1: the whole cart is there: the part is in it already.
      if (template === 'cart' && isCartPartType(type) && elementOfType(state.content, 'cart_body')) return openParts(type)
      // LP1: the whole listing is there: the part is in it already.
      if (isListingTemplate(template) && isListingPartType(type) && elementOfType(state.content, 'product_listing')) return openParts(type)
      // PP1: the whole post or message is there: the part is in it already (or is added with it).
      if (isPagePartType(type) && pagePartTemplate(type) === template && openPageParts(state.content, template, type)) return openParts(type)
      if (appPage && part && part !== wholePart(appPage) && openPage(state.content, appPage)) return openParts(part)
      const existing = collectIds(state.content)
      // B24a: added while editing Bangla, it starts with Bangla texts.
      const node = await createElement(type, { registry, existingIds: existing, context, locale: state.editLocale })
      if (!node) return false
      const current = store.getState()
      if (type === APP_PART_TYPE) {
        const props = appPage && part ? newPartProps(appPage, part) : null
        if (!props) return false
        ;(node as Element).props = props as unknown as Element['props']
      }
      if (type === 'checkout_field') {
        const field = node as Element
        if (fieldKind === 'label') {
          field.props = { ...field.props, label: 'Your text' } as Element['props']
          if (state.editLocale === 'bn') field.translations = { bn: { label: 'আপনার লেখা' } } as Element['translations']
        }
        if (fieldKind) field.props = withFieldKind(field.props as unknown as CheckoutFieldProps, fieldKind) as unknown as Element['props']
        const box = target ? (target.kind === 'checkout-box' ? target : null) : clickedBoxTarget(current.content, current.selection, pickedItem(current.selection))
        const at = target && target.kind !== 'checkout-box' ? target : insertionTarget(current.content, current.selection, type)
        const added = (content: BuilderContent) => (box ? insertOwnField(content, field, box) : insertElement(content, field, at))
        // The whole form comes apart first; beside it, the field goes in before (the form may move into columns).
        const ok = current.apply((content) => (!wholeForm ? added(content) : box ? added(openCheckoutForm(content, null)?.content ?? content) : (openCheckoutForm(added(content), null)?.content ?? content)), { select: field.id })
        if (ok) {
          reveal(field.id)
          onInserted?.(field.id)
          if (wholeForm) toast.info(translate('builderEditor.checkout.opened'))
        }
        return ok
      }
      if (target?.kind === 'checkout-box') return false
      let where = target ?? insertionTarget(current.content, current.selection, type)
      if (single) where = singleSectionTarget(current.content, where)
      const added = insertElement(current.content, node as Element, where, new Set([...collectIds(current.content), ...existing]))
      if (refused(added)) return false
      const ok = current.apply(() => added, { select: node.id })
      if (ok) {
        reveal(node.id)
        onInserted?.(node.id)
      }
      return ok
    },
    [registry, reveal, store, canCustomHtml, context, single, template, appPage, refused, onInserted, openParts],
  )

  /** `layers`: dropped in the Layers list (CB4: next to a box's own inputs an own input joins them). */
  const move = useCallback(
    (id: string, target: DropTarget | BoxTarget, layers = false) => {
      if (held([id])) return false
      const state = store.getState()
      const own = findNode(state.content, id)?.node.type === 'checkout_field'
      const box = own && target.kind !== 'checkout-box' && layers ? layerBoxTarget(state.content, id, target) : target
      if (box === 'same') return false
      if (box?.kind === 'checkout-box') return own && state.apply((content) => moveOwnField(content, id, box), { select: id })
      if (target.kind === 'checkout-box') return false
      if (own) return state.apply((content) => moveOwnFieldOut(content, id, target), { select: id })
      const where = single && findNode(state.content, id)?.kind === 'element' ? singleSectionTarget(state.content, target) : target
      return state.apply((content) => moveNode(content, id, where), { select: id })
    },
    [store, single, held],
  )

  /** One place up or down; B12: in tablet / phone view sections and elements move in that device's order only. */
  const step = useCallback(
    (id: string, direction: -1 | 1) => {
      if (held([id])) return false
      const state = store.getState()
      const inOrder = isOrderDevice(state.device) && orderContainerOf(state.content, id)
      const once = (content: BuilderContent) => (inOrder ? moveInDeviceOrder(content, state.device, id, direction) : moveBy(content, id, direction))
      // CB4: an own input in a checkout box moves among the box's fields; other items pass the inputs drawn in boxes.
      const steps = inOrder ? stepsPast(deviceView(state.content, state.device), id, direction) : stepsPast(state.content, id, direction)
      const ok = boxOf(state.content, id)
        ? state.apply((content) => stepOwnField(content, id, direction), { select: id })
        : state.apply((content) => Array.from({ length: steps }).reduce<BuilderContent>(once, content), { select: id })
      if (ok) reveal(id)
      return ok
    },
    [reveal, store, held],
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
      if (!result.id || refused(result.content)) return false
      const ok = state.apply(() => result.content, { select: result.id })
      if (ok) reveal(result.id)
      return ok
    },
    [reveal, store, canCustomHtml, single, template, refused],
  )

  /** CB4: a standard field of the checkout left out or put back; one an order can't be placed without says so. */
  const setCheckoutField = useCallback(
    (partId: string, field: CheckoutPartField['id'], hidden: boolean): boolean => {
      const name = partFieldName(field)
      if (!CHECKOUT_OPTIONAL_FIELDS.includes(field)) {
        toast.info(translate('builderEditor.checkout.needed', { name }))
        return false
      }
      const ok = store.getState().apply((content) => setFieldHidden(content, partId, field, hidden))
      if (ok) toast.info(translate(hidden ? 'builderEditor.checkout.removed' : 'builderEditor.checkout.putBack', { name }))
      return ok
    },
    [store],
  )

  /** CB4, OP1, U1: Delete with a field of the checkout, a line of an order card or a column / input / button of a page part clicked: that, never its whole part. False: nothing of the kind. */
  const removePickedField = useCallback((): boolean => {
    const { content, selection, apply } = store.getState()
    const item = pickedItem(selection)
    const node = findNode(content, selection)?.node
    const shown = partEntry(node, item)
    if (selection && item && shown && !shown.field.hidden) {
      const name = shown.field.label.trim() || shown.name
      if (shown.definition.required) toast.info(translate('appDesigns.field.needed', { name }))
      else if (apply((c) => setPartFieldHidden(c, selection, item, true))) {
        revealItem(null, null)
        toast.info(translate('builderEditor.order.removed', { name }))
      }
      return true
    }
    if (selection && ((node?.type === 'order_summary' && isOrderPartType(item)) || (node?.type === 'cart_body' && isCartPartType(item)))) {
      // A card of the whole summary: opened first, then deleted as any element (asks first).
      const part = openParts(item) ? store.getState().selection : null
      if (part) askDelete(part)
      return true
    }
    const entry = orderEntry(node as Element | undefined, item)
    if (selection && entry && !entry.fixed && !entry.hidden) {
      const name = orderEntryName(node!.type as OrderPartType, entry)
      if (apply((c) => (entry.own ? removeOrderLine(c, selection, entry.id) : setOrderEntryHidden(c, selection, entry.id, true)))) {
        revealItem(null, null)
        if (!entry.own) toast.info(translate('builderEditor.order.removed', { name }))
      }
      return true
    }
    if (!placePart(item) || !selection) return false
    const type = node?.type
    if (type !== 'checkout_body' && type !== placePart(item)) return false
    const field = item as CheckoutPartField['id']
    // On the whole form the field is opened first (a needed one stays as it is).
    if (type === 'checkout_body' && CHECKOUT_OPTIONAL_FIELDS.includes(field) && !openParts(field)) return true
    const partId = store.getState().selection
    if (partId) setCheckoutField(partId, field, true)
    return true
  }, [askDelete, openParts, setCheckoutField, store])

  /** OP1: the clicked line of an order card (U1: a page part's column or button) one place up or down in it. False: none is clicked. */
  const stepPickedLine = useCallback(
    (direction: -1 | 1): boolean => {
      const { content, selection, apply } = store.getState()
      const item = pickedItem(selection)
      const node = findNode(content, selection)?.node
      const shown = partEntry(node, item)
      if (selection && item && shown && !shown.field.hidden) {
        // One with a place of its own (the page's title) says nothing: the part stays where it is.
        apply((c) => stepPartField(c, selection, item, direction))
        return true
      }
      const entry = orderEntry(node as Element | undefined, item)
      if (!selection || !entry || entry.fixed || entry.hidden) return false
      apply((c) => stepOrderEntry(c, selection, entry.id, direction))
      return true
    },
    [store],
  )

  /** CB4: an own input's place chosen by name (the inspector): in a part's box, or by itself. */
  const placeCheckoutField = useCallback(
    (id: string, place: CheckoutFieldPlace) =>
      store.getState().apply((content) => (place === '' ? moveOwnFieldOut(content, id, null) : moveOwnField(content, id, { kind: 'checkout-box', place, before: null })), { select: id }),
    [store],
  )

  const requestDelete = useCallback(
    (id: string) => {
      if (single && findNode(store.getState().content, id)?.kind === 'section') {
        toast.info(singleSectionNote())
        return
      }
      // U1: what an application page needs can be moved, not deleted (nor what is around it).
      if (refused(deleteNode(store.getState().content, id))) return
      askDelete(id)
    },
    [askDelete, single, store, refused],
  )

  const toggleHidden = useCallback(
    (id: string) => {
      const state = store.getState()
      const info = findNode(state.content, id)
      if (!info || info.kind === 'column') return false
      const next = setHidden(state.content, id, !(info.node as { hidden: boolean }).hidden)
      return !refused(next) && state.apply(() => next)
    },
    [store, refused],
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
      if (refused(result.content)) return false
      const ok = state.apply(() => result.content, result.ids.length > 1 ? { selectMany: result.ids } : { select: result.id })
      if (ok) reveal(result.id)
      return ok
    },
    [store, org, context, registry, canCustomHtml, single, noun, reveal, refused],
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

  /** U3: the items back in their default look, on every device (one undo step). A global section on the page keeps its own. */
  const resetStyleOf = useCallback(
    (ids: string[]): boolean => {
      const state = store.getState()
      const styled = selectedNodes(state.content, ids).filter((n) => !isGlobalRef(n.node) && hasStyle(n.node))
      if (styled.length === 0) {
        toast.info(translate('builderEditor.style.noneToReset'))
        return false
      }
      const ok = state.apply((c) => editEach(c, styled.map((n) => n.node.id), (acc, id) => setNode(acc, resetStyle(findNode(acc, id)!.node))))
      if (ok) toast.success(translate('builderEditor.style.reset', { count: styled.length }))
      return ok
    },
    [store],
  )

  /* ---------------------------------------------------------------- B12 several selected --- */

  /** Moves several siblings one place as a block (tablet / phone view: in that device's order). One undo step. */
  const stepMany = useCallback(
    (ids: string[], direction: -1 | 1): boolean => {
      if (held(ids)) return false
      const state = store.getState()
      const primary = state.selection ?? ids[ids.length - 1] ?? null
      const deviceOnly = isOrderDevice(state.device) && ids.length > 0 && orderContainerOf(state.content, ids[0]!) !== null
      if (deviceOnly && !siblingGroup(state.content, ids)) return false
      const ok = deviceOnly ? state.apply((c) => moveInDeviceOrder(c, state.device, ids, direction)) : state.apply((c) => moveGroup(c, ids, direction))
      if (ok && primary) reveal(primary)
      return ok
    },
    [store, reveal, held],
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
      if (refused(result.content)) return false
      const ok = state.apply(() => result.content, { selectMany: result.ids })
      if (ok) reveal(result.ids[0]!)
      return ok
    },
    [store, canCustomHtml, single, reveal, refused],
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
      if (refused(deleteGroup(store.getState().content, ids).content)) return
      ui.requestDeleteMany(nodes.map((n) => n.node.id))
    },
    [store, single, requestDelete, ui, refused],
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
      const next = setHiddenGroup(state.content, ids, groupHides(state.content, ids))
      return !refused(next) && state.apply(() => next)
    },
    [store, refused],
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

  /* ---------------------------------------------------------------- U3 marks and ungroup --- */

  const setLocked = useCallback((ids: string[], locked: boolean): boolean => store.getState().apply((c) => lockNodes(c, ids, locked)), [store])

  /** Takes an inner row or a section apart; its elements stay, selected. */
  const ungroup = useCallback(
    (id: string): boolean => {
      const state = store.getState()
      const reason = canUngroup(state.content, id, single)
      if (reason) {
        toast.info(reason)
        return false
      }
      const result = takeApart(state.content, id, single)
      if (refused(result.content)) return false
      const ok = state.apply(() => result.content, { selectMany: result.ids })
      if (ok) {
        reveal(result.ids[0]!)
        toast.info(translate('builderEditor.ungroup.done'))
      }
      return ok
    },
    [store, reveal, single, refused],
  )

  /** U3: a locked section does not become a global one. */
  const makeGlobal = useMemo(() => requestMakeGlobal && ((id: string) => void (held([id]) || refused(deleteNode(store.getState().content, id)) || requestMakeGlobal(id))), [requestMakeGlobal, held, refused, store])

  return useMemo(
    () => ({
      insert, move, step, duplicate, toggleHidden, remove, requestDelete, addColumn, selectParent, reveal, requestSaveTemplate, openParts, setCheckoutField, removePickedField, stepPickedLine, placeCheckoutField,
      copy, paste, copyStyleOf, pasteStyleReason, pasteStyleTo, resetStyleOf, requestMakeGlobal: makeGlobal, requestDetach, openGlobal,
      stepMany, duplicateMany, requestDeleteMany, removeMany, toggleHiddenMany, copyMany, pasteStyleToMany, pasteStyleManyReason, wrapInInnerRow, wrapInSection, setLocked, ungroup, held,
    }),
    [
      insert, move, step, duplicate, toggleHidden, remove, requestDelete, addColumn, selectParent, reveal, requestSaveTemplate, openParts, setCheckoutField, removePickedField, stepPickedLine, placeCheckoutField,
      copy, paste, copyStyleOf, pasteStyleReason, pasteStyleTo, resetStyleOf, makeGlobal, requestDetach, openGlobal,
      stepMany, duplicateMany, requestDeleteMany, removeMany, toggleHiddenMany, copyMany, pasteStyleToMany, pasteStyleManyReason, wrapInInnerRow, wrapInSection, setLocked, ungroup, held,
    ],
  )
}

function typeLabel(type: string, registry?: ElementsMetadata): string {
  if (type === 'section') return translate('builderEditor.type.section')
  if (type === 'column') return translate('builderEditor.type.column')
  return registry?.types.find((t) => t.type === type)?.label ?? elementName(type)
}

export type Commands = ReturnType<typeof useCommands>
