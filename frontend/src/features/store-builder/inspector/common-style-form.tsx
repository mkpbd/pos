/*
 * B12: the inspector with several items selected — "Common style" (contract §1) and Line up:
 * Align, Equal spacing and Same width (§3). Every field writes to all selected items for the
 * device being styled, as one undo step (`onChangeMany`). A field the items disagree on shows
 * "Mixed" (empty until you choose a value, which then goes to all of them).
 */

import { useId, useState, type ReactNode } from 'react'
import { AlignCenterIcon, AlignLeftIcon, AlignRightIcon, ChevronRightIcon, LayersIcon, RotateCcwIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { AdminMessageKey } from '@/i18n/types'
import { useT } from '@/i18n/use-i18n'
import { cn } from '@/lib/utils'
import type { Background, Device, Shadow, Sides, Typography } from '@/storefront/builder/types'
import type { MediaRef } from '@/storefront/types'
import { BackgroundControl, BorderControl, ColorControl, LengthControl, Segmented, ShadowControl, SpacingBox, TypographyControl, type Border, type BorderKey, type LengthUnit, type SpacingBoxName, type TypographyKey } from '../controls'
import { NOT_SIBLINGS_REASON, siblingGroup } from '../selection'
import { ALIGN_LABELS, alignBlocks, alignText, blockAlignOf, blockAlignTargets, canEqualSpacing, equalSpacing, sameWidth, sameWidthPlan, suggestedSpacing, textAlignTargets, type TextAlign } from './arrange'
import { COMMON_PART_TITLES, commonGroup, commonParts, commonSizeFields, commonValue, resetForAll, writeToAll, type CommonPart, type CommonValue, type SizeKey, type WriteResult } from './common-style'
import { BREAKPOINT, DEVICE_KEY, sameJson, type StylePath } from './style-model'
import { DeviceBanner, OpacityControl, type StyleTheme } from './style-tab'
import type { BuilderContent, BuilderNode, InspectorChangeOptions, InspectorCommand } from './types'

export type MultiInspectorProps = {
  content: BuilderContent
  /** The selected items (2+), in page order. */
  nodes: BuilderNode[]
  /** The item picked last (Same width copies its width). */
  primaryId: string | null
  device: Device
  theme?: StyleTheme
  labelOf: (node: BuilderNode) => string
  onChangeMany: (next: BuilderNode[], opts?: InspectorChangeOptions) => void
  onCommand: (cmd: InspectorCommand) => void
}

const SIZE_LABELS: Record<SizeKey, { label: AdminMessageKey; units: LengthUnit[] }> = {
  width: { label: 'builderInspector.size.width', units: ['%', 'px', 'rem', 'vw'] },
  max_width: { label: 'builderInspector.size.maxWidth', units: ['px', '%', 'rem', 'vw'] },
  height: { label: 'builderInspector.size.height', units: ['px', 'rem', 'vh', '%'] },
  min_height: { label: 'builderInspector.size.minHeight', units: ['px', 'vh', 'rem'] },
}

const TYPOGRAPHY_LABELS: Record<TypographyKey, AdminMessageKey> = {
  font: 'builderInspector.type.font',
  size: 'builderInspector.type.size',
  weight: 'builderInspector.type.weight',
  line_height: 'builderInspector.type.lineHeight',
  letter_spacing: 'builderInspector.type.letterSpacing',
  align: 'builderInspector.type.align',
  transform: 'builderInspector.type.transform',
}

const BORDER_LABELS: Record<BorderKey, AdminMessageKey> = { width: 'builderInspector.border.width', style: 'builderInspector.border.style', color: 'builderInspector.border.color', radius: 'builderInspector.border.radius' }

/** "Mixed" and a reset for all items (when any sets the value for this device). */
function MixedStatus({ common, label, device, onReset }: { common: Pick<CommonValue, 'mixed' | 'setHere'>; label: string; device: Device; onReset: () => void }) {
  const t = useT()
  const name = t(DEVICE_KEY[device])
  return (
    <>
      {common.mixed && (
        <span data-status="mixed" role="img" aria-label={t('builderInspector.multi.differLabel', { label })} title={t('builderInspector.multi.differTitle')} className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] leading-none font-medium text-amber-900 dark:bg-amber-900/40 dark:text-amber-100">
          {t('builderInspector.multi.mixed')}
        </span>
      )}
      {common.setHere > 0 && (
        <button
          type="button"
          aria-label={t('builderInspector.multi.resetLabel', { label, device: name.toLowerCase() })}
          title={t('builderInspector.multi.resetTitle', { device: name })}
          onClick={onReset}
          className="flex size-5 items-center justify-center rounded text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&_svg]:size-3"
        >
          <RotateCcwIcon aria-hidden />
        </button>
      )}
    </>
  )
}

