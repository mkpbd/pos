import type { AdminTranslate } from '@/i18n/types'
import { currentI18n, translate } from '@/i18n/use-i18n'
import { galleryListOf } from '@/storefront/builder/canvas/file-targets'
import type { FileDropTarget } from '@/storefront/builder/canvas/protocol'
import { B19_LIMITS, B6_LIMITS, B8A_LIMITS } from '@/storefront/builder/validate'
import type { Background, BuilderContent, BuilderNode, Column, DocumentContext, Element, ResponsiveStyle } from '@/storefront/builder/types'
import { buildElement } from './inspector/create-element'
import { newItemId } from './inspector/b6-model'
import type { ElementsMetadata } from './inspector/types'
import { dropTargetOf, setNodePicture } from './media-upload'
import { allowedIn } from './document-kind'
import { collectIds, findNode, insertElement, insertSection, newSectionFor, setNode } from './tree'

/*
 * B21 pictures dragged from the computer onto the canvas (contract §4), after the upload: what the
 * page becomes. One call = one undo step. Pure — the editor uploads (use-file-drop.ts) and applies.
 */

type Breakpoint = 'base' | 'tablet' | 'mobile'

/** An uploaded picture: its media id, the alt text suggested for it (from its file name). */
export type DroppedPicture = { mediaId: string; alt: string }

export type DropOutcome = {
  content: BuilderContent
  /** What to select afterwards (the first new picture, the gallery, the replaced image…). */
  select: string | null
  /** Pictures that went onto the page. */
  placed: number
  /** A plain note when some could not be used (a full gallery, a full column, a background takes one). */
  note: string | null
}

/** The most items each gallery-like element holds (the validator's limits). */
const LIST_MAX: Record<string, number> = {
  gallery: B6_LIMITS.galleryImages.max,
  image_carousel: B6_LIMITS.carouselImages.max,
  logo_carousel: B6_LIMITS.logos.max,
  photo_grid: B8A_LIMITS.photoImages.max,
  horizontal_gallery: B19_LIMITS.horizontalGalleryItems.max,
}

const ALT_MAX = 120
const STOP_WORDS = new Set(['a', 'an', 'the', 'at', 'on', 'of', 'in', 'by', 'and', 'from', 'to', 'pm', 'am'])
/** Camera and app file name noise: IMG_2034, DSC0001, PXL_2024…, WhatsApp Image, Screenshot, copy, final, (1). */
const NOISE = /^(img|image|dsc|dscn|dscf|pxl|photo|pic|picture|screenshot|screen shot|whatsapp|wa|copy|final|edited|scaled|large|small|thumb|thumbnail|untitled|new|(img|dsc[nf]?|pxl|mvimg|gopr|dji)\d+|\d+x\d+|[0-9a-f]{12,}|\d+)$/i

/**
 * A plain description from a file name ("red-saree_final (2).JPG" → "Red saree"), or '' when only
 * noise is left. The owner confirms it in the inspector (Check page flags pictures without one).
 */
