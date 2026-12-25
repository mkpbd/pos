/*
 * Contract types between the editor (agent A: shell, state, canvas) and the inspector (B2 plan
 * §4). The document types themselves are the B1 ones from `storefront/builder/types.ts`.
 */

import type { CheckoutBoxPlace, CheckoutFieldKind, CheckoutFieldPlace, CheckoutPartField } from '@/storefront/builder/templates/checkout-parts'
import type { MediaRef } from '@/storefront/types'
import type { View } from './style-model'
import type { ElementMeta } from '@/storefront/builder/registry'
import type { BuilderDocument, Column, Element, PopupSettings, ScrollProgress, Section } from '@/storefront/builder/types'
import type { SeoValue } from './seo-panel-model'

/** The whole draft content (schema v1). */
export type BuilderContent = BuilderDocument

/** Anything the editor can select: a section, a column (of a section or an inner row) or an element. */
export type BuilderNode = Section | Column | Element

/** GET /storefront/builder/elements (backend ElementRegistry::metadata). */
export type ElementsMetadata = {
  types: ElementMeta[]
  limits: Record<string, unknown>
  enums: Record<string, unknown>
}

/**
 * A validation problem. `path` is relative to the node (`props.config.limit`, `props.items`,
 * `translations.bn.title`); document paths (`sections.0.columns.1.elements.2.props.text`) are
 * accepted too. Server problems may carry a `code` (e.g. BANNER_NOT_FOUND) and the offending `ids`.
 */
export type Problem = { path: string; message: string; code?: string; ids?: string[] }

export type ColumnPreset = '1' | '1-1' | '1-2' | '2-1' | '1-1-1' | '1-1-1-1' | '1-2-1'

export type InspectorCommand =
  | { type: 'set-column-preset'; nodeId: string; preset: ColumnPreset }
  /** An empty column in a row (section or inner row) after `afterId` (absent / null: at the end). */
  | { type: 'add-column'; rowId: string; afterId?: string | null }
  /** Deletes a column with everything in it (asks first). */
  | { type: 'delete-column'; columnId: string }
  | { type: 'select'; nodeId: string | null }
  /** B3: the device being styled (the toolbar's device toggle). */
  | { type: 'set-device'; device: View }
  /** B3: a column's width on a device (the neighbour adjusts, see column-resize.ts); null = back to the wider device's width. */
  | { type: 'set-column-width'; columnId: string; device: View; width: number | null }
  /** B3: open the Site styles drawer (theme draft). */
  | { type: 'open-site-styles' }
  /**
   * B6: replay the node's entrance animation on the canvas (B18 "▶ Play"). B18 `scope`: `section`
   * plays a section with its elements in order (default: the canvas decides by the node).
   */
  | { type: 'preview-motion'; nodeId: string; scope?: 'node' | 'section' | 'page' }
  /** B18: open the Motion timeline of a section (an inner row id: its section). Editor B's panel. */
  | { type: 'open-motion-timeline'; sectionId: string }
  /** B19: scroll the canvas node through the screen once, playing its scroll effect (canvas message `preview-scroll`). */
  | { type: 'preview-scroll'; nodeId: string }
  /** B19: the page's reading progress bar (`content.scroll_progress`; null removes it; one undo step per coalesce key). */
  | { type: 'set-scroll-progress'; value: ScrollProgress | null; coalesceKey?: string }
  /** B22b: a product layout's quick-buy bar (`content.quick_buy_bar`; true = on, the default). */
  | { type: 'set-quick-buy-bar'; value: boolean }
  /**
   * A banner of the page was edited from the inspector: in place (`replaced` null) or copied by
   * the server (swap `old_id` for `new_id` in the draft, one undo step). Either way the canvas
   * re-resolves the elements showing it (their input may be unchanged, the banner is not).
   */
  | { type: 'banner-edited'; bannerId: string; replaced: { old_id: string; new_id: string } | null }
  /** B8b: the popup's settings changed (`content.popup`; one undo step per coalesce key). */
  | { type: 'set-popup'; settings: PopupSettings; coalesceKey?: string }
  /** B8b: switch the popup on or off on the store (not versioned; needs `storefront.publish`). */
  | { type: 'set-popup-active'; active: boolean }
  /** B9: the page's Search & sharing settings (`content.seo`; null removes them; one undo step per coalesce key). Apply with `withSeo`. */
  | { type: 'set-seo'; seo: SeoValue | null; coalesceKey?: string }
  /** B16: change a campaign page's address (`landing:<slug>`; the old one forwards to it). */
  | { type: 'change-address' }
  /**
   * MB: a menu's items were saved from the Menu element's "Edit menu items": the canvas re-resolves
   * the menu elements showing it (their props are unchanged, the menu is not).
   */
  | { type: 'menu-edited'; menuId: string }
  /** CB1, OP1: the checkout form or the order summary taken apart into its own parts (../checkout-parts-edit.ts, ../order-parts-edit.ts; one undo step). */
  | { type: 'split-parts'; nodeId: string }
  /** CB4: a new own input in a checkout part's box; an own input put elsewhere; a standard field left out or put back; an element deleted (asks first). */
  | { type: 'add-checkout-field'; place: CheckoutBoxPlace; fieldKind: CheckoutFieldKind }
  | { type: 'place-checkout-field'; nodeId: string; place: CheckoutFieldPlace }
  | { type: 'set-checkout-field'; nodeId: string; field: CheckoutPartField['id']; hidden: boolean }
  | { type: 'delete-element'; nodeId: string }
  /** U3: locks or unlocks items (../item-marks.ts; one undo step). */
  | { type: 'set-locked'; nodeIds: string[]; locked: boolean }