function Group({ id, title, children, open: initial = true }: { id: string; title: string; children: ReactNode; open?: boolean }) {
  const [open, setOpen] = useState(initial)
  return (
    <section className="border-b last:border-b-0" data-testid={`common-group-${id}`} aria-label={title}>
      <h3>
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-center gap-1.5 py-2.5 text-left text-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <ChevronRightIcon className={cn('size-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none', open && 'rotate-90')} aria-hidden />
          {title}
        </button>
      </h3>
      {open && <div className="flex flex-col gap-4 pb-4">{children}</div>}
    </section>
  )
}

export function MultiInspector({ content, nodes, primaryId, device, theme, labelOf, onChangeMany, onCommand }: MultiInspectorProps) {
  const t = useT()
  const bp = BREAKPOINT[device]
  const [message, setMessage] = useState<string | null>(null)
  const ids = nodes.map((n) => n.id)
  const themeColors = theme?.colors
  const palette = theme?.palette

  const commit = (result: WriteResult | null, key: string, media?: Record<string, MediaRef>) => {
    if (!result) return
    if (!result.ok) return setMessage(t('builderInspector.multi.refused'))
    setMessage(null)
    if (result.nodes.length > 0) onChangeMany(result.nodes, { coalesceKey: `multi:${ids.join(',')}:${bp}:${key}`, ...(media ? { media } : {}) })
  }
  const write = (entries: [StylePath, unknown][], media?: Record<string, MediaRef>) => commit(writeToAll(nodes, bp, entries), entries.map(([p]) => p.join('.')).join('+'), media)
  const set = (path: StylePath, value: unknown) => write([[path, value]])
  const status = (path: StylePath, label: string) => <MixedStatus common={commonValue(nodes, bp, path)} label={label} device={device} onReset={() => commit(resetForAll(nodes, bp, path), `reset:${path.join('.')}`)} />
  const groupStatus = (path: StylePath, label: string, mixed: boolean) => {
    const c = commonValue(nodes, bp, path)
    return <MixedStatus common={{ mixed: mixed || c.mixed, setHere: c.setHere }} label={label} device={device} onReset={() => commit(resetForAll(nodes, bp, path), `reset:${path.join('.')}`)} />
  }
  /** Writes only the keys of a group that changed from the shared value (mixed keys stay as they are). */
  const setDiff = (path: StylePath, next: Record<string, unknown> | undefined, current: Record<string, unknown>) => {
    const keys = new Set([...Object.keys(current), ...Object.keys(next ?? {})])
    const entries: [StylePath, unknown][] = []
    for (const key of keys) if (!sameJson(next?.[key], current[key])) entries.push([[...path, key], next?.[key]])
    if (entries.length > 0) write(entries)
  }

  const parts = commonParts(nodes)
  const kinds = new Set(nodes.map((n) => labelOf(n)))

  const sections: Record<CommonPart, () => ReactNode> = {
    typography: () => {
      const g = commonGroup<Typography>(nodes, bp, ['typography'])
      return (
        <TypographyControl
          value={g.value}
          onChange={(key: TypographyKey, v: unknown) => set(['typography', key], v)}
          statusFor={(key) => groupStatus(['typography', key], t(TYPOGRAPHY_LABELS[key]), g.mixed.has(key))}
        />
      )
    },
    color: () => {
      const c = commonValue<string>(nodes, bp, ['color'])
      return (
        <ColorControl
          label={t('builderInspector.style.textColour')}
          value={c.value ?? null}
          onChange={(v) => set(['color'], v ?? undefined)}
          themeColors={themeColors}
          palette={palette}
          allowTokens
          allowAlpha
          allowClear
          placeholder={t(c.mixed ? 'builderInspector.multi.mixed' : 'builderInspector.style.themeDefault')}
          status={status(['color'], t('builderInspector.style.textColour'))}
        />
      )
    },
    spacing: () => {
      const margin = commonGroup<Sides>(nodes, bp, ['spacing', 'margin'])
      const padding = commonGroup<Sides>(nodes, bp, ['spacing', 'padding'])
      const of = (box: SpacingBoxName) => (box === 'margin' ? margin : padding)
      return (
        <SpacingBox
          value={{ margin: margin.value, padding: padding.value }}
          onChange={(box, sides) => setDiff(['spacing', box], sides as Record<string, unknown> | undefined, of(box).value as Record<string, unknown>)}
          statusFor={(box) => groupStatus(['spacing', box], t(box === 'margin' ? 'builderInspector.style.outerSpace' : 'builderInspector.style.innerSpace'), of(box).mixed.size > 0)}
          placeholder="0"
        />
      )
    },
    size: () => (
      <>
        {commonSizeFields(nodes).map((key) => {
          const c = commonValue<string>(nodes, bp, ['size', key])
          return (
            <LengthControl
              key={key}
              label={t(SIZE_LABELS[key].label)}
              value={c.value}
              units={SIZE_LABELS[key].units}
              placeholder={t(c.mixed ? 'builderInspector.multi.mixed' : 'builderInspector.size.auto')}
              onChange={(v) => set(['size', key], v)}
              status={status(['size', key], t(SIZE_LABELS[key].label))}
            />
          )
        })}
      </>
    ),
    layout: () => {
      const isColumn = nodes[0]?.type === 'column'
      const gap = commonValue<string>(nodes, bp, ['layout', 'gap'])
      const align = commonValue<'start' | 'center' | 'end' | 'stretch'>(nodes, bp, ['layout', 'align'])
      return (
        <>
          <LengthControl
            label={t(isColumn ? 'builderInspector.layout.gapElements' : 'builderInspector.layout.gapColumns')}
            value={gap.value}
            units={['px', 'rem']}
            placeholder={gap.mixed ? t('builderInspector.multi.mixed') : isColumn ? '16' : '24'}
            slider={{ min: 0, max: 96, step: 4 }}
            onChange={(v) => set(['layout', 'gap'], v)}
            status={status(['layout', 'gap'], t(isColumn ? 'builderInspector.layout.gapElements' : 'builderInspector.layout.gapColumns'))}
          />
          <Segmented
            label={t(isColumn ? 'builderInspector.layout.alignElements' : 'builderInspector.layout.alignColumns')}
            value={align.value}
            options={
              isColumn
                ? [{ value: 'start', label: t('builderInspector.layout.left') }, { value: 'center', label: t('builderInspector.layout.centre') }, { value: 'end', label: t('builderInspector.layout.right') }, { value: 'stretch', label: t('builderInspector.layout.stretch') }]
                : [{ value: 'start', label: t('builderInspector.layout.top') }, { value: 'center', label: t('builderInspector.layout.middle') }, { value: 'end', label: t('builderInspector.layout.bottom') }, { value: 'stretch', label: t('builderInspector.layout.stretch') }]
            }
            onChange={(v) => set(['layout', 'align'], v)}
            status={status(['layout', 'align'], t(isColumn ? 'builderInspector.layout.alignElements' : 'builderInspector.layout.alignColumns'))}
          />
        </>
      )
    },
    background: () => {
      const c = commonValue<Background>(nodes, bp, ['background'])
      return (
        <BackgroundControl
          value={c.value}
          onChange={(bg, media) => write([[['background'], bg]], media)}
          themeColors={themeColors}
          palette={palette}
          status={status(['background'], t('builderInspector.group.background'))}
          tooltip={t('builderInspector.multi.backgroundTip')}
        />
      )
    },
    border: () => {
      const border = commonGroup<Border>(nodes, bp, ['border'])
      const radius = commonGroup<NonNullable<Border['radius']>>(nodes, bp, ['border', 'radius'])
      return (
        <BorderControl
          value={{ ...border.value, radius: radius.value }}
          onChange={(key: BorderKey, v: unknown) => {
            if (key === 'radius') setDiff(['border', 'radius'], v as Record<string, unknown> | undefined, radius.value as Record<string, unknown>)
            else set(['border', key], v)
          }}
          statusFor={(key) => groupStatus(['border', key], t(BORDER_LABELS[key]), key === 'radius' ? radius.mixed.size > 0 : border.mixed.has(key))}
          themeColors={themeColors}
          palette={palette}
        />
      )
    },
    shadow: () => (
      <ShadowControl label={t('builderInspector.group.shadow')} value={commonValue<Shadow[]>(nodes, bp, ['effects', 'shadow']).value} onChange={(v) => set(['effects', 'shadow'], v)} themeColors={themeColors} palette={palette} status={status(['effects', 'shadow'], t('builderInspector.group.shadow'))} />
    ),
    opacity: () => <OpacityControl value={commonValue<number>(nodes, bp, ['effects', 'opacity']).value} onChange={(v) => set(['effects', 'opacity'], v)} status={status(['effects', 'opacity'], t('builderInspector.style.opacity'))} />,
  }

  return (
    <aside aria-label={t('builderInspector.panel')} className="flex min-h-0 flex-col overflow-y-auto" data-testid="multi-inspector">
      <header className="flex items-center gap-2 border-b px-4 py-3">
        <LayersIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <h2 className="min-w-0 flex-1 truncate text-base font-semibold">{t('builderInspector.multi.selected', { count: String(nodes.length) })}</h2>
      </header>
      <div className="flex flex-col gap-4 px-4 pt-3 pb-6">
        <p className="text-sm text-muted-foreground">
          {t('builderInspector.multi.intro', { kinds: [...kinds].join(', ') })}
        </p>
        <DeviceBanner device={device} onDevice={(d) => onCommand({ type: 'set-device', device: d })} />
        {message && (
          <p role="alert" className="text-sm text-destructive">
            {message}
          </p>
        )}
        <LineUp content={content} nodes={nodes} primaryId={primaryId} device={device} commit={commit} />
        <div>
          <h3 className="pb-1 text-sm font-semibold">{t('builderInspector.multi.commonStyle')}</h3>
          {parts.length === 0 ? (
            <p className="text-sm text-muted-foreground" data-testid="common-style-none">
              {t('builderInspector.multi.noCommon')}
            </p>
          ) : (
            <div data-testid="common-style">
              {parts.map((part, i) => (
                <Group key={`${ids.join(',')}:${part}`} id={part} title={t(COMMON_PART_TITLES[part])} open={i < 3}>
                  {sections[part]()}
                </Group>
              ))}
            </div>
          )}
        </div>
      </div>
    </aside>
  )
}

