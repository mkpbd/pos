/* The Style tab's groups per node type (B3). */

import { createElement, type ReactNode } from 'react'
import {
  AlignCenterHorizontalIcon,
  AlignCenterVerticalIcon,
  AlignEndHorizontalIcon,
  AlignEndVerticalIcon,
  AlignHorizontalSpaceAroundIcon,
  AlignHorizontalSpaceBetweenIcon,
  AlignStartHorizontalIcon,
  AlignStartVerticalIcon,
  AlignVerticalSpaceAroundIcon,
  AlignVerticalSpaceBetweenIcon,
  StretchHorizontalIcon,
  StretchVerticalIcon,
  type LucideIcon,
} from 'lucide-react'
import type { AdminMessageKey, AdminTranslate } from '@/i18n/types'
import { APP_PART_TYPE } from '@/storefront/builder/app/app-parts'
import { controlStates } from '@/storefront/builder/control-states'
import { isWrappedSectionType } from '@/storefront/builder/registry'
import { CHECKOUT_TYPES } from './checkout-model'
import { CART_TYPES } from './cart-model'
import { LISTING_TYPES } from './listing-model'
import { PAGE_PART_TYPE_SET } from './page-parts-model'
import { ORDER_TYPES } from './order-model'
import type { BuilderNode } from './types'
import { B6_TYPES, B8A_TYPES, P2A_TYPES } from './validate'

export type GroupId = 'background' | 'button-colors' | 'color' | 'typography' | 'spacing' | 'size' | 'layout' | 'border' | 'shadow' | 'effects' | 'text-effects' | 'hover' | 'pressed' | 'disabled' | 'motion' | 'scroll' | 'background-video'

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
  pressed: 'builderInspector.group.pressed',
  disabled: 'builderInspector.group.disabled',
  motion: 'builderInspector.group.motion',
  scroll: 'builderInspector.group.scroll',
  'background-video': 'builderInspector.group.backgroundVideo',
}

export const GROUP_TIPS: Partial<Record<GroupId, AdminMessageKey>> = {
  spacing: 'builderInspector.groupTip.spacing',
  layout: 'builderInspector.groupTip.layout',
  hover: 'builderInspector.groupTip.hover',
  pressed: 'builderInspector.groupTip.pressed',
  disabled: 'builderInspector.groupTip.disabled',
  effects: 'builderInspector.groupTip.effects',
  motion: 'builderInspector.groupTip.motion',
  scroll: 'builderInspector.groupTip.scroll',
}

/** U3: other words "Find a setting" finds a group by. */
export const GROUP_WORDS: Partial<Record<GroupId, AdminMessageKey>> = {
  background: 'builderInspector.find.words.background',
  'button-colors': 'builderInspector.find.words.color',
  color: 'builderInspector.find.words.color',
  typography: 'builderInspector.find.words.typography',
  spacing: 'builderInspector.find.words.spacing',
  size: 'builderInspector.find.words.size',
  layout: 'builderInspector.find.words.layout',
  border: 'builderInspector.find.words.border',
  shadow: 'builderInspector.find.words.shadow',
  effects: 'builderInspector.find.words.effects',
  'text-effects': 'builderInspector.find.words.effects',
  hover: 'builderInspector.find.words.hover',
  pressed: 'builderInspector.find.words.pressed',
  disabled: 'builderInspector.find.words.disabled',
  motion: 'builderInspector.find.words.motion',
  scroll: 'builderInspector.find.words.scroll',
  'background-video': 'builderInspector.find.words.video',
}

const B6_MEDIA = new Set(['gallery', 'image_carousel', 'logo_carousel', 'map', 'category_card', 'product_spotlight', 'shop_the_look'])
/** B8a elements drawn mostly from pictures / product cards (no text styles of their own). */
const B8A_MEDIA = new Set(['before_after', 'photo_grid', 'bundle', 'comparison_table'])

/**
 * The style groups of a node type, most used first (open); B6: every node ends with Animation; B19:
 * then Scroll. U1: on an application page (`still`) nothing moves, so what only moves is not there.
 * U3: a button also has its pressed look, and what holds buttons and fields a pressed and a disabled one.
 */
