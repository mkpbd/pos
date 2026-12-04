/*
 * The Style tab (B3): design controls for the selected node, grouped per node type (the most used
 * groups open, the rest collapsed). Everything edits the breakpoint of the toolbar's device
 * (Desktop = base) and writes the sparse `style.base|tablet|mobile`; each control shows whether
 * its value is set for this device or inherited, with a reset. Every write is checked against the
 * builder's validator first (validate.ts); a value it would drop is refused, never saved.
 */

import { useState, type ReactNode } from 'react'
import { ChevronRightIcon, MonitorIcon, SmartphoneIcon, TabletIcon } from 'lucide-react'
import { Switch } from '@/components/ui/switch'
import type { AdminMessageKey } from '@/i18n/types'
import { useT } from '@/i18n/use-i18n'
import { cn } from '@/lib/utils'
import type { Background, BackgroundFx, BackgroundParallax, BackgroundScroll, BackgroundVideo, Breakpoint, HoverStyle, Column, Device, ResponsiveStyle, ScrollStyle, Section, Shadow, Sides, Typography } from '@/storefront/builder/types'
import type { MediaRef } from '@/storefront/types'
import {
  BackgroundControl,
  BorderControl,
  ColorControl,
  HoverControl,
  LengthControl,
  Segmented,
  ShadowControl,
  SliderControl,
  SpacingBox,
  TypographyControl,
  type Border,
  type BorderKey,
  type Hover,
  type HoverKey,
  type PaletteColor,
  type SpacingBoxName,
  type TypographyKey,
} from '../controls'
import { HelpTip } from '../controls/control-label'
import { BackgroundVideoControl } from './b6-style'
import { MotionControl } from './b9-motion-control'
import { MovingBackgroundControl } from './b20-background-fx'
import { ScrollControl } from './b19-scroll-control'
import { hasBackgroundPicture, withBackgroundScroll, withoutBackgroundScroll } from './b19-scroll'
import { canParallax, canStagger } from './b9-motion'
import { DeviceStatus } from './device-status'
import { GROUP_TIPS, GROUP_TITLES, groupsFor, type GroupId } from './style-groups'
import { BREAKPOINT, CASCADE, DEVICE_KEY, effectiveGroup, getAt, resolveStyleValue, sameJson, styleIsValid, widthAt, writeStyleValue, type Resolved, type StylePath } from './style-model'
import type { BuilderNode, InspectorChangeOptions, InspectorCommand } from './types'
import { useEaseUi } from '../easy/ease-context'
import { EasyDeviceNote, SpacingPresets } from '../easy/easy-controls'
import { easyGroups } from '../easy/ease-store'

export type StyleTheme = { colors?: Record<string, string>; palette?: readonly PaletteColor[] }

const DEVICES: { device: Device; Icon: typeof MonitorIcon }[] = [
  { device: 'desktop', Icon: MonitorIcon },
  { device: 'tablet', Icon: TabletIcon },
  { device: 'mobile', Icon: SmartphoneIcon },
]

const BANNER: Record<Device, AdminMessageKey> = {
  desktop: 'builderInspector.banner.desktop',
  tablet: 'builderInspector.banner.tablet',
  mobile: 'builderInspector.banner.mobile',
}

export function DeviceBanner({ device, onDevice }: { device: Device; onDevice?: (device: Device) => void }) {
  const t = useT()
  const Icon = DEVICES.find((d) => d.device === device)!.Icon
  return (
    <div className="flex flex-col gap-2 rounded-md border border-primary/30 bg-primary/5 p-3" data-testid="style-device-banner">
      <div className="flex items-center gap-2">
        <Icon className="size-4 shrink-0 text-primary" aria-hidden />
        <p className="text-sm font-medium" role="status">{t('builderInspector.banner.styling', { device: t(DEVICE_KEY[device]) })}</p>
        {onDevice && (
          <div className="ml-auto flex gap-0.5" role="group" aria-label={t('builderInspector.banner.deviceGroup')}>
            {DEVICES.map(({ device: d, Icon: DIcon }) => (
              <button
                key={d}
                type="button"
                aria-pressed={d === device}
                aria-label={t('builderInspector.banner.styleFor', { device: t(DEVICE_KEY[d]) })}
                title={t('builderInspector.banner.styleFor', { device: t(DEVICE_KEY[d]) })}
                onClick={() => onDevice(d)}
                className="flex size-6 items-center justify-center rounded text-muted-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-primary aria-pressed:text-primary-foreground [&_svg]:size-3.5"
              >
                <DIcon aria-hidden />
              </button>
            ))}
          </div>
        )}
      </div>
      <p className="text-xs text-muted-foreground">{t(BANNER[device])}</p>
    </div>
  )
}