/* ------------------------------------------------------------------------------- Line up ---- */

const ALIGN_ICONS: Record<TextAlign, typeof AlignLeftIcon> = { left: AlignLeftIcon, center: AlignCenterIcon, right: AlignRightIcon }

function AlignButtons({ label, current, onPick, testId }: { label: string; current: TextAlign | null; onPick: (align: TextAlign) => void; testId: string }) {
  const t = useT()
  return (
    <div className="flex items-center gap-2" role="group" aria-label={label} data-testid={testId}>
      <span className="min-w-0 flex-1 text-sm">{label}</span>
      {(['left', 'center', 'right'] as const).map((align) => {
        const Icon = ALIGN_ICONS[align]
        return (
          <Button key={align} type="button" variant="outline" size="icon-sm" aria-label={`${label}: ${t(ALIGN_LABELS[align])}`} title={t(ALIGN_LABELS[align])} aria-pressed={current === align} onClick={() => onPick(align)} className="aria-pressed:border-primary aria-pressed:text-primary">
            <Icon aria-hidden />
          </Button>
        )
      })}
    </div>
  )
}

function LineUp({ content, nodes, primaryId, device, commit }: {
  content: BuilderContent
  nodes: BuilderNode[]
  primaryId: string | null
  device: Device
  commit: (result: WriteResult | null, key: string) => void
}) {
  const t = useT()
  const bp = BREAKPOINT[device]
  const fieldId = useId()
  const ids = nodes.map((n) => n.id)
  const group = siblingGroup(content, ids)
  const [spacing, setSpacing] = useState<string>(() => String(suggestedSpacing(nodes, bp)))
  const [spacingError, setSpacingError] = useState<string | null>(null)

  if (!group) {
    return (
      <section aria-label={t('builderInspector.multi.lineUp')} className="rounded-md border p-3" data-testid="line-up">
        <h3 className="text-sm font-semibold">{t('builderInspector.multi.lineUp')}</h3>
        <p className="mt-1 text-sm text-muted-foreground">{NOT_SIBLINGS_REASON}</p>
      </section>
    )
  }

  const text = textAlignTargets(nodes)
  const blocks = blockAlignTargets(nodes)
  const commonText = text.length > 0 ? commonValue<TextAlign>(text, bp, ['typography', 'align']) : null
  const blockAligns = blocks.map((n) => blockAlignOf(n, bp))
  const commonBlock = blockAligns.length > 0 && blockAligns.every((a) => a === blockAligns[0]) ? blockAligns[0]! : null
  const plan = sameWidthPlan(nodes, bp, primaryId)
  const where = t(DEVICE_KEY[device]).toLowerCase()

  const applySpacing = () => {
    const n = Number(spacing.replace(',', '.'))
    if (spacing.trim() === '' || !Number.isFinite(n) || n < 0 || n > 400) return setSpacingError(t('builderInspector.multi.spacingRange'))
    setSpacingError(null)
    commit(equalSpacing(nodes, bp, n), `equal-spacing:${n}`)
  }

  return (
    <section aria-label={t('builderInspector.multi.lineUp')} className="flex flex-col gap-3 rounded-md border p-3" data-testid="line-up">
      <div>
        <h3 className="text-sm font-semibold">{t('builderInspector.multi.lineUp')}</h3>
        <p className="text-xs text-muted-foreground">{t('builderInspector.multi.forDevice', { device: where })}</p>
      </div>
      {commonText && <AlignButtons label={t('builderInspector.multi.alignText')} current={commonText.mixed ? null : (commonText.value ?? null)} onPick={(a) => commit(alignText(nodes, bp, a), `align-text:${a}`)} testId="align-text" />}
      {blocks.length > 0 && <AlignButtons label={blocks.length === nodes.length ? t('builderInspector.multi.placeBlocks') : t('builderInspector.multi.placeSome', { some: String(blocks.length), all: String(nodes.length) })} current={commonBlock} onPick={(a) => commit(alignBlocks(nodes, bp, a), `align-blocks:${a}`)} testId="align-blocks" />}
      {canEqualSpacing(nodes) && (
        <div className="flex flex-col gap-1" data-testid="equal-spacing">
          <label htmlFor={fieldId} className="text-sm">{t('builderInspector.multi.equalSpace')}</label>
          <div className="flex items-center gap-2">
            <span className="flex items-center rounded-md border shadow-xs">
              <input
                id={fieldId}
                type="text"
                inputMode="numeric"
                value={spacing}
                aria-invalid={spacingError ? true : undefined}
                aria-describedby={spacingError ? `${fieldId}-error` : undefined}
                onChange={(e) => setSpacing(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    applySpacing()
                  }
                }}
                className="h-8 w-16 bg-transparent px-2 text-sm tabular-nums outline-none"
              />
              <span className="pr-2 text-sm text-muted-foreground">px</span>
            </span>
            <Button type="button" variant="outline" size="sm" onClick={applySpacing}>
              {t('builderInspector.multi.apply')}
            </Button>
          </div>
          {spacingError && (
            <p id={`${fieldId}-error`} className="text-xs text-destructive">
              {spacingError}
            </p>
          )}
        </div>
      )}
      <div className="flex flex-col gap-1" data-testid="same-width">
        <Button type="button" variant="outline" size="sm" className="self-start" disabled={plan.kind === 'none'} aria-describedby={`${fieldId}-width`} onClick={() => commit(sameWidth(nodes, bp, primaryId), 'same-width')}>
          {t('builderInspector.multi.sameWidth')}
        </Button>
        <p id={`${fieldId}-width`} className="text-xs text-muted-foreground">
          {plan.kind === 'none' ? plan.reason : plan.kind === 'columns' ? t('builderInspector.multi.eachColumn', { width: String(plan.widths[0]) }) : t('builderInspector.multi.allWidth', { width: plan.width })}
        </p>
      </div>
    </section>
  )
}