export function groupsFor(node: BuilderNode, still = false): GroupSpec[] {
  const states = controlStates(node.type)
  const groups: GroupSpec[] = [...baseGroups(node), ...(states ? [{ id: 'pressed' } as const] : []), ...(states === 'inside' ? [{ id: 'disabled' } as const] : [])]
  return still ? groups.filter((group) => group.id !== 'background-video') : [...groups, { id: 'motion' }, { id: 'scroll' }]
}

function baseGroups(node: BuilderNode): GroupSpec[] {
  // P2a: the order form's fields and summary follow the theme; its box can be styled.
  if (P2A_TYPES.has(node.type)) return [{ id: 'spacing', open: true }, { id: 'background' }, { id: 'border' }, { id: 'effects' }]
  // CB1, OP1, U1: a checkout, order or application page part's box, words and spacing (what is in it: Content tab).
  if (CHECKOUT_TYPES.has(node.type) || ORDER_TYPES.has(node.type) || CART_TYPES.has(node.type) || LISTING_TYPES.has(node.type) || PAGE_PART_TYPE_SET.has(node.type) || node.type === APP_PART_TYPE) return [{ id: 'background', open: true }, { id: 'spacing', open: true }, { id: 'typography' }, { id: 'color' }, { id: 'size' }, { id: 'border' }, { id: 'effects' }]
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


/* B23b: the Layout group's line-up choices as icon options (the name is the option's accessible name and hover title). */

type LineUpOption<T extends string> = { value: T; label: string; title: string; icon: ReactNode }

const option = <T extends string>(value: T, label: string, title: string, Icon: LucideIcon): LineUpOption<T> => ({ value, label, title, icon: createElement(Icon, { 'aria-hidden': true }) })

/** "Line up elements" (a column: across) or "Line up columns" (a row: up and down). */
export function alignOptions(t: AdminTranslate, isColumn: boolean): LineUpOption<'start' | 'center' | 'end' | 'stretch'>[] {
  return isColumn
    ? [
        option('start', t('builderInspector.layout.left'), t('builderInspector.layout.left'), AlignStartVerticalIcon),
        option('center', t('builderInspector.layout.centre'), t('builderInspector.layout.centre'), AlignCenterVerticalIcon),
        option('end', t('builderInspector.layout.right'), t('builderInspector.layout.right'), AlignEndVerticalIcon),
        option('stretch', t('builderInspector.layout.stretch'), t('builderInspector.layout.stretch'), StretchHorizontalIcon),
      ]
    : [
        option('start', t('builderInspector.layout.top'), t('builderInspector.layout.top'), AlignStartHorizontalIcon),
        option('center', t('builderInspector.layout.middle'), t('builderInspector.layout.middle'), AlignCenterHorizontalIcon),
        option('end', t('builderInspector.layout.bottom'), t('builderInspector.layout.bottom'), AlignEndHorizontalIcon),
        option('stretch', t('builderInspector.layout.stretch'), t('builderInspector.layout.stretch'), StretchVerticalIcon),
      ]
}

/** "Spread up and down" (a column) or "Spread across" (a row). */
export function justifyOptions(t: AdminTranslate, isColumn: boolean): LineUpOption<'start' | 'center' | 'end' | 'between' | 'around'>[] {
  return [
    option('start', t('builderInspector.layout.start'), t(isColumn ? 'builderInspector.layout.top' : 'builderInspector.layout.left'), isColumn ? AlignStartHorizontalIcon : AlignStartVerticalIcon),
    option('center', t('builderInspector.layout.centre'), t('builderInspector.layout.centre'), isColumn ? AlignCenterHorizontalIcon : AlignCenterVerticalIcon),
    option('end', t('builderInspector.layout.end'), t(isColumn ? 'builderInspector.layout.bottom' : 'builderInspector.layout.right'), isColumn ? AlignEndHorizontalIcon : AlignEndVerticalIcon),
    option('between', t('builderInspector.layout.between'), t('builderInspector.layout.between'), isColumn ? AlignVerticalSpaceBetweenIcon : AlignHorizontalSpaceBetweenIcon),
    option('around', t('builderInspector.layout.around'), t('builderInspector.layout.around'), isColumn ? AlignVerticalSpaceAroundIcon : AlignHorizontalSpaceAroundIcon),
  ]
}