export function StyleGroup({ id, title, open, setHere, children }: { id: GroupId; title: string; open: boolean; setHere: boolean; children: ReactNode }) {
  const t = useT()
  const [expanded, setExpanded] = useState(open)
  const tipKey = GROUP_TIPS[id]
  const tip = tipKey ? t(tipKey) : undefined
  return (
    <section className="border-b last:border-b-0" data-testid={`style-group-${id}`} aria-label={title}>
      <h3 className="flex items-center gap-1.5">
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
          className="flex flex-1 items-center gap-1.5 py-2.5 text-left text-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ChevronRightIcon className={cn('size-4 shrink-0 text-muted-foreground transition-transform', expanded && 'rotate-90')} aria-hidden />
          {title}
          {setHere && <span role="img" className="size-1.5 rounded-full bg-primary" aria-label={t('builderInspector.style.hasValues')} />}
        </button>
        {tip && <HelpTip label={title} text={tip} />}
      </h3>
      {expanded && <div className="flex flex-col gap-4 pb-4">{children}</div>}
    </section>
  )
}

/* ---------------------------------------------------------------------------------------------- */

type StyleTabProps = {
  node: BuilderNode
  device: Device
  onChange: (next: BuilderNode, opts?: InspectorChangeOptions) => void
  onCommand: (cmd: InspectorCommand) => void
  theme?: StyleTheme
}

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
  motion: [['motion'], ['hover'], ['background', 'parallax']],
  scroll: [['scroll']],
  'background-video': [['background', 'video']],
}