export type InspectorChangeOptions = {
  /** Edits with the same key within a short time are one undo step (typing). */
  coalesceKey?: string
  /** Media chosen in this edit, so the canvas can draw it before the next resolve. */
  media?: Record<string, MediaRef>
}

export type InspectorDocument = {
  id: string
  /** B4: page (default), header, footer or zone, and its key (`cms:<uuid>`, `zone:listing.top`, …). B8b: popup (`popup:<uuid>`). */
  kind?: 'page' | 'header' | 'footer' | 'theme' | 'zone' | 'popup' | 'product_layout' | 'app'
  key?: string
  title: string
  /** null for the header, footer and zones. */
  path: string | null
  published: { number: number; published_at: string } | null
  /** B8b popups: switched on on the store. */
  active?: boolean
  /** B8b popups: the person may switch it on or off (`storefront.publish`). */
  canPublish?: boolean
  /** B8b popups: the on / off switch is waiting for the server. */
  activePending?: boolean
  /** P1b: the category or product a product zone version is for (null: all products). */
  target?: { type: 'category' | 'product'; id: string; name: string | null } | null
  /** B9: the store's address (`https://…`), for the search and sharing previews; null when unknown. */
  storeUrl?: string | null
}

/**
 * B10: a page check "Fix it" asks the inspector to show a field: the node is already selected
 * (`nodeId`; null = the page settings), the tab switches and the field gets focus. A new `token`
 * repeats the request.
 */
export type InspectorFocus = { nodeId: string | null; tab: 'content' | 'style' | 'advanced'; field: string | null; token: number }

export type InspectorProps = {
  /** The whole draft. */
  content: BuilderContent
  /** The selected node, or null for the page settings. */
  node: BuilderNode | null
  document: InspectorDocument
  registry: ElementsMetadata
  /** Enabled storefront languages; `bn` adds the Bangla fields. */
  locales: string[]
  /** Server problems for this node (from a 422 on save). */
  errors: Problem[]
  /** Replace the node (same id); the editor records history. */
  onChange(next: BuilderNode, opts?: InspectorChangeOptions): void
  onCommand(cmd: InspectorCommand): void
  /** B3: the device the Style tab edits (Desktop = `style.base`); default desktop. */
  device?: View
  /** B3: the draft theme's colours and the store palette, for the colour controls. */
  theme?: { colors?: Record<string, string>; palette?: readonly { name: string; hex: string }[] }
  /** B4: the user may add or change custom HTML (`storefront.custom_html`); default false (read only). */
  canCustomHtml?: boolean
  /** B10: show and focus a field (page check "Fix it"). */
  focus?: InspectorFocus | null
  /** R23: the item added last (Add panel, command box, page check); it opens on its Content tab, once. */
  freshNodeId?: string | null
  /**
   * B12: every selected item (page order) when two or more are selected; `node` stays the item
   * picked last. The panel then shows the Common style form and Line up.
   */
  nodes?: BuilderNode[]
  /** B12: replace several nodes at once (same ids) — ONE undo step. */
  onChangeMany?(next: BuilderNode[], opts?: InspectorChangeOptions): void
  /** B16: someone else is editing — every field is shown but can't be changed. */
  readOnly?: boolean
}