export function altFromFileName(name: string): string {
  const base = name.replace(/\.[a-z0-9]{2,5}$/i, '')
  const words = base
    .replace(/whats\s?app\s+(image|video)|screen\s?shot|camera\s+roll/gi, ' ')
    .replace(/\(\d+\)/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .split(/[\s_\-.+,~]+/)
    .map((word) => word.trim())
    .filter((word) => word !== '' && !NOISE.test(word) && !/^\d{4}[-_]?\d{2}[-_]?\d{2}/.test(word) && !/^\d+[a-z]?$/i.test(word))
  const text = words.join(' ').replace(/\s+/g, ' ').trim()
  // Only small words left ("at" from "… 2024-05-12 at 10.30.45"): nothing worth saying.
  if (text === '' || words.every((word) => STOP_WORDS.has(word.toLowerCase()))) return ''
  const sentence = text.toLowerCase() === text || text.toUpperCase() === text ? text.toLowerCase() : text
  const clipped = sentence.length > ALT_MAX ? sentence.slice(0, ALT_MAX).replace(/\s+\S*$/, '') : sentence
  return clipped.charAt(0).toUpperCase() + clipped.slice(1)
}

const unchanged = (content: BuilderContent, note: string): DropOutcome => ({ content, select: null, placed: 0, note })

/** The node's background picture set (replaced where one is set for the device, else for every device). */
function setBackground(content: BuilderContent, node: BuilderNode, mediaId: string, breakpoint: Breakpoint): BuilderContent {
  if (dropTargetOf(node, breakpoint) === 'background') return setNodePicture(content, node.id, mediaId, breakpoint)
  const style: ResponsiveStyle = (node as { style?: ResponsiveStyle }).style ?? {}
  const current: Partial<Background> = style.base?.background ?? {}
  const background: Background = { ...current, type: 'image', image: { media_id: mediaId, position: 'center', size: 'cover', repeat: false } }
  return setNode(content, { ...node, style: { ...style, base: { ...style.base, background } } } as BuilderNode)
}

/** New image elements in the column, before `before` (null = at the end; missing = `index`). */
function insertPictures(
  content: BuilderContent,
  columnId: string,
  before: string | null | undefined,
  index: number | undefined,
  pictures: DroppedPicture[],
  ctx: { registry: ElementsMetadata; context?: DocumentContext },
): { content: BuilderContent; ids: string[] } {
  const column = findNode(content, columnId)
  if (!column || column.kind !== 'column') return { content, ids: [] }
  const elements = (column.node as Column).elements
  const at = before ? elements.findIndex((e) => e.id === before) : -1
  let position = at >= 0 ? at : before === null || index === undefined ? elements.length : Math.min(Math.max(0, index), elements.length)
  let next = content
  const ids: string[] = []
  const existing = collectIds(content)
  for (const picture of pictures) {
    const element = buildElement('image', ctx.registry, existing, ctx.context)
    if (!element) break
    existing.add(element.id)
    const image = { ...element, props: { ...(element.props as Record<string, unknown>), media_id: picture.mediaId, alt: picture.alt } } as Element
    const after = insertElement(next, image, { kind: 'column', columnId, index: position }, new Set(existing))
    if (after === next) break
    next = after
    ids.push(image.id)
    position += 1
  }
  return { content: next, ids }
}

/** The page with the uploaded pictures placed at the drop target. */
export function applyDroppedPictures(
  content: BuilderContent,
  target: FileDropTarget,
  pictures: DroppedPicture[],
  ctx: { breakpoint: Breakpoint; registry: ElementsMetadata; context?: DocumentContext },
): DropOutcome {
  if (pictures.length === 0) return unchanged(content, translate('builderEditor.fd.none'))
  if (target.into === 'page') return newSectionOfPictures(content, target.index ?? content.sections.length, pictures, ctx)
  const info = findNode(content, target.node_id)
  if (!info) return unchanged(content, translate('builderEditor.fd.gone'))
  const node = info.node
  const [first, ...rest] = pictures as [DroppedPicture, ...DroppedPicture[]]

  if (target.kind === 'replace') {
    if (node.type !== 'image') return unchanged(content, translate('builderEditor.fd.replaceOnPicture'))
    const props = node.props as { media_id: string | null; alt: string }
    // A new picture gets the new description (the old one described the old picture).
    let next = setNode(content, { ...node, props: { ...props, media_id: first.mediaId, alt: first.alt || props.alt } } as BuilderNode)
    let note: string | null = null
    let placed = 1
    if (rest.length > 0 && info.parentId) {
      // The other pictures go under it.
      const column = findNode(next, info.parentId)?.node as Column | undefined
      const own = column?.elements.findIndex((e) => e.id === node.id) ?? -1
      const added = insertPictures(next, info.parentId, column?.elements[own + 1]?.id ?? null, own + 1, rest, ctx)
      next = added.content
      placed += added.ids.length
      if (added.ids.length < rest.length) note = translate('builderEditor.fd.notFitColumn', { count: rest.length - added.ids.length })
    }
    return { content: next, select: node.id, placed, note }
  }

  if (target.kind === 'background') {
    if (node.type !== 'section' && node.type !== 'inner_row' && node.type !== 'column') return unchanged(content, translate('builderEditor.fd.backgroundOnSection'))
    const next = setBackground(content, node, first.mediaId, ctx.breakpoint)
    const note = rest.length > 0 ? translate('builderEditor.fd.backgroundOne', { count: rest.length }) : null
    return { content: next, select: node.id, placed: 1, note }
  }

  if (target.into === 'items') {
    const props = ((node as { props?: unknown }).props ?? {}) as Record<string, unknown>
    const list = galleryListOf(node.type, props)
    if (!list) return unchanged(content, translate('builderEditor.fd.cantHold'))
    const items = [...((props[list] as { id: string; media_id: string | null; alt: string }[] | undefined) ?? [])]
    const max = LIST_MAX[node.type] ?? 12
    let placed = 0
    for (const picture of pictures) {
      // Empty places first (a new horizontal gallery starts with two), then new items.
      const empty = items.findIndex((item) => !item.media_id)
      if (empty >= 0) {
        items[empty] = { ...items[empty]!, media_id: picture.mediaId, alt: items[empty]!.alt || picture.alt }
      } else {
        if (items.length >= max) break
        items.push(newListItem(node.type, newItemId(items), picture))
      }
      placed += 1
    }
    if (placed === 0) return unchanged(content, translate('builderEditor.fd.full', { noun: galleryNoun(node.type), max: String(max) }))
    const next = setNode(content, { ...node, props: { ...props, [list]: items } } as BuilderNode)
    const note = placed < pictures.length ? translate('builderEditor.fd.notFitList', { count: pictures.length - placed, noun: galleryNoun(node.type), max: String(max) }) : null
    return { content: next, select: node.id, placed, note }
  }

  // New picture elements in a column; B22a: several in an empty column make one gallery.
  if (info.kind !== 'column') return unchanged(content, translate('builderEditor.fd.betweenParts'))
  if ((node as Column).elements.length === 0) {
    const gallery = galleryOf(content, pictures, ctx)
    if (gallery) {
      const next = insertElement(content, gallery, { kind: 'column', columnId: node.id, index: 0 })
      if (next !== content) return { content: next, select: gallery.id, placed: pictures.length, note: null }
    }
  }
  const added = insertPictures(content, node.id, target.before, target.index, pictures, ctx)
  if (added.ids.length === 0) return unchanged(content, translate('builderEditor.fd.noRoomParts'))
  const note = added.ids.length < pictures.length ? translate('builderEditor.fd.notFitHere', { count: pictures.length - added.ids.length }) : null
  return { content: added.content, select: added.ids[0] ?? null, placed: added.ids.length, note }
}

/** B22a: several pictures as one new gallery element (null: one picture, or no gallery allowed here). */
function galleryOf(content: BuilderContent, pictures: DroppedPicture[], ctx: { registry: ElementsMetadata; context?: DocumentContext }): Element | null {
  if (pictures.length < 2) return null
  const meta = ctx.registry.types?.find((t) => t.type === 'gallery')
  if (ctx.context && !allowedIn(meta ?? { type: 'gallery' }, ctx.context)) return null
  const element = buildElement('gallery', ctx.registry, collectIds(content), ctx.context)
  if (!element) return null
  const images: { id: string }[] = []
  for (const picture of pictures.slice(0, LIST_MAX.gallery)) images.push(newListItem('gallery', newItemId(images), picture))
  return { ...element, props: { ...(element.props as Record<string, unknown>), images } } as Element
}

/** B22a: pictures dropped on the empty canvas — a new section holding an image, or a gallery when several. */
function newSectionOfPictures(
  content: BuilderContent,
  index: number,
  pictures: DroppedPicture[],
  ctx: { registry: ElementsMetadata; context?: DocumentContext },
): DropOutcome {
  const existing = collectIds(content)
  const gallery = galleryOf(content, pictures, ctx)
  const section = newSectionFor(gallery, existing)
  let next = insertSection(content, section, index)
  if (next === content) return unchanged(content, translate('builderEditor.fd.noRoomSection'))
  if (gallery) return { content: next, select: gallery.id, placed: pictures.length, note: null }
  const columnId = section.columns[0]!.id
  const added = insertPictures(next, columnId, null, 0, pictures, ctx)
  next = added.content
  if (added.ids.length === 0) return unchanged(content, translate('builderEditor.fd.noRoomParts'))
  const note = added.ids.length < pictures.length ? translate('builderEditor.fd.notFitHere', { count: pictures.length - added.ids.length }) : null
  return { content: next, select: added.ids[0] ?? null, placed: added.ids.length, note }
}

const GALLERY_NOUN = { gallery: 'gallery', image_carousel: 'carousel', logo_carousel: 'logoCarousel', photo_grid: 'photoGrid', horizontal_gallery: 'gallery' } as const

/** What a gallery-like element is called in the messages ("gallery", "carousel" …). */
function galleryNoun(type: string): string {
  return translate(`builderEditor.fd.noun.${GALLERY_NOUN[type as keyof typeof GALLERY_NOUN] ?? 'gallery'}`)
}

/** A new item of a gallery-like list, shaped like the inspector's (B6 / B8a / B19 forms). */
function newListItem(type: string, id: string, picture: DroppedPicture): Record<string, unknown> & { id: string; media_id: string; alt: string } {
  const base = { id, media_id: picture.mediaId, alt: picture.alt }
  switch (type) {
    case 'gallery':
      return { ...base, caption: '' }
    case 'image_carousel':
    case 'horizontal_gallery':
      return { ...base, caption: '', link: null }
    default:
      // logo_carousel, photo_grid
      return { ...base, link: null }
  }
}

/** What a drop target is called on the canvas ("Replace picture", "Add 3 pictures here" …). */
export function dropLabel(target: Pick<FileDropTarget, 'kind' | 'into'>, count?: number, t: AdminTranslate = currentI18n().t): string {
  const many = count !== undefined && count > 1
  if (target.kind === 'replace') return many ? t('builderEditor.fd.label.replaceMany', { more: count - 1 }) : t('builderEditor.picture.replaceTitle')
  if (target.kind === 'background') return t('builderEditor.fd.label.background')
  if (target.kind === 'banner') return t('builderEditor.fd.label.banner')
  if (target.into === 'items') return many ? t('builderEditor.fd.label.galleryMany', { count }) : t('builderEditor.fd.label.gallery')
  return many ? t('builderEditor.fd.label.hereMany', { count }) : t('builderEditor.fd.label.here')
}