export function StyleTab({ node, device, onChange, onCommand, theme }: StyleTabProps) {
  // B21: Easy mode styles every device at once (no per-device values) with fewer, simpler controls.
  const t = useT()
  const { easy } = useEaseUi()
  const bp: Breakpoint = easy ? 'base' : BREAKPOINT[device]
  const style: ResponsiveStyle = node.style ?? {}
  const [refused, setRefused] = useState<string | null>(null)
  const themeColors = theme?.colors
  const palette = theme?.palette

  /** Writes several paths at once (one undo step), after the validator check. */
  const setMany = (entries: [StylePath, unknown][], media?: Record<string, MediaRef>) => {
    let next = style
    for (const [path, value] of entries) next = writeStyleValue(next, bp, path, value)
    if (sameJson(next, style)) return
    if (!styleIsValid(next)) {
      setRefused(t('builderInspector.style.refused'))
      return
    }
    setRefused(null)
    const key = entries.map(([path]) => path.join('.')).join('+')
    onChange({ ...node, style: next } as BuilderNode, { coalesceKey: `${node.id}:style:${bp}:${key}`, ...(media ? { media } : {}) })
  }
  const set = (path: StylePath, value: unknown, media?: Record<string, MediaRef>) => setMany([[path, value]], media)
  /** B6: motion and the background video live on `base` only (the same on every device). */
  const setBase = (path: StylePath, value: unknown, media?: Record<string, MediaRef>) => {
    const next = writeStyleValue(style, 'base', path, value)
    if (sameJson(next, style)) return
    if (!styleIsValid(next)) {
      setRefused(t('builderInspector.style.refused'))
      return
    }
    setRefused(null)
    onChange({ ...node, style: next } as BuilderNode, { coalesceKey: `${node.id}:style:base:${path.join('.')}`, ...(media ? { media } : {}) })
  }
  const baseVideo = style.base?.background?.video
  const baseParallax = style.base?.background?.parallax
  /**
   * Writes the background at this breakpoint, keeping the desktop background video and (B9) the
   * parallax while the background is still a picture (the background controls know neither).
   */
  const setBackground = (bg: Background | undefined, media?: Record<string, MediaRef>) => {
    if (bp !== 'base' || (!baseVideo && !baseParallax)) return set(['background'], bg, media)
    const keep: Partial<Background> = {}
    if (baseVideo) keep.video = baseVideo
    if (baseParallax && bg?.type === 'image') keep.parallax = baseParallax
    if (!bg && !baseVideo) return set(['background'], undefined, media)
    set(['background'], bg ? { ...bg, ...keep } : { type: 'none', ...keep }, media)
  }
  /** B9: the section background picture's scrolling (desktop background, every device). */
  const setParallax = (parallax: BackgroundParallax | undefined) => {
    const current = style.base?.background
    if (!current || current.type !== 'image') return
    if (parallax) {
      // B19: the background scroll motion and the parallax don't go together; the parallax replaces it.
      const section = node as Section
      if (section.type === 'section' && section.props.background_scroll) {
        const next = writeStyleValue(style, 'base', ['background'], { ...current, parallax })
        return onChange({ ...withoutBackgroundScroll(section), style: next }, { coalesceKey: `${node.id}:style:base:background` })
      }
      return setBase(['background'], { ...current, parallax })
    }
    const { parallax: _old, ...rest } = current
    void _old
    setBase(['background'], rest)
  }
  const setVideo = (video: BackgroundVideo | undefined, media?: Record<string, MediaRef>) => {
    const current = style.base?.background
    if (video) return setBase(['background'], { ...(current ?? { type: 'none' }), video }, media)
    if (!current) return
    const { video: _old, ...rest } = current
    void _old
    // A background that only carried the video goes away with it.
    setBase(['background'], rest.type === 'none' && Object.keys(rest).length === 1 ? undefined : rest)
  }
  const get = <T,>(path: StylePath) => resolveStyleValue<T>(style, bp, path)
  const group = <T extends object>(path: StylePath) => effectiveGroup<T & Record<string, unknown>>(style, bp, path) as T

  /** The indicator + reset for a path. */
  const status = (path: StylePath, label: string) => {
    if (easy) return null
    const resolved = get(path)
    // The breakpoint whose value shows through after a reset (the nearest wider one that sets it).
    const after = CASCADE[bp].slice(1).find((b) => getAt(style[b], path) !== undefined) ?? null
    return <DeviceStatus origin={resolved.origin} breakpoint={bp} label={label} inheritsFrom={after} onReset={() => set(path, undefined)} />
  }

  /** Writes only the keys of a group object that differ from what applies now (keeps the style sparse). */
  const setDiff = (path: StylePath, next: Record<string, unknown> | undefined, current: Record<string, unknown>) => {
    const keys = new Set([...Object.keys(current), ...Object.keys(next ?? {})])
    const entries: [StylePath, unknown][] = []
    for (const key of keys) {
      const value = next?.[key]
      if (!sameJson(value, current[key])) entries.push([[...path, key], value])
    }
    if (entries.length > 0) setMany(entries)
  }

  const setHere = (id: GroupId) => GROUP_PATHS[id].some((path) => resolveStyleValue(style, bp, path).origin.kind === 'here')

  const sections: Record<GroupId, () => ReactNode> = {
    background: () => (
      <>
        <BackgroundControl
          value={withoutVideo(get<Background>(['background']).value)}
          onChange={(bg, media) => setBackground(bg, media)}
          themeColors={themeColors}
          palette={palette}
          status={status(['background'], t('builderInspector.group.background'))}
          tooltip={t('builderInspector.style.backgroundTip')}
        />
        {/* B20: sections and inner rows can have a moving background (desktop style = every device). */}
        {(node.type === 'section' || node.type === 'inner_row') && (!easy || style.base?.background_fx !== undefined) && (
          <MovingBackgroundControl value={style.base?.background_fx} onChange={(fx: BackgroundFx | undefined) => setBase(['background_fx'], fx)} themeColors={themeColors} />
        )}
      </>
    ),
    'button-colors': () => {
      const bg = get<Background>(['background']).value
      const hover = group<Hover>(['effects', 'hover'])
      return (
        <>
          <ColorControl
            label={t('builderInspector.style.buttonColour')}
            value={bg?.type === 'color' ? (bg.color ?? null) : null}
            onChange={(c) => set(['background'], c ? { type: 'color', color: c } : undefined)}
            themeColors={themeColors}
            palette={palette}
            allowTokens
            allowAlpha
            allowClear
            placeholder={t('builderInspector.style.fromButtonLook')}
            status={status(['background'], t('builderInspector.style.buttonColour'))}
          />
          <ColorControl
            label={t('builderInspector.style.textColour')}
            value={get<string>(['color']).value ?? null}
            onChange={(c) => set(['color'], c ?? undefined)}
            themeColors={themeColors}
            palette={palette}
            allowTokens
            allowAlpha
            allowClear
            placeholder={t('builderInspector.style.fromButtonLook')}
            contrastWith={bg?.type === 'color' ? bg.color : undefined}
            status={status(['color'], t('builderInspector.style.textColour'))}
          />
          {!easy && <HoverControl
            value={hover}
            parts={['background_color', 'color']}
            onChange={(key, v) => set(['effects', 'hover', key], v)}
            statusFor={(key) => status(['effects', 'hover', key], t(key === 'color' ? 'builderInspector.style.textColourHover' : 'builderInspector.style.backgroundHover'))}
            themeColors={themeColors}
            palette={palette}
          />}
        </>
      )
    },
    color: () => (
      <ColorControl
        label={t('builderInspector.style.textColour')}
        value={get<string>(['color']).value ?? null}
        onChange={(c) => set(['color'], c ?? undefined)}
        themeColors={themeColors}
        palette={palette}
        allowTokens
        allowAlpha
        allowClear
        placeholder={t('builderInspector.style.themeDefault')}
        status={status(['color'], t('builderInspector.style.textColour'))}
      />
    ),
    typography: () => (
      <TypographyControl
        value={group<Typography>(['typography'])}
        onChange={(key: TypographyKey, v: unknown) => set(['typography', key], v)}
        statusFor={(key) => status(['typography', key], t(TYPOGRAPHY_LABELS[key]))}
        fields={easy ? EASY_TYPOGRAPHY : undefined}
      />
    ),
    spacing: () => easy ? (
      <SpacingPresets
        nodeType={node.type}
        value={{ margin: group<Sides>(['spacing', 'margin']), padding: group<Sides>(['spacing', 'padding']) }}
        onChange={(box, sides) => setDiff(['spacing', box], sides, group<Sides>(['spacing', box]))}
      />
    ) : (
      <SpacingBox
        value={{ margin: group<Sides>(['spacing', 'margin']), padding: group<Sides>(['spacing', 'padding']) }}
        onChange={(box: SpacingBoxName, sides) => setDiff(['spacing', box], sides, group<Sides>(['spacing', box]))}
        statusFor={(box) => status(['spacing', box], t(box === 'margin' ? 'builderInspector.style.outerSpace' : 'builderInspector.style.innerSpace'))}
        placeholder="0"
      />
    ),
    size: () => <SizeGroup node={node} bp={bp} device={device} get={get} set={set} status={status} onCommand={onCommand} easy={easy} />,
    layout: () => <LayoutGroup node={node} get={get} set={set} status={status} easy={easy} />,
    border: () => {
      const border = group<Border>(['border'])
      return (
        <BorderControl
          value={{ ...border, radius: group<NonNullable<Border['radius']>>(['border', 'radius']) }}
          parts={node.type === 'image' ? ['radius', 'style', 'width', 'color'] : ['style', 'width', 'color', 'radius']}
          onChange={(key: BorderKey, v: unknown) => {
            if (key === 'radius') setDiff(['border', 'radius'], v as Record<string, unknown> | undefined, group(['border', 'radius']))
            else set(['border', key], v)
          }}
          statusFor={(key) => status(['border', key], t(BORDER_LABELS[key]))}
          themeColors={themeColors}
          palette={palette}
        />
      )
    },
    shadow: () => (
      <ShadowControl label={t('builderInspector.group.shadow')} value={get<Shadow[]>(['effects', 'shadow']).value} onChange={(v) => set(['effects', 'shadow'], v)} themeColors={themeColors} palette={palette} status={status(['effects', 'shadow'], t('builderInspector.group.shadow'))} />
    ),
    effects: () => (
      <>
        {node.type !== 'image' && (
          <ShadowControl label={t('builderInspector.group.shadow')} value={get<Shadow[]>(['effects', 'shadow']).value} onChange={(v) => set(['effects', 'shadow'], v)} themeColors={themeColors} palette={palette} status={status(['effects', 'shadow'], t('builderInspector.group.shadow'))} />
        )}
        <OpacityControl value={get<number>(['effects', 'opacity']).value} onChange={(v) => set(['effects', 'opacity'], v)} status={status(['effects', 'opacity'], t('builderInspector.style.opacity'))} />
      </>
    ),
    'text-effects': () => (
      <>
        <ShadowControl text label={t('builderInspector.style.textShadow')} value={get<Shadow[]>(['effects', 'text_shadow']).value} onChange={(v) => set(['effects', 'text_shadow'], v)} themeColors={themeColors} palette={palette} status={status(['effects', 'text_shadow'], t('builderInspector.style.textShadow'))} />
        <OpacityControl value={get<number>(['effects', 'opacity']).value} onChange={(v) => set(['effects', 'opacity'], v)} status={status(['effects', 'opacity'], t('builderInspector.style.opacity'))} />
        <ColorControl
          label={t('builderInspector.style.textColourHover')}
          value={get<string>(['effects', 'hover', 'color']).value ?? null}
          onChange={(c) => set(['effects', 'hover', 'color'], c ?? undefined)}
          themeColors={themeColors}
          palette={palette}
          allowTokens
          allowAlpha
          allowClear
          placeholder={t('builderInspector.style.noChange')}
          status={status(['effects', 'hover', 'color'], t('builderInspector.style.textColourHover'))}
        />
      </>
    ),
    hover: () => (
      <HoverControl
        value={group<Hover>(['effects', 'hover'])}
        parts={['transform', 'shadow']}
        onChange={(key: HoverKey, v: unknown) => set(['effects', 'hover', key], v)}
        statusFor={(key) => status(['effects', 'hover', key], t(key === 'transform' ? 'builderInspector.style.movementHover' : 'builderInspector.style.shadowHover'))}
        themeColors={themeColors}
        palette={palette}
      />
    ),
    motion: () => (
      <MotionControl
        nodeType={node.type}
        value={style.base?.motion}
        onChange={(motion) => setBase(['motion'], motion)}
        onPreview={() => onCommand({ type: 'preview-motion', nodeId: node.id, scope: canStagger(node.type) ? 'section' : 'node' })}
        onTimeline={easy ? undefined : () => onCommand({ type: 'open-motion-timeline', sectionId: node.id })}
        simple={easy}
        hover={style.base?.hover}
        onHover={easy ? undefined : (hover: HoverStyle | undefined) => setBase(['hover'], hover)}
        parallax={!easy && canParallax(node.type) ? { value: baseParallax, available: style.base?.background?.type === 'image', onChange: setParallax, replacedBy: (node as Section).props.background_scroll ? t('builderInspector.style.parallaxReplaced') : undefined } : undefined}
      />
    ),
    scroll: () => (
      <ScrollControl
        value={style.base?.scroll}
        onChange={(scroll: ScrollStyle | undefined) => setBase(['scroll'], scroll)}
        onPreview={() => onCommand({ type: 'preview-scroll', nodeId: node.id })}
        background={
          node.type === 'section'
            ? {
                value: (node as Section).props.background_scroll ?? 'none',
                available: hasBackgroundPicture(node),
                parallax: !!baseParallax,
                onChange: (value: BackgroundScroll) => onChange(withBackgroundScroll(node as Section, value), { coalesceKey: `${node.id}:background_scroll` }),
              }
            : undefined
        }
      />
    ),
    'background-video': () => (
      <>
        <BackgroundVideoControl value={baseVideo} onChange={setVideo} />
        {bp !== 'base' && <p className="text-xs text-muted-foreground">{t('builderInspector.style.videoEverywhere')}</p>}
      </>
    ),
  }

  const groups = easy ? easyGroups(groupsFor(node), node.type) : groupsFor(node)
  return (
    <div className="flex flex-col gap-3" data-testid="style-tab" data-easy={easy || undefined}>
      {easy ? <EasyDeviceNote style={style} device={device} /> : <DeviceBanner device={device} onDevice={(d) => onCommand({ type: 'set-device', device: d })} />}
      {refused && <p role="alert" className="text-sm text-destructive">{refused}</p>}
      {groups.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('builderInspector.style.none')}</p>
      ) : (
        <div>
          {groups.map((g) => (
            // Re-mounted per node so open/closed resets for each selection.
            <StyleGroup key={`${node.id}:${g.id}`} id={g.id} title={t(GROUP_TITLES[g.id])} open={g.open === true} setHere={setHere(g.id)}>
              {sections[g.id]()}
            </StyleGroup>
          ))}
        </div>
      )}
    </div>
  )
}

