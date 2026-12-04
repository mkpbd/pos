/* The Style tab's groups per node type (B3). */

import type { AdminMessageKey } from '@/i18n/types'
import { isWrappedSectionType } from '@/storefront/builder/registry'
import type { BuilderNode } from './types'
import { B6_TYPES, B8A_TYPES, P2A_TYPES } from './validate'

export type GroupId = 'background' | 'button-colors' | 'color' | 'typography' | 'spacing' | 'size' | 'layout' | 'border' | 'shadow' | 'effects' | 'text-effects' | 'hover' | 'motion' | 'scroll' | 'background-video'

export type GroupSpec = { id: GroupId; open?: boolean }

/** The groups' titles (message keys; translated where they render). */
export const GROUP_TITLES: Record<GroupId, AdminMessageKey> = {
  background: 'builderInspector.group.background',
  'button-colors': 'builderInspector.group.buttonColors',
  color: 'builderInspector.group.color',
  typography: 'builderInspector.group.typography',
  spacing: 'builderInspector.group.spacing',
  size: 'builderInspector.group.size',
  layout: 'builderInspector.group.layout',
  border: 'builderInspector.group.border',
  shadow: 'builderInspector.group.shadow',
  effects: 'builderInspector.group.effects',
  'text-effects': 'builderInspector.group.effects',
  hover: 'builderInspector.group.hover',
  motion: 'builderInspector.group.motion',
  scroll: 'builderInspector.group.scroll',
  'background-video': 'builderInspector.group.backgroundVideo',
}

export const GROUP_TIPS: Partial<Record<GroupId, AdminMessageKey>> = {
  spacing: 'builderInspector.groupTip.spacing',
  layout: 'builderInspector.groupTip.layout',
  hover: 'builderInspector.groupTip.hover',
  effects: 'builderInspector.groupTip.effects',
  motion: 'builderInspector.groupTip.motion',
  scroll: 'builderInspector.groupTip.scroll',
}

const B6_MEDIA = new Set(['gallery', 'image_carousel', 'logo_carousel', 'map', 'category_card', 'product_spotlight', 'shop_the_look'])
/** B8a elements drawn mostly from pictures / product cards (no text styles of their own). */
const B8A_MEDIA = new Set(['before_after', 'photo_grid', 'bundle', 'comparison_table'])

/** The style groups of a node type, most used first (open); B6: every node ends with Animation; B19: then Scroll. */
export function groupsFor(node: BuilderNode): GroupSpec[] {
  return [...baseGroups(node), { id: 'motion' }, { id: 'scroll' }]
}

function baseGroups(node: BuilderNode): GroupSpec[] {
  // P2a: the order form's fields and summary follow the theme; its box can be styled.
  if (P2A_TYPES.has(node.type)) return [{ id: 'spacing', open: true }, { id: 'background' }, { id: 'border' }, { id: 'effects' }]
  if (B8A_TYPES.has(node.type)) {
    if (B8A_MEDIA.has(node.type)) return [{ id: 'spacing', open: true }, { id: 'size' }, { id: 'background' }, { id: 'border' }, { id: 'effects' }]
    if (node.type === 'progress_bars') return [{ id: 'spacing', open: true }, { id: 'background' }, { id: 'border' }, { id: 'effects' }]
    return [{ id: 'typography', open: true }, { id: 'color' }, { id: 'spacing', open: true }, { id: 'background' }, { id: 'border' }, { id: 'effects' }]
  }
  if (B6_TYPES.has(node.type)) {
    if (node.type === 'chart') return [{ id: 'spacing', open: true }, { id: 'background' }, { id: 'border' }, { id: 'effects' }]
    if (B6_MEDIA.has(node.type)) return [{ id: 'spacing', open: true }, { id: 'size' }, { id: 'border' }, { id: 'effects' }]
    return [{ id: 'typography', open: true }, { id: 'color' }, { id: 'spacing', open: true }, { id: 'background' }, { id: 'border' }, { id: 'effects' }]
  }
  switch (node.type) {
    case 'section':
    case 'inner_row':
      return [{ id: 'background', open: true }, { id: 'spacing', open: true }, { id: 'layout', open: true }, { id: 'size' }, { id: 'border' }, { id: 'effects' }, { id: 'background-video' }]
    case 'column':
      return [{ id: 'size', open: true }, { id: 'spacing', open: true }, { id: 'layout' }, { id: 'background' }, { id: 'border' }, { id: 'effects' }]
    case 'heading':
    case 'text':
      return [{ id: 'typography', open: true }, { id: 'color', open: true }, { id: 'spacing', open: true }, { id: 'text-effects' }]
    case 'button':
      return [{ id: 'button-colors', open: true }, { id: 'typography' }, { id: 'spacing' }, { id: 'size' }, { id: 'border' }, { id: 'shadow' }, { id: 'hover' }]
    case 'image':
      return [{ id: 'size', open: true }, { id: 'border', open: true }, { id: 'shadow' }, { id: 'effects' }, { id: 'hover' }]
    case 'divider':
    case 'spacer':
      return [{ id: 'size', open: true }, { id: 'spacing', open: true }]
  }
  if (isWrappedSectionType(node.type)) return [{ id: 'background', open: true }, { id: 'spacing', open: true }, { id: 'border' }]
  // B20: the animated graphics move by themselves (Content tab); their space around them here.
  if (node.type === 'animated_icon' || node.type === 'illustration') return [{ id: 'spacing', open: true }]
  return []
}

