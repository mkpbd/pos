/*
 * U3 (pure): the style values each Style tab group shows, and taking them away — of one group, of
 * one device, or all of them ("Reset"). Values other groups show stay (a background video, a picture's shadow).
 */

import type { Background, Breakpoint, Section, Style } from '@/storefront/builder/types'
import { withoutBackgroundScroll } from './b19-scroll'
import type { GroupId } from './style-groups'
import { getAt, writeStyleValue, type StylePath } from './style-model'
import type { BuilderNode } from './types'

const GROUP_PATHS: Record<GroupId, StylePath[]> = {
  background: [['background'], ['background_fx']],
  'button-colors': [['background'], ['color'], ['effects', 'hover', 'color'], ['effects', 'hover', 'background_color']],
  color: [['color']],
  typography: [['typography']],
  spacing: [['spacing']],
  size: [['size']],
  layout: [['layout']],
  border: [['border']],
  shadow: [['effects', 'shadow']],
  effects: [['effects', 'shadow'], ['effects', 'opacity']],
  'text-effects': [['effects', 'text_shadow'], ['effects', 'opacity'], ['effects', 'hover', 'color']],
  hover: [['effects', 'hover', 'transform'], ['effects', 'hover', 'shadow']],
  pressed: [['effects', 'pressed']],
  disabled: [['effects', 'disabled']],
  motion: [['motion'], ['hover'], ['background', 'parallax']],
  scroll: [['scroll']],
  'background-video': [['background', 'video']],
}

/** A picture's shadow has a group of its own, so its Effects group is only the opacity. */
const pathsOf = (node: BuilderNode, id: GroupId): StylePath[] => (id === 'effects' && node.type === 'image' ? [['effects', 'opacity']] : GROUP_PATHS[id])

/** What is left of a desktop background without its picture, colour or gradient: the video, if there is one. */
const onlyVideo = (background: Background | undefined): Background | undefined => (background?.video ? { type: 'none', video: background.video } : undefined)

const backgroundScroll = (node: BuilderNode) => node.type === 'section' && Boolean((node as Section).props.background_scroll)

/** A value of the group is set for this device. */
export function groupHasValues(node: BuilderNode, id: GroupId, bp: Breakpoint): boolean {
  const own = node.style?.[bp]
  if (id === 'scroll' && bp === 'base' && backgroundScroll(node)) return true
  return pathsOf(node, id).some((path) => {
    const value = getAt(own, path)
    if (path.length === 1 && path[0] === 'background' && value) {
      const { video, parallax, type, ...rest } = value as Background
      return type !== 'none' || Object.keys(rest).length > 0 || (!video && !parallax)
    }
    return value !== undefined
  })
}

/** The node without the group's values for this device (the wider device's, or the default look, show again). */
export function resetGroup<N extends BuilderNode>(node: N, id: GroupId, bp: Breakpoint): N {
  let style = node.style ?? {}
  for (const path of pathsOf(node, id)) {
    const wasBackground = path[0] === 'background' && path.length === 1
    style = writeStyleValue(style, bp, path, wasBackground ? onlyVideo(style[bp]?.background) : undefined)
  }
  // A background that only carried the video goes with it.
  const left = style[bp]?.background as Background | undefined
  if (id === 'background-video' && left?.type === 'none' && Object.keys(left).length === 1) style = writeStyleValue(style, bp, ['background'], undefined)
  const next = { ...node, style }
  return id === 'scroll' && bp === 'base' && backgroundScroll(node) ? (withoutBackgroundScroll(next as unknown as Section) as unknown as N) : next
}

/** The node has a style of its own (on this device, or on any). */
export function hasStyle(node: BuilderNode, bp?: Breakpoint): boolean {
  const style = node.style ?? {}
  if (bp) return style[bp] !== undefined
  return Object.values(style as Record<string, Style | undefined>).some((value) => value !== undefined) || backgroundScroll(node)
}

/** The node in its default look: on one device, or on every device. */
export function resetStyle<N extends BuilderNode>(node: N, bp?: Breakpoint): N {
  if (bp) {
    const { [bp]: _gone, ...style } = node.style ?? {}
    void _gone
    return { ...node, style }
  }
  const plain = { ...node, style: {} }
  return backgroundScroll(node) ? (withoutBackgroundScroll(plain as unknown as Section) as unknown as N) : plain
}