/** The background without the B6 video and the B9 parallax (edited in their own groups). */
function withoutVideo(bg: Background | undefined): Background | undefined {
  if (!bg?.video && !bg?.parallax) return bg
  const { video: _video, parallax: _parallax, ...rest } = bg
  void _video
  void _parallax
  return rest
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

/** B21: Easy mode's text controls (no line height, letter spacing or capitals). */
const EASY_TYPOGRAPHY: readonly TypographyKey[] = ['font', 'size', 'weight', 'align']

const BORDER_LABELS: Record<BorderKey, AdminMessageKey> = { width: 'builderInspector.border.width', style: 'builderInspector.border.style', color: 'builderInspector.border.color', radius: 'builderInspector.border.radius' }

export function OpacityControl({ value, onChange, status }: { value: number | undefined; onChange: (v: number) => void; status: ReactNode }) {
  const t = useT()
  return (
    <SliderControl
      label={t('builderInspector.style.opacity')}
      tooltip={t('builderInspector.style.opacityTip')}
      value={value === undefined ? undefined : Math.round(value * 100)}
      placeholder={100}
      min={0}
      max={100}
      step={5}
      format={(n) => `${n} %`}
      onChange={(n) => onChange(Math.round(n) / 100)}
      status={status}
    />
  )
}

/* ---------------------------------------------------------------------------------------------- */

type Getter = <T>(path: StylePath) => Resolved<T>
type Setter = (path: StylePath, value: unknown) => void
type StatusFn = (path: StylePath, label: string) => ReactNode

const SIZE_FIELDS = [
  { key: 'width', label: 'builderInspector.size.width', units: ['%', 'px', 'rem', 'vw'], tooltip: 'builderInspector.size.widthTip' },
  { key: 'max_width', label: 'builderInspector.size.maxWidth', units: ['px', '%', 'rem', 'vw'], tooltip: 'builderInspector.size.maxWidthTip' },
  { key: 'height', label: 'builderInspector.size.height', units: ['px', 'rem', 'vh', '%'], tooltip: 'builderInspector.size.heightTip' },
  { key: 'min_height', label: 'builderInspector.size.minHeight', units: ['px', 'vh', 'rem'], tooltip: 'builderInspector.size.minHeightTip' },
] as const

function SizeGroup({ node, bp, device, get, set, status, onCommand, easy = false }: { node: BuilderNode; bp: Breakpoint; device: Device; get: Getter; set: Setter; status: StatusFn; onCommand: (cmd: InspectorCommand) => void; easy?: boolean }) {
  const t = useT()
  // B21: Easy mode keeps only a button's "Fill the column width" (no size numbers).
  const fields = easy ? [] : node.type === 'spacer' ? SIZE_FIELDS.filter((f) => f.key === 'height') : node.type === 'divider' ? SIZE_FIELDS.filter((f) => f.key === 'width' || f.key === 'max_width') : SIZE_FIELDS
  const widthValue = get<string>(['size', 'width'])
  // B22a: off on a smaller device whose wider one fills the width writes `auto` here (it overrides the inherited 100 %).
  const wider = CASCADE[bp][1]
  const widerFull = wider !== undefined && resolveStyleValue<string>((node as { style?: ResponsiveStyle }).style ?? {}, wider, ['size', 'width']).value === '100%'
  return (
    <>
      {!easy && node.type === 'column' && <ColumnWidthField column={node as Column} bp={bp} device={device} onCommand={onCommand} />}
      {node.type === 'button' && (
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <Switch id={`fill-${node.id}`} checked={widthValue.value === '100%'} onCheckedChange={(on) => set(['size', 'width'], on ? (widerFull ? undefined : '100%') : widerFull ? 'auto' : undefined)} />
            <label htmlFor={`fill-${node.id}`} className="text-sm">{t('builderInspector.size.fill')}</label>
          </div>
          {widerFull && widthValue.origin.kind === 'inherited' && <p className="text-xs text-muted-foreground">{t('builderInspector.size.fillInherited')}</p>}
        </div>
      )}
      {fields.map((f) => (
        <LengthControl
          key={f.key}
          label={t(f.label)}
          tooltip={t(f.tooltip)}
          value={get<string>(['size', f.key]).value}
          units={f.units}
          placeholder={f.key === 'height' && node.type === 'spacer' ? '24' : t('builderInspector.size.auto')}
          slider={f.key === 'height' || f.key === 'min_height' ? { min: 0, max: 800, step: 8 } : undefined}
          onChange={(v) => set(['size', f.key], v)}
          status={status(['size', f.key], t(f.label))}
        />
      ))}
    </>
  )
}

/** A column's width on the device being styled (the keyboard alternative to the canvas's drag handles). */
function ColumnWidthField({ column, bp, device, onCommand }: { column: Column; bp: Breakpoint; device: Device; onCommand: (cmd: InspectorCommand) => void }) {
  const t = useT()
  const resolved = widthAt(column.width, bp)
  const after = CASCADE[bp].slice(1).find((b) => column.width[b] !== undefined) ?? null
  const [text, setText] = useState(String(resolved.value))
  const [seen, setSeen] = useState(resolved.value)
  const [error, setError] = useState<string | null>(null)
  if (seen !== resolved.value) {
    setSeen(resolved.value)
    setText(String(resolved.value))
    setError(null)
  }
  const commit = (raw: string) => {
    const n = Number(raw.replace(',', '.'))
    if (raw.trim() === '' || !Number.isFinite(n) || n < 5 || n > 100) return setError(t('builderInspector.column.range'))
    setError(null)
    if (Math.round(n * 100) / 100 !== resolved.value) onCommand({ type: 'set-column-width', columnId: column.id, device, width: Math.round(n * 100) / 100 })
  }
  const label = t('builderInspector.column.widthOn', { device: t(DEVICE_KEY[device]).toLowerCase() })
  return (
    <div className="flex flex-col gap-1.5" data-testid="column-width-field">
      <div className="flex min-h-6 items-center gap-1.5">
        <label htmlFor={`width-${column.id}`} className="text-sm leading-none font-medium">{label}</label>
        <HelpTip label={label} text={t('builderInspector.column.widthTip')} />
        <span className="ml-auto flex items-center gap-1">
          <DeviceStatus
            origin={bp === 'base' ? { kind: 'default' } : resolved.origin}
            breakpoint={bp}
            label={t('builderInspector.column.width')}
            inheritsFrom={after}
            onReset={() => onCommand({ type: 'set-column-width', columnId: column.id, device, width: null })}
          />
        </span>
      </div>
      <div className="flex items-center gap-2">
        <span className="flex items-center rounded-md border shadow-xs">
          <input
            id={`width-${column.id}`}
            type="text"
            inputMode="decimal"
            value={text}
            aria-invalid={error ? true : undefined}
            onChange={(e) => setText(e.target.value)}
            onBlur={() => commit(text)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commit(text)
              if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                e.preventDefault()
                const next = Math.min(100, Math.max(5, (Number(text) || 0) + (e.key === 'ArrowUp' ? 5 : -5)))
                setText(String(next))
                commit(String(next))
              }
            }}
            className="h-8 w-16 bg-transparent px-2 text-sm tabular-nums outline-none"
          />
          <span className="pr-2 text-sm text-muted-foreground">%</span>
        </span>
        <button
          type="button"
          onClick={() => onCommand({ type: 'set-column-width', columnId: column.id, device, width: 100 })}
          className="h-8 rounded-md border px-2 text-xs outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
        >
          {t('builderInspector.column.fullRow')}
        </button>
      </div>
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  )
}

