/*
 * The Animation group (B9, rebuilt in B18 "Motion studio", contract §3): the entrance as a grid of
 * tiles with tiny previews, the movement style (easing chips with a drawing of the curve), duration
 * and delay, for sections and inner rows the elements inside one after another, first time only or
 * every time, for elements an attention loop (tiles; "Keep looping" with the note that shoppers get
 * a pause button), ▶ Play, the hover effect (tiles that show the effect when pointed at) and, for
 * sections, the background picture parallax. Every value is the desktop (`base`) value and applies
 * on every device.
 */

import { useId } from 'react'
import { ChartGanttIcon, PlayIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { translate, useT } from '@/i18n/use-i18n'
import type { BackgroundParallax, HoverEffect, HoverStyle, Motion, MotionEntrance, MotionLoop } from '@/storefront/builder/types'
import { B18_ENUMS, B6_ENUMS, B6_LIMITS, B9_DEFAULTS, B9_ENUMS, B9_LIMITS } from '@/storefront/builder/validate'
import { Segmented, SliderControl } from '../controls'
import { HOVER_HINTS, translatedLabels } from './b18-motion'
import { EasingChips, EntrancePreview, HoverPreview, LoopPreview, TileGroup } from './b18-motion-tiles'
import { canHover, canLoop, canStagger, ENTRANCE_LABELS, HOVER_LABELS, LOOP_LABELS, motionPlays, motionState, PARALLAX_LABELS, REPEAT_LABELS, toHover, toMotion, type MotionState } from './b9-motion'

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`
/** 150 → "0.15 s", 0 → "Off". */
const fineSeconds = (ms: number) => (ms === 0 ? translate('builderForms.b9.off') : `${Number((ms / 1000).toFixed(2))} s`)

/** Short tile names (the full label is the tooltip). */
const SHORT_LOOP: Record<MotionLoop, string> = translatedLabels('builderForms.b9.shortLoop', ['none', 'pulse', 'float', 'shake', 'glow', 'wiggle', 'heartbeat', 'breathe', 'shine', 'spin-slow'])
const SHORT_ENTRANCE: Partial<Record<MotionEntrance, string>> = translatedLabels('builderForms.b9.shortEntrance', ['slide-left', 'slide-right', 'flip-left', 'mask-left', 'scale-down'])
const SHORT_HOVER: Partial<Record<HoverEffect, string>> = translatedLabels('builderForms.b9.shortHover', ['underline', 'tilt-3d', 'zoom-image', 'lift-shadow'])

function ToggleRow({ label, checked, hint, onChange }: { label: string; checked: boolean; hint: string; onChange: (value: boolean) => void }) {
  const id = useId()
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        <Switch id={id} checked={checked} onCheckedChange={onChange} aria-describedby={`${id}-hint`} />
        <label htmlFor={id} className="text-sm">{label}</label>
      </div>
      <p id={`${id}-hint`} className="text-xs text-muted-foreground">{hint}</p>
    </div>
  )
}

export type ParallaxSetting = {
  value: BackgroundParallax | undefined
  available: boolean
  onChange: (value: BackgroundParallax | undefined) => void
  /** B19: a note when the section's background moves while scrolling (choosing a parallax turns that off). */
  replacedBy?: string
}

/**
 * `value` undefined = nothing moves; a change that leaves nothing moving removes the group.
 * `onPreview` plays the entrance, the sequence and the loop on the canvas (▶ Play).
 */
export function MotionControl({ nodeType = 'heading', value, onChange, onPreview, onTimeline, hover, onHover, parallax, simple = false }: {
  nodeType?: string
  value: Motion | undefined
  onChange: (value: Motion | undefined) => void
  onPreview?: () => void
  /** B18: opens the Motion timeline (sections and inner rows). */
  onTimeline?: () => void
  hover?: HoverStyle
  onHover?: (value: HoverStyle | undefined) => void
  parallax?: ParallaxSetting
  /** B21 Easy mode: only the entrance and attention loop tiles and ▶ Play (no movement style, timing or "Keep looping"). */
  simple?: boolean
}) {
  const t = useT()
  const current = motionState(value)
  const on = current.entrance !== 'none'
  const staggering = canStagger(nodeType) && current.stagger_children > 0
  const update = (patch: Partial<MotionState>) => onChange(toMotion({ ...current, ...patch }))
  const hoverEffect = hover?.effect ?? 'none'
  const hoverDuration = hover?.duration ?? B9_DEFAULTS.hoverDuration
  return (
    <div className="flex flex-col gap-4" data-testid="motion-control">
      <TileGroup
        label={t('builderForms.b9.entrance.label')}
        tooltip={t('builderForms.b9.entrance.tip')}
        value={current.entrance}
        options={B6_ENUMS.motionEntrance.map((e) => ({ value: e, label: SHORT_ENTRANCE[e] ?? ENTRANCE_LABELS[e], title: ENTRANCE_LABELS[e] }))}
        onChange={(entrance) => update({ entrance })}
        testId="entrance-tiles"
        renderTile={(option, state) => <EntrancePreview entrance={option.value} easing={current.easing} duration={on ? current.duration : 600} active={state.active} checked={state.checked} />}
      />
      {!simple && (on || staggering) && <EasingChips value={current.easing} options={B18_ENUMS.motionEasing} onChange={(easing) => update({ easing })} />}
      {!simple && on && (
        <>
          <SliderControl
            label={t('builderForms.b9.duration')}
            value={current.duration}
            min={B6_LIMITS.motionDuration.min}
            max={B6_LIMITS.motionDuration.max}
            step={100}
            format={seconds}
            onChange={(duration) => update({ duration })}
          />
          <SliderControl
            label={t('builderForms.b9.delay')}
            tooltip={t('builderForms.b9.delay.tip')}
            value={current.delay}
            min={B6_LIMITS.motionDelay.min}
            max={B6_LIMITS.motionDelay.max}
            step={100}
            format={seconds}
            onChange={(delay) => update({ delay })}
          />
        </>
      )}
      {!simple && canStagger(nodeType) && (
        <SliderControl
          label={t('builderForms.b9.stagger')}
          tooltip={t('builderForms.b9.stagger.tip')}
          value={current.stagger_children}
          min={B9_LIMITS.staggerChildren.min}
          max={B9_LIMITS.staggerChildren.max}
          step={50}
          format={fineSeconds}
          onChange={(stagger_children) => update({ stagger_children })}
        />
      )}
      {!simple && (on || current.stagger_children > 0) && (
        <Segmented
          label={t('builderForms.b9.repeat.label')}
          tooltip={t('builderForms.b9.repeat.tip')}
          value={current.repeat}
          options={B9_ENUMS.motionRepeat.map((r) => ({ value: r, label: REPEAT_LABELS[r] }))}
          onChange={(repeat) => update({ repeat })}
        />
      )}
      {canLoop(nodeType) && (
        <>
          <TileGroup
            label={t('builderForms.b9.loop.label')}
            tooltip={t('builderForms.b9.loop.tip')}
            value={current.loop}
            options={B9_ENUMS.motionLoop.map((l) => ({ value: l, label: SHORT_LOOP[l], title: LOOP_LABELS[l] }))}
            onChange={(loop) => update({ loop })}
            columns={3}
            testId="loop-tiles"
            renderTile={(option, state) => <LoopPreview loop={option.value} active={state.active} />}
          />
          {!simple && current.loop !== 'none' && (
            <ToggleRow
              label={t('builderForms.b9.loop.forever')}
              checked={current.loop_forever}
              hint={
                current.loop_forever
                  ? t('builderForms.b9.loop.foreverOn')
                  : t('builderForms.b9.loop.foreverOff', { count: B9_LIMITS.loopCycles })
              }
              onChange={(loop_forever) => update({ loop_forever })}
            />
          )}
        </>
      )}
      <div className="flex items-center gap-2">
        <Button type="button" variant="outline" size="sm" disabled={!motionPlays(value) || !onPreview} onClick={onPreview} aria-label={t('builderForms.b9.play.aria')}>
          <PlayIcon data-icon="inline-start" /> {t('builderForms.b9.play')}
        </Button>
        {onTimeline && canStagger(nodeType) && (
          <Button type="button" variant="outline" size="sm" onClick={onTimeline}>
            <ChartGanttIcon data-icon="inline-start" /> {t('builderForms.b9.timeline')}
          </Button>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        {t('builderForms.b9.note')}
      </p>

      {onHover && canHover(nodeType) && (
        <div className="flex flex-col gap-4 border-t pt-4" data-testid="hover-effect-control">
          <TileGroup
            label={t('builderForms.b9.hover.label')}
            tooltip={t('builderForms.b9.hover.tip')}
            value={hoverEffect}
            options={B9_ENUMS.hoverEffect.map((h) => ({ value: h, label: SHORT_HOVER[h] ?? HOVER_LABELS[h], title: HOVER_HINTS[h] ? t('builderForms.b18.easing.title', { label: HOVER_LABELS[h], hint: HOVER_HINTS[h] }) : HOVER_LABELS[h] }))}
            onChange={(effect) => onHover(toHover(effect, hoverDuration))}
            testId="hover-tiles"
            renderTile={(option, state) => <HoverPreview effect={option.value} active={state.active} />}
          />
          {hoverEffect !== 'none' && (
            <>
              <SliderControl
                label={t('builderForms.b9.hover.speed')}
                value={hoverDuration}
                min={B9_LIMITS.hoverDuration.min}
                max={B9_LIMITS.hoverDuration.max}
                step={50}
                format={fineSeconds}
                onChange={(duration) => onHover(toHover(hoverEffect, duration))}
              />
              <p className="text-xs text-muted-foreground">{t('builderForms.b9.hover.note')}</p>
            </>
          )}
        </div>
      )}

      {parallax && (
        <div className="flex flex-col gap-1.5 border-t pt-4" data-testid="parallax-control">
          <Segmented
            label={t('builderForms.b9.parallax.label')}
            tooltip={t('builderForms.b9.parallax.tip')}
            value={parallax.available ? (parallax.value ?? 'none') : 'none'}
            disabled={!parallax.available}
            options={B9_ENUMS.parallax.map((p) => ({ value: p, label: PARALLAX_LABELS[p] }))}
            onChange={(p) => parallax.onChange(p === 'none' ? undefined : p)}
          />
          {!parallax.available && <p className="text-xs text-muted-foreground">{t('builderForms.b9.parallax.unavailable')}</p>}
          {parallax.available && parallax.replacedBy && <p className="text-xs text-muted-foreground" data-testid="parallax-replaced">{parallax.replacedBy}</p>}
        </div>
      )}
    </div>
  )
}
