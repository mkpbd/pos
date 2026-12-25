import { useStorefront } from '../../api'
import { useDraftPreview } from '../api'
import type { RenderElement, RenderPageSection } from '../types'
import { readOrderFields } from './order-parts'
import type { StoreTemplateKey } from './types'

/** Whether this store page uses its template: published (bootstrap `builder.templates`), or a staff draft preview. */
export function useTemplateEnabled(key: StoreTemplateKey): boolean {
  const { builder } = useStorefront()
  const draft = useDraftPreview()
  return builder?.templates?.[key] === true || draft
}

const OWN_H1_TYPES = new Set(['blog_post_body', 'order_summary', 'not_found_message', 'not_found_text'])

function elementHasH1(element: RenderElement): boolean {
  if (element.hidden === true) return false
  if (OWN_H1_TYPES.has(element.type)) return true
  if (element.type === 'heading') return element.props?.level === 1
  // OP1: the order page's heading, unless its title is left out.
  if (element.type === 'order_heading') return !readOrderFields('order_heading', element.props?.fields).some((field) => field.id === 'title' && field.hidden)
  if (element.type === 'dynamic_text') return element.props?.tag === 'h1'
  // CAT1: a listing template's products with the page's name as their heading.
  if (element.type === 'product_listing') return element.props?.scope === 'current' && element.props?.show_heading === true
  // LP1: a listing page's header part, unless the page's name is left out of it.
  if (element.type === 'listing_header') return element.props?.show_heading !== false
  // PP1: the blog post's header part, unless the post's title is left out of it.
  if (element.type === 'post_header') return element.props?.show_title !== false
  if (element.type === 'inner_row') return (element.columns ?? []).some((column) => (column.elements ?? []).some(elementHasH1))
  return false
}

/** Whether a template draws its own h1 (a heading or live text set to h1, or a main part with its own title). */
export function templateHasH1(sections: readonly RenderPageSection[] | undefined): boolean {
  return (sections ?? []).some(
    (section) => section.type !== 'global_section' && section.hidden !== true && (section.columns ?? []).some((column) => (column.elements ?? []).some(elementHasH1)),
  )
}

function hasElement(element: RenderElement, type: string): boolean {
  if (element.hidden === true) return false
  if (element.type === type) return true
  return element.type === 'inner_row' && (element.columns ?? []).some((column) => (column.elements ?? []).some((child) => hasElement(child, type)))
}

/** B23c: whether a template payload draws an element of this type (not hidden) — the cart and checkout fall back to the standard page without their main part. */
export function templateHasElement(sections: readonly RenderPageSection[] | undefined, type: string): boolean {
  return (sections ?? []).some(
    (section) => section.type !== 'global_section' && section.hidden !== true && (section.columns ?? []).some((column) => (column.elements ?? []).some((element) => hasElement(element, type))),
  )
}