function LayoutGroup({ node, get, set, status, easy = false }: { node: BuilderNode; get: Getter; set: Setter; status: StatusFn; easy?: boolean }) {
  const t = useT()
  const isColumn = node.type === 'column'
  return (
    <>
      {/* B21: Easy mode keeps the line-up choices, not the gap numbers. */}
      {!easy && <LengthControl
        label={t(isColumn ? 'builderInspector.layout.gapElements' : 'builderInspector.layout.gapColumns')}
        value={get<string>(['layout', 'gap']).value}
        units={['px', 'rem']}
        placeholder={isColumn ? '16' : '24'}
        slider={{ min: 0, max: 96, step: 4 }}
        onChange={(v) => set(['layout', 'gap'], v)}
        status={status(['layout', 'gap'], t(isColumn ? 'builderInspector.layout.gapElements' : 'builderInspector.layout.gapColumns'))}
      />}
      {!easy && !isColumn && (
        <LengthControl
          label={t('builderInspector.layout.rowGap')}
          tooltip={t('builderInspector.layout.rowGapTip')}
          value={get<string>(['layout', 'row_gap']).value}
          units={['px', 'rem']}
          placeholder="24"
          onChange={(v) => set(['layout', 'row_gap'], v)}
          status={status(['layout', 'row_gap'], t('builderInspector.layout.rowGap'))}
        />
      )}
      <Segmented
        label={t(isColumn ? 'builderInspector.layout.alignElements' : 'builderInspector.layout.alignColumns')}
        tooltip={t(isColumn ? 'builderInspector.layout.alignElementsTip' : 'builderInspector.layout.alignColumnsTip')}
        value={get<'start' | 'center' | 'end' | 'stretch'>(['layout', 'align']).value}
        options={
          isColumn
            ? [{ value: 'start', label: t('builderInspector.layout.left') }, { value: 'center', label: t('builderInspector.layout.centre') }, { value: 'end', label: t('builderInspector.layout.right') }, { value: 'stretch', label: t('builderInspector.layout.stretch') }]
            : [{ value: 'start', label: t('builderInspector.layout.top') }, { value: 'center', label: t('builderInspector.layout.middle') }, { value: 'end', label: t('builderInspector.layout.bottom') }, { value: 'stretch', label: t('builderInspector.layout.stretch') }]
        }
        onChange={(v) => set(['layout', 'align'], v)}
        status={status(['layout', 'align'], t(isColumn ? 'builderInspector.layout.alignElements' : 'builderInspector.layout.alignColumns'))}
      />
      <Segmented
        label={t(isColumn ? 'builderInspector.layout.spreadVertical' : 'builderInspector.layout.spreadAcross')}
        tooltip={t(isColumn ? 'builderInspector.layout.spreadVerticalTip' : 'builderInspector.layout.spreadAcrossTip')}
        value={get<'start' | 'center' | 'end' | 'between' | 'around'>(['layout', 'justify']).value}
        options={[
          { value: 'start', label: t('builderInspector.layout.start'), title: t(isColumn ? 'builderInspector.layout.top' : 'builderInspector.layout.left') },
          { value: 'center', label: t('builderInspector.layout.centre'), title: t('builderInspector.layout.centre') },
          { value: 'end', label: t('builderInspector.layout.end'), title: t(isColumn ? 'builderInspector.layout.bottom' : 'builderInspector.layout.right') },
          { value: 'between', label: '↔', title: t('builderInspector.layout.between') },
          { value: 'around', label: '⇹', title: t('builderInspector.layout.around') },
        ]}
        onChange={(v) => set(['layout', 'justify'], v)}
        status={status(['layout', 'justify'], t(isColumn ? 'builderInspector.layout.spreadVertical' : 'builderInspector.layout.spreadAcross'))}
      />
      {!easy && !isColumn && (
        <div className="flex items-center gap-2">
          <Switch id={`wrap-${node.id}`} checked={get<boolean>(['layout', 'wrap']).value ?? true} onCheckedChange={(wrap) => set(['layout', 'wrap'], wrap)} />
          <label htmlFor={`wrap-${node.id}`} className="text-sm">{t('builderInspector.layout.wrap')}</label>
          <span className="ml-auto flex items-center gap-1">{status(['layout', 'wrap'], t('builderInspector.layout.wrapShort'))}</span>
        </div>
      )}
    </>
  )
}
