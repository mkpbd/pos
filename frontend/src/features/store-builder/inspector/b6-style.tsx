/*
 * B6 design controls: the section shape dividers (top / bottom, picked from drawn previews) and
 * the section's background video (YouTube / Vimeo link + poster image). The Animation group is in b9-motion-control.tsx.
 */

import { useId, useState } from 'react'
import { Input } from '@/components/ui/input'
import { useT } from '@/i18n/use-i18n'
import { cn } from '@/lib/utils'
import type { BackgroundVideo, SectionShape, SectionShapeKind } from '@/storefront/builder/types'
import type { MediaRef } from '@/storefront/types'
import { SHAPE_PATHS } from '@/storefront/builder/section-layer-utils'
import { B18_ENUMS, B6_ENUMS, B6_LIMITS, parseVideoUrl } from '@/storefront/builder/validate'
import { ColorControl, ControlLabel, HelpTip, Segmented, SliderControl, type PaletteColor } from '../controls'
import { ImageChooser } from './fields'

/* ----------------------------------------------------------------------------------------------
 * Shape dividers
 * -------------------------------------------------------------------------------------------- */

const SHAPES = B6_ENUMS.shape
type ShapeName = SectionShapeKind


/** A small drawing of the shape as the storefront draws it (SHAPE_PATHS, same flips). */
function ShapePreview({ shape, flip, edge }: { shape: ShapeName | null; flip?: boolean; edge: 'top' | 'bottom' }) {
  return (
    <svg
      viewBox="0 0 1200 120"
      preserveAspectRatio="none"
      aria-hidden
      focusable="false"
      className="h-5 w-full"
      style={shape ? { transform: `scale(${flip ? -1 : 1}, ${edge === 'top' ? -1 : 1})` } : undefined}
    >
      {shape ? <path d={SHAPE_PATHS[shape] ?? SHAPE_PATHS.wave} className="fill-current" /> : <line x1="0" y1="60" x2="1200" y2="60" className="stroke-current" strokeWidth={8} strokeDasharray="40 40" />}
    </svg>
  )
}

/** One shape divider (the top or bottom edge of a section); null = straight edge. */
export function SectionShapeControl({ edge, value, onChange, themeColors, palette, error }: {
  edge: 'top' | 'bottom'
  value: SectionShape | null
  onChange: (value: SectionShape | null, coalesce?: string) => void
  themeColors?: Record<string, string>
  palette?: readonly PaletteColor[]
  error?: string
}) {
  const t = useT()
  const label = edge === 'top' ? t('builderForms.b6.shape.top') : t('builderForms.b6.shape.bottom')
  const options: (ShapeName | null)[] = [null, ...SHAPES]
  return (
    <fieldset className="flex flex-col gap-3" data-testid={`shape-${edge}`}>
      <legend className="mb-1.5 flex items-center gap-1.5 text-sm font-medium">
        {label}
        <HelpTip label={label} text={t('builderForms.b6.shape.help')} />
      </legend>
      <div role="radiogroup" aria-label={t('builderForms.b6.shape.group', { edge: label })} className="grid grid-cols-3 gap-1.5">
        {options.map((shape) => {
          const active = (value?.shape ?? null) === shape
          const name = t(`builderForms.b6.shape.${shape ?? 'none'}`)
          return (
            <button
              key={shape ?? 'none'}
              type="button"
              role="radio"
              aria-checked={active}
              aria-label={name}
              title={name}
              onClick={() => onChange(shape === null ? null : { shape, color: value?.color ?? 'theme:canvas', height: value?.height ?? 48, flip: value?.flip ?? false, ...(value?.animate ? { animate: value.animate } : {}) })}
              className={cn(
                'flex flex-col items-stretch gap-1 rounded-md border p-1.5 text-xs text-muted-foreground outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50',
                active && 'border-primary bg-primary/10 text-primary',
              )}
            >
              <span className="flex h-6 items-center rounded-sm bg-muted/60 px-0.5"><ShapePreview shape={shape} flip={value?.flip} edge={edge} /></span>
              <span className={cn('text-center', active ? 'font-medium text-foreground' : '')}>{name}</span>
            </button>
          )
        })}
      </div>
      {value && (
        <>
          <ColorControl
            label={t('builderForms.b6.shape.colour')}
            value={value.color}
            onChange={(color) => color && onChange({ ...value, color }, `${edge}.color`)}
            themeColors={themeColors}
            palette={palette}
            allowTokens
          />
          <SliderControl
            label={t('builderForms.b6.shape.height')}
            value={value.height}
            min={B6_LIMITS.shapeHeight.min}
            max={B6_LIMITS.shapeHeight.max}
            step={4}
            format={(n) => `${n} px`}
            onChange={(height) => onChange({ ...value, height }, `${edge}.height`)}
          />
          <Segmented
            label={t('builderForms.b4.menu.direction')}
            value={value.flip ? 'flip' : 'normal'}
            options={[
              { value: 'normal', label: t('builderForms.b6.shape.asShown') },
              { value: 'flip', label: t('builderForms.b6.shape.mirrored') },
            ]}
            onChange={(v) => onChange({ ...value, flip: v === 'flip' })}
          />
          <Segmented
            label={t('builderForms.b6.shape.animate')}
            tooltip={t('builderForms.b6.shape.animateTip')}
            value={value.animate ?? 'none'}
            options={B18_ENUMS.shapeAnimate.map((a) => ({ value: a, label: t(`builderForms.b18.shapeAnimate.${a}`) }))}
            onChange={(a) => {
              const { animate: _old, ...rest } = value
              void _old
              onChange(a === 'none' ? rest : { ...rest, animate: a })
            }}
          />
        </>
      )}
      {error && <p className="text-sm text-destructive">{error}</p>}
    </fieldset>
  )
}

/* ----------------------------------------------------------------------------------------------
 * Background video (sections and inner rows, desktop value for every device)
 * -------------------------------------------------------------------------------------------- */

/**
 * A muted, looping YouTube / Vimeo video behind the content. Only a link the storefront accepts is
 * saved; until then the field shows what's wrong. The poster shows first, and alone on phones,
 * with reduced motion and with data saving.
 */
export function BackgroundVideoControl({ value, onChange }: { value: BackgroundVideo | undefined; onChange: (value: BackgroundVideo | undefined, media?: Record<string, MediaRef>) => void }) {
  const t = useT()
  const id = useId()
  const [text, setText] = useState(value?.url ?? '')
  const [seen, setSeen] = useState(value?.url)
  if (seen !== value?.url) {
    setSeen(value?.url)
    setText(value?.url ?? '')
  }
  const parsed = text.trim() === '' ? null : parseVideoUrl(text.trim())
  const invalid = text.trim() !== '' && !parsed
  const setUrl = (url: string) => {
    setText(url)
    const trimmed = url.trim()
    if (trimmed === '') return onChange(undefined)
    const video = parseVideoUrl(trimmed)
    if (video) onChange({ url: trimmed, provider: video.provider, video_id: video.video_id, ...(value?.poster ? { poster: value.poster } : {}) })
  }
  return (
    <div className="flex flex-col gap-3" data-testid="background-video">
      <div className="flex flex-col gap-1.5">
        <ControlLabel label={t('builderForms.b4.video.link')} htmlFor={id} tooltip={t('builderForms.b6.video.tip')} />
        <Input
          id={id}
          inputMode="url"
          spellCheck={false}
          maxLength={500}
          placeholder="https://www.youtube.com/watch?v=…"
          value={text}
          aria-invalid={invalid ? true : undefined}
          onChange={(e) => setUrl(e.target.value)}
        />
        {invalid ? (
          <p className="text-sm text-destructive">{t('builderForms.b6.video.invalid')}</p>
        ) : parsed ? (
          <p className="text-xs text-muted-foreground" role="status">{t('builderForms.b6.video.found', { provider: parsed.provider === 'youtube' ? 'YouTube' : 'Vimeo' })}</p>
        ) : null}
      </div>
      {value && (
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-medium">{t('builderForms.b6.video.poster')}</span>
          <ImageChooser
            title={t('builderForms.b6.video.choosePoster')}
            value={value.poster?.media_id ?? null}
            onChange={(mediaId, ref) => {
              const { poster: _poster, ...rest } = value
              void _poster
              onChange(mediaId ? { ...rest, poster: { media_id: mediaId } } : rest, ref ? { [ref.id]: ref } : undefined)
            }}
          />
          <p className="text-xs text-muted-foreground">{t('builderForms.b6.video.posterNote')}</p>
        </div>
      )}
    </div>
  )
}
