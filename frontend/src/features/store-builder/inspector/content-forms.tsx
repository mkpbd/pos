/*
 * Content tab forms of the builder's own node types: heading, text, image, button, divider,
 * spacer, section, column and inner row. Wrapped homepage sections use WrappedSectionForm.
 */

import { ArrowUpLeftIcon, PlusIcon, Trash2Icon } from 'lucide-react'
import { BUILDER_LIMITS } from '@/storefront/builder/registry'
import { FormField } from '@/components/common/form-field'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import type { AdminMessageKey } from '@/i18n/types'
import { useT } from '@/i18n/use-i18n'
import { cn } from '@/lib/utils'
import type { ButtonElement, Column, DividerElement, DocumentContext, HeadingElement, ImageElement, InnerRowElement, Section, SpacerElement, Style, TextElement } from '@/storefront/builder/types'
import type { MediaRef } from '@/storefront/types'
import { ColorControl, Segmented, type PaletteColor } from '../controls'
import { usePhoneStacks } from '../phone-stacks'
import { SectionShapeControl } from './b6-style'
import { TextEffectForm } from './b18-text-effect-form'
import { textEffectBanglaFields } from './b18-text-effect'
import { useAppDesign } from '../app-design-context'
import { FieldError, ImageChooser, LinkField, NodeBangla, type Errors } from './fields'
import { FormGroup, FormGroups } from './inspector-group'
import { COLUMN_PRESETS, currentPreset } from './tree-lookup'
import { DIVIDER_THICKNESS, DIVIDER_WIDTH, TEXT_LIMITS } from './validate'
import type { BuilderNode, ColumnPreset, InspectorChangeOptions, InspectorCommand } from './types'
import { RichTextEditor } from './lazy-forms'

export type FormProps<N> = {
  node: N
  onChange: (next: N, opts?: InspectorChangeOptions) => void
  errors: Errors
  /** Bangla is enabled for the store. */
  bangla: boolean
}

function setProps<N extends { id: string; props: object }>(node: N, onChange: FormProps<N>['onChange'], patch: Partial<N['props']>, key?: string, media?: Record<string, MediaRef>) {
  onChange({ ...node, props: { ...node.props, ...patch } }, { ...(key ? { coalesceKey: `${node.id}:${key}` } : {}), ...(media ? { media } : {}) })
}

const counter = (text: string, max: number) => `${text.length}/${max}`

/* ---------------------------------------------------------------------------------------------- */

const LEVELS: { value: number; label: AdminMessageKey }[] = [
  { value: 1, label: 'builderInspector.form.level1' },
  { value: 2, label: 'builderInspector.form.level2' },
  { value: 3, label: 'builderInspector.form.level3' },
  { value: 4, label: 'builderInspector.form.level4' },
  { value: 5, label: 'builderInspector.form.level5' },
  { value: 6, label: 'builderInspector.form.level6' },
]

export function HeadingForm({ node, onChange, errors, bangla }: FormProps<HeadingElement>) {
  const t = useT()
  const app = useAppDesign()
  const p = node.props
  return (
    <FormGroups>
      <FormGroup part="content" errors={errors} errorKeys={['text', 'level']}>
      <FormField label={t('builderInspector.form.headingText')} error={errors.text} hint={counter(p.text, TEXT_LIMITS.heading)}>
        <Textarea rows={2} maxLength={TEXT_LIMITS.heading} value={p.text} onChange={(e) => setProps(node, onChange, { text: e.target.value }, 'text')} />
      </FormField>
      <FormField label={t('builderInspector.form.level')} error={errors.level} hint={t('builderInspector.form.levelHint')}>
        <Select value={String(p.level)} onValueChange={(v) => setProps(node, onChange, { level: Number(v) as HeadingElement['props']['level'] })}>
          <SelectTrigger className="w-full" aria-label={t('builderInspector.form.level')}><SelectValue /></SelectTrigger>
          <SelectContent>{LEVELS.map((l) => <SelectItem key={l.value} value={String(l.value)}>{t(l.label)}</SelectItem>)}</SelectContent>
        </Select>
      </FormField>
      </FormGroup>
      <FormGroup part="link" errors={errors} errorKeys={['link']}>
        <LinkField key={node.id} label={t('builderInspector.form.link')} value={p.link?.url ?? null} onChange={(url) => setProps(node, onChange, { link: url === null ? null : { url } }, 'link')} error={errors.link} hint={t('builderInspector.form.headingLinkHint')} />
      </FormGroup>
      {!app && (
        <FormGroup part="effects" errors={errors} errorKeys={['text_effect']}>
          <TextEffectForm node={node} onChange={onChange} errors={errors} />
        </FormGroup>
      )}
      {bangla && (
        <NodeBangla
          fields={[{ name: 'text', label: t('builderInspector.form.headingText'), base: p.text, max: TEXT_LIMITS.heading }, ...textEffectBanglaFields(p.text_effect)]}
          translations={node.translations}
          errors={errors}
          onChange={(translations) => onChange({ ...node, translations }, { coalesceKey: `${node.id}:bn` })}
        />
      )}
    </FormGroups>
  )
}

export function TextForm({ node, onChange, errors, bangla }: FormProps<TextElement>) {
  const t = useT()
  const app = useAppDesign()
  const id = `text-${node.id}`
  return (
    <FormGroups>
      <FormGroup part="content" errors={errors} errorKeys={['html']}>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={id}>{t('builderInspector.form.text')}</Label>
        <RichTextEditor key={node.id} id={id} label={t('builderInspector.form.text')} value={node.props.html} invalid={!!errors.html} onChange={(html) => setProps(node, onChange, { html }, 'html')} />
        <FieldError message={errors.html} />
      </div>
      </FormGroup>
      {!app && (
        <FormGroup part="effects" errors={errors} errorKeys={['text_effect']}>
          <TextEffectForm node={node} onChange={onChange} errors={errors} />
        </FormGroup>
      )}
      {bangla && (
        <NodeBangla
          fields={[{ name: 'html', label: t('builderInspector.form.text'), base: node.props.html, kind: 'rich' }, ...textEffectBanglaFields(node.props.text_effect)]}
          translations={node.translations}
          errors={errors}
          onChange={(translations) => onChange({ ...node, translations }, { coalesceKey: `${node.id}:bn` })}
        />
      )}
    </FormGroups>
  )
}

const ASPECTS: { value: ImageElement['props']['aspect']; label: AdminMessageKey }[] = [
  { value: 'auto', label: 'builderInspector.form.aspect.auto' },
  { value: '1:1', label: 'builderInspector.form.aspect.square' },
  { value: '4:3', label: 'builderInspector.form.aspect.landscape' },
  { value: '3:2', label: 'builderInspector.form.aspect.photo' },
  { value: '16:9', label: 'builderInspector.form.aspect.wide' },
  { value: '3:4', label: 'builderInspector.form.aspect.portrait' },
]

export function ImageForm({ node, onChange, errors, bangla }: FormProps<ImageElement>) {
  const t = useT()
  const p = node.props
  return (
    <FormGroups>
      <FormGroup part="content" errors={errors} errorKeys={['media_id', 'mobile_media_id', 'alt', 'aspect', 'fit']}>
      <div className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">{t('builderInspector.form.image')}</span>
        <ImageChooser
          title={t('builderInspector.form.chooseImage')}
          value={p.media_id}
          error={errors.media_id}
          onChange={(media_id, ref) => setProps(node, onChange, { media_id }, undefined, ref ? { [ref.id]: ref } : undefined)}
        />
      </div>
      {/* RP: an optional picture for phones; removing it drops the key (the server stores none either). */}
      <div className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">{t('builderInspector.form.phoneImage')}</span>
        <span className="text-xs text-muted-foreground">{t('builderInspector.form.phoneImageHint')}</span>
        <ImageChooser
          title={t('builderInspector.form.choosePhoneImage')}
          value={p.mobile_media_id ?? null}
          error={errors.mobile_media_id}
          onChange={(mobile_media_id, ref) => {
            const { mobile_media_id: _drop, ...rest } = p
            onChange({ ...node, props: mobile_media_id ? { ...rest, mobile_media_id } : rest }, ref ? { media: { [ref.id]: ref } } : undefined)
          }}
        />
      </div>
      <FormField label={t('builderInspector.kit.altText')} error={errors.alt} hint={t('builderInspector.form.altHint')}>
        <Input maxLength={TEXT_LIMITS.alt} value={p.alt} onChange={(e) => setProps(node, onChange, { alt: e.target.value }, 'alt')} />
      </FormField>
      <FormField label={t('builderInspector.form.shape')} error={errors.aspect}>
        <Select value={p.aspect} onValueChange={(v) => setProps(node, onChange, { aspect: v as ImageElement['props']['aspect'] })}>
          <SelectTrigger className="w-full" aria-label={t('builderInspector.form.shape')}><SelectValue /></SelectTrigger>
          <SelectContent>{ASPECTS.map((a) => <SelectItem key={a.value} value={a.value}>{t(a.label)}</SelectItem>)}</SelectContent>
        </Select>
      </FormField>
      {p.aspect !== 'auto' && (
        <FormField label={t('builderInspector.form.fit')} error={errors.fit}>
          <Select value={p.fit} onValueChange={(v) => setProps(node, onChange, { fit: v as ImageElement['props']['fit'] })}>
            <SelectTrigger className="w-full" aria-label={t('builderInspector.form.fit')}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="cover">{t('builderInspector.form.fit.cover')}</SelectItem>
              <SelectItem value="contain">{t('builderInspector.form.fit.contain')}</SelectItem>
            </SelectContent>
          </Select>
        </FormField>
      )}
      </FormGroup>
      <FormGroup part="link" errors={errors} errorKeys={['link']}>
        <LinkField key={node.id} label={t('builderInspector.form.link')} value={p.link?.url ?? null} onChange={(url) => setProps(node, onChange, { link: url === null ? null : { url } }, 'link')} error={errors.link} hint={t('builderInspector.form.imageLinkHint')} />
      </FormGroup>
      {bangla && (
        <NodeBangla
          fields={[{ name: 'alt', label: t('builderInspector.kit.altText'), base: p.alt, max: TEXT_LIMITS.alt }]}
          translations={node.translations}
          errors={errors}
          onChange={(translations) => onChange({ ...node, translations }, { coalesceKey: `${node.id}:bn` })}
        />
      )}
    </FormGroups>
  )
}

export function ButtonForm({ node, onChange, errors, bangla, context }: FormProps<ButtonElement> & { context?: DocumentContext }) {
  const t = useT()
  const p = node.props
  // B8b: inside a popup a button may close it instead (`action: 'dismiss'`; absent = open the link, which stays stored).
  const dismiss = p.action === 'dismiss'
  const setAction = (action: 'link' | 'dismiss') => {
    const { action: _drop, ...rest } = p
    onChange({ ...node, props: action === 'dismiss' ? { ...rest, action: 'dismiss' } : rest })
  }
  return (
    <FormGroups>
      <FormGroup part="content" errors={errors} errorKeys={['label', 'action', 'variant', 'size']}>
      <FormField label={t('builderInspector.form.buttonText')} error={errors.label} hint={counter(p.label, TEXT_LIMITS.buttonLabel)}>
        <Input maxLength={TEXT_LIMITS.buttonLabel} value={p.label} onChange={(e) => setProps(node, onChange, { label: e.target.value }, 'label')} />
      </FormField>
      {(context === 'popup' || dismiss) && (
        <FormField label={t('builderInspector.form.whenClicked')} error={errors.action} hint={dismiss ? t('builderInspector.form.dismissHint') : undefined}>
          <Select value={dismiss ? 'dismiss' : 'link'} onValueChange={(v) => setAction(v as 'link' | 'dismiss')}>
            <SelectTrigger className="w-full" aria-label={t('builderInspector.form.whenClicked')}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="link">{t('builderInspector.form.openPage')}</SelectItem>
              <SelectItem value="dismiss">{t('builderInspector.form.closePopup')}</SelectItem>
            </SelectContent>
          </Select>
        </FormField>
      )}
      <FormField label={t('builderInspector.form.look')} error={errors.variant}>
        <Select value={p.variant} onValueChange={(v) => setProps(node, onChange, { variant: v as ButtonElement['props']['variant'] })}>
          <SelectTrigger className="w-full" aria-label={t('builderInspector.form.look')}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="primary">{t('builderInspector.form.look.primary')}</SelectItem>
            <SelectItem value="accent">{t('builderInspector.form.look.accent')}</SelectItem>
            <SelectItem value="outline">{t('builderInspector.form.look.outline')}</SelectItem>
            <SelectItem value="link">{t('builderInspector.form.look.link')}</SelectItem>
          </SelectContent>
        </Select>
      </FormField>
      <FormField label={t('builderInspector.group.size')} error={errors.size}>
        <Select value={p.size} onValueChange={(v) => setProps(node, onChange, { size: v as ButtonElement['props']['size'] })}>
          <SelectTrigger className="w-full" aria-label={t('builderInspector.group.size')}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="sm">{t('builderInspector.form.small')}</SelectItem>
            <SelectItem value="md">{t('builderInspector.form.medium')}</SelectItem>
            <SelectItem value="lg">{t('builderInspector.form.large')}</SelectItem>
          </SelectContent>
        </Select>
      </FormField>
      <div className="flex items-center gap-2">
        <Switch id={`full-${node.id}`} checked={p.full_width} onCheckedChange={(full_width) => setProps(node, onChange, { full_width })} />
        <Label htmlFor={`full-${node.id}`}>{t('builderInspector.form.fullWidth')}</Label>
      </div>
      </FormGroup>
      {!dismiss && (
        <FormGroup part="link" errors={errors} errorKeys={['link']}>
          <LinkField key={node.id} required label={t('builderInspector.form.opens')} value={p.link?.url ?? ''} onChange={(url) => setProps(node, onChange, { link: { url: url ?? '' } }, 'link')} error={errors.link} />
        </FormGroup>
      )}
      {bangla && (
        <NodeBangla
          fields={[{ name: 'label', label: t('builderInspector.form.buttonText'), base: p.label, max: TEXT_LIMITS.buttonLabel }]}
          translations={node.translations}
          errors={errors}
          onChange={(translations) => onChange({ ...node, translations }, { coalesceKey: `${node.id}:bn` })}
        />
      )}
    </FormGroups>
  )
}

const range = (min: number, max: number, step = 1) => Array.from({ length: Math.floor((max - min) / step) + 1 }, (_, i) => min + i * step)

export function DividerForm({ node, onChange, errors, theme }: FormProps<DividerElement> & { theme?: { colors?: Record<string, string>; palette?: readonly PaletteColor[] } }) {
  const t = useT()
  const p = node.props
  const widths = [...new Set([...range(DIVIDER_WIDTH.min, DIVIDER_WIDTH.max, 10), p.width])].filter((n) => Number.isInteger(n)).sort((a, b) => a - b)
  return (
    <div className="flex flex-col gap-4">
      <FormField label={t('builderInspector.border.style')} error={errors.line}>
        <Select value={p.line} onValueChange={(v) => setProps(node, onChange, { line: v as DividerElement['props']['line'] })}>
          <SelectTrigger className="w-full" aria-label={t('builderInspector.border.style')}><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="solid">{t('builderInspector.form.line.solid')}</SelectItem>
            <SelectItem value="dashed">{t('builderInspector.form.line.dashed')}</SelectItem>
            <SelectItem value="dotted">{t('builderInspector.form.line.dotted')}</SelectItem>
          </SelectContent>
        </Select>
      </FormField>
      <FormField label={t('builderInspector.form.thickness')} error={errors.thickness}>
        <Select value={String(p.thickness)} onValueChange={(v) => setProps(node, onChange, { thickness: Number(v) })}>
          <SelectTrigger className="w-full" aria-label={t('builderInspector.form.thickness')}><SelectValue /></SelectTrigger>
          <SelectContent>{range(DIVIDER_THICKNESS.min, DIVIDER_THICKNESS.max).map((n) => <SelectItem key={n} value={String(n)}>{n} px</SelectItem>)}</SelectContent>
        </Select>
      </FormField>
      <FormField label={t('builderInspector.size.width')} error={errors.width}>
        <Select value={String(p.width)} onValueChange={(v) => setProps(node, onChange, { width: Number(v) })}>
          <SelectTrigger className="w-full" aria-label={t('builderInspector.size.width')}><SelectValue /></SelectTrigger>
          <SelectContent>{widths.map((n) => <SelectItem key={n} value={String(n)}>{n} %</SelectItem>)}</SelectContent>
        </Select>
      </FormField>
      {p.width < 100 && (
        <FormField label={t('builderInspector.type.align')} error={errors.align}>
          <Select value={p.align} onValueChange={(v) => setProps(node, onChange, { align: v as DividerElement['props']['align'] })}>
            <SelectTrigger className="w-full" aria-label={t('builderInspector.type.align')}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="left">{t('builderInspector.layout.left')}</SelectItem>
              <SelectItem value="center">{t('builderInspector.layout.centre')}</SelectItem>
              <SelectItem value="right">{t('builderInspector.layout.right')}</SelectItem>
            </SelectContent>
          </Select>
        </FormField>
      )}
      {/* B22a: the full colour control (theme colours, palette, HEX, opacity), like the other colour fields. */}
      <div className="flex flex-col gap-1">
        <ColorControl
          label={t('builderInspector.group.color')}
          value={p.color}
          onChange={(color) => color !== null && setProps(node, onChange, { color }, 'color')}
          themeColors={theme?.colors}
          palette={theme?.palette}
          allowTokens
          allowAlpha
        />
        <FieldError message={errors.color} />
      </div>
    </div>
  )
}

/** Spacer heights; the only style value B2 writes (`style.base.size.height`). */
const SPACER_HEIGHTS = [
  { value: '16px', label: 'builderInspector.form.spacer.small' },
  { value: '32px', label: 'builderInspector.form.spacer.medium' },
  { value: '64px', label: 'builderInspector.form.spacer.large' },
  { value: '96px', label: 'builderInspector.form.spacer.extraLarge' },
] as const
const STANDARD = 'standard'

export function SpacerForm({ node, onChange }: FormProps<SpacerElement>) {
  const t = useT()
  const height = node.style.base?.size?.height
  const known = SPACER_HEIGHTS.some((h) => h.value === height)
  const setHeight = (value: string) => {
    const base: Style = { ...node.style.base }
    const size = { ...base.size }
    if (value === STANDARD) delete size.height
    else size.height = value
    if (Object.keys(size).length > 0) base.size = size
    else delete base.size
    const style = { ...node.style }
    if (Object.keys(base).length > 0) style.base = base
    else delete style.base
    onChange({ ...node, style })
  }
  return (
    <FormField label={t('builderInspector.size.height')} hint={t('builderInspector.form.spacer.hint')}>
      <Select value={height === undefined ? STANDARD : height} onValueChange={setHeight}>
        <SelectTrigger className="w-full" aria-label={t('builderInspector.size.height')}><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value={STANDARD}>{t('builderInspector.form.spacer.standard')}</SelectItem>
          {SPACER_HEIGHTS.map((h) => <SelectItem key={h.value} value={h.value}>{t(h.label)}</SelectItem>)}
          {height !== undefined && !known && <SelectItem value={height}>{t('builderInspector.form.spacer.custom', { height })}</SelectItem>}
        </SelectContent>
      </Select>
    </FormField>
  )
}

/* ---------------------------------------------------------------------------------------------- */

/** Buttons for the column presets of a section or inner row; applied by the editor's tree op. */
export function ColumnPresetPicker({ nodeId, columns, onCommand, label }: { nodeId: string; columns: { width: { base: number } }[]; onCommand: (cmd: InspectorCommand) => void; label?: string }) {
  const t = useT()
  const current = currentPreset(columns)
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1.5 text-sm font-medium">{label ?? t('builderInspector.form.columns')}</legend>
      <div className="grid grid-cols-4 gap-2" role="group" aria-label={t('builderInspector.form.columnLayouts')}>
        {COLUMN_PRESETS.map(({ preset, label: nameKey, widths }) => {
          const name = t(nameKey)
          return (
            <button
              key={preset}
              type="button"
              title={name}
              aria-label={name}
              aria-pressed={current === preset}
              onClick={() => current !== preset && onCommand({ type: 'set-column-preset', nodeId, preset: preset as ColumnPreset })}
              className={cn(
                'flex h-8 items-stretch gap-0.5 rounded-lg border border-input p-1 outline-none hover:bg-muted focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50',
                current === preset && 'border-foreground/50 bg-muted',
              )}
            >
              {widths.map((w, i) => <span key={i} className={cn('rounded-sm', current === preset ? 'bg-foreground/70' : 'bg-muted-foreground/40')} style={{ flexGrow: w }} />)}
            </button>
          )
        })}
      </div>
      <p className="text-xs text-muted-foreground">
        {t(current ? 'builderInspector.form.columnCount' : 'builderInspector.form.customLayout', { count: columns.length })}{t('builderInspector.form.columnsNote')}
      </p>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="self-start"
        disabled={columns.length >= BUILDER_LIMITS.columnsPerRow}
        title={columns.length >= BUILDER_LIMITS.columnsPerRow ? t('builderInspector.form.columnsFull', { max: BUILDER_LIMITS.columnsPerRow }) : undefined}
        onClick={() => onCommand({ type: 'add-column', rowId: nodeId })}
      >
        <PlusIcon data-icon="inline-start" /> {t('builderInspector.form.addColumn')}
      </Button>
    </fieldset>
  )
}

const LAYOUTS: { value: Section['props']['layout']; label: AdminMessageKey; hint: AdminMessageKey }[] = [
  { value: 'boxed', label: 'builderInspector.form.layout.boxed', hint: 'builderInspector.form.layout.boxedHint' },
  { value: 'full', label: 'builderInspector.form.layout.full', hint: 'builderInspector.form.layout.fullHint' },
  { value: 'full-bleed', label: 'builderInspector.form.layout.bleed', hint: 'builderInspector.form.layout.bleedHint' },
]

export function SectionForm({ node, onChange, errors, onCommand, theme, context = 'page', otherSticky = false }: FormProps<Section> & {
  onCommand: (cmd: InspectorCommand) => void
  theme?: { colors?: Record<string, string>; palette?: readonly PaletteColor[] }
  context?: DocumentContext
  /** B6: another section of the document sticks already (at most one may). */
  otherSticky?: boolean
}) {
  const t = useT()
  // U1: an admin page has no page width of its own and no shapes at its sections' edges.
  const app = useAppDesign()
  const layout = LAYOUTS.find((l) => l.value === node.props.layout)
  const sticky = node.props.sticky === true
  // B6: sticky and the shapes are written only when set; turning them off removes the key.
  const setOptional = <K extends 'sticky' | 'shape_top' | 'shape_bottom'>(key: K, value: Section['props'][K] | null | false, coalesce?: string) => {
    const props = { ...node.props }
    if (value === null || value === false || value === undefined) delete props[key]
    else props[key] = value
    onChange({ ...node, props }, coalesce ? { coalesceKey: `${node.id}:${coalesce}` } : undefined)
  }
  const canStick = context === 'page' || context === 'cms' || context === 'zone'
  return (
    <FormGroups>
      <FormGroup part="content" errors={errors} errorKeys={['layout', 'columns', 'sticky']}>
      {!app && (
        <FormField label={t('builderInspector.size.width')} error={errors.layout} hint={layout ? t(layout.hint) : undefined}>
          <Select value={node.props.layout} onValueChange={(v) => setProps(node, onChange, { layout: v as Section['props']['layout'] })}>
            <SelectTrigger className="w-full" aria-label={t('builderInspector.size.width')}><SelectValue /></SelectTrigger>
            <SelectContent>{LAYOUTS.map((l) => <SelectItem key={l.value} value={l.value}>{t(l.label)}</SelectItem>)}</SelectContent>
          </Select>
        </FormField>
      )}
      <ColumnPresetPicker nodeId={node.id} columns={node.columns} onCommand={onCommand} />
      <FieldError message={errors.columns} />
      {canStick && (
        <div className="flex flex-col gap-1" data-testid="section-sticky">
          <div className="flex items-center gap-2">
            <Switch id={`sticky-${node.id}`} checked={sticky} disabled={!sticky && otherSticky} onCheckedChange={(on) => setOptional('sticky', on)} />
            <Label htmlFor={`sticky-${node.id}`}>{t('builderInspector.form.sticky')}</Label>
          </div>
          <p className="pl-11 text-xs text-muted-foreground">
            {t(!sticky && otherSticky ? 'builderInspector.form.stickyTaken' : 'builderInspector.form.stickyHint')}
          </p>
          <FieldError message={errors.sticky} />
        </div>
      )}
      </FormGroup>
      {!app && (
        <FormGroup part="effects" errors={errors} errorKeys={['shape_top', 'shape_bottom']}>
          <SectionShapeControl edge="top" value={node.props.shape_top ?? null} error={errors.shape_top} themeColors={theme?.colors} palette={theme?.palette} onChange={(shape, coalesce) => setOptional('shape_top', shape, coalesce)} />
          <SectionShapeControl edge="bottom" value={node.props.shape_bottom ?? null} error={errors.shape_bottom} themeColors={theme?.colors} palette={theme?.palette} onChange={(shape, coalesce) => setOptional('shape_bottom', shape, coalesce)} />
        </FormGroup>
      )}
    </FormGroups>
  )
}

export function InnerRowForm({ node, errors, onCommand }: FormProps<InnerRowElement> & { onCommand: (cmd: InspectorCommand) => void }) {
  const t = useT()
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">{t('builderInspector.form.innerRow')}</p>
      <ColumnPresetPicker nodeId={node.id} columns={node.columns} onCommand={onCommand} label={t('builderInspector.form.columnsInRow')} />
      <FieldError message={errors.columns} />
    </div>
  )
}

const pct = (n: number | undefined) => (n === undefined ? undefined : `${Number.isInteger(n) ? n : n.toFixed(2).replace(/0+$/, '')} %`)

/** A column's elements one under another or side by side (desktop's choice, which tablets and phones follow unless set there). */
export function withColumnDirection(node: Column, direction: 'column' | 'row'): Column {
  const layout: NonNullable<Style['layout']> = { ...node.style.base?.layout }
  delete layout.direction
  if (direction === 'row') layout.direction = 'row'
  const base: Style = { ...node.style.base }
  if (Object.keys(layout).length > 0) base.layout = layout
  else delete base.layout
  return { ...node, style: { ...node.style, base } }
}

export function ColumnInfo({ node, parent, onCommand, onChange }: { node: Column; parent: BuilderNode | null; onCommand: (cmd: InspectorCommand) => void; onChange?: (next: BuilderNode) => void }) {
  const t = useT()
  const desktop = pct(node.width.base) ?? '100 %'
  const laptop = pct(node.width.laptop)
  const tablet = pct(node.width.tablet) ?? (laptop ? t('builderInspector.form.asLaptop', { width: laptop }) : t('builderInspector.form.asDesktop', { width: desktop }))
  // RP: phones stack a column without a phone width (the header's phone layout keeps the tablet width).
  const phoneStacks = usePhoneStacks()
  const mobile = pct(node.width.mobile) ?? (phoneStacks ? t('builderInspector.form.phoneAuto', { width: '100 %' }) : t('builderInspector.form.asTablet', { width: pct(node.width.tablet) ?? laptop ?? desktop }))
  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">{t('builderInspector.form.columnInfo')}</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm" aria-label={t('builderInspector.form.columnWidths')}>
        <dt className="text-muted-foreground">{t('builderInspector.device.desktop')}</dt>
        <dd>{desktop}</dd>
        {laptop && (
          <>
            <dt className="text-muted-foreground">{t('builderInspector.device.laptop')}</dt>
            <dd>{laptop}</dd>
          </>
        )}
        <dt className="text-muted-foreground">{t('builderInspector.device.tablet')}</dt>
        <dd>{tablet}</dd>
        <dt className="text-muted-foreground">{t('builderInspector.device.mobile')}</dt>
        <dd>{mobile}</dd>
      </dl>
      <p className="text-sm text-muted-foreground">{node.elements.length === 0 ? t('builderInspector.form.columnEmpty') : t('builderInspector.form.elementCount', { count: node.elements.length })}</p>
      {onChange && (
        <Segmented
          label={t('builderInspector.layout.direction')}
          tooltip={t('builderInspector.layout.directionTip')}
          value={node.style.base?.layout?.direction ?? 'column'}
          options={[
            { value: 'column', label: t('builderInspector.layout.stacked') },
            { value: 'row', label: t('builderInspector.layout.sideBySide') },
          ]}
          onChange={(direction) => onChange(withColumnDirection(node, direction))}
        />
      )}
      {parent && (
        <Button type="button" variant="outline" size="sm" className="self-start" onClick={() => onCommand({ type: 'select', nodeId: parent.id })}>
          <ArrowUpLeftIcon data-icon="inline-start" /> {t(parent.type === 'section' ? 'builderInspector.selectParent.section' : 'builderInspector.selectParent.innerRow')}
        </Button>
      )}
      {parent && 'columns' in parent && (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={parent.columns.length >= BUILDER_LIMITS.columnsPerRow}
            title={parent.columns.length >= BUILDER_LIMITS.columnsPerRow ? t('builderInspector.form.columnsFull', { max: BUILDER_LIMITS.columnsPerRow }) : undefined}
            onClick={() => onCommand({ type: 'add-column', rowId: parent.id, afterId: node.id })}
          >
            <PlusIcon data-icon="inline-start" /> {t('builderInspector.form.addColumnAfter')}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="text-destructive"
            disabled={parent.columns.length <= 1}
            title={parent.columns.length <= 1 ? t('builderInspector.form.lastColumn') : undefined}
            onClick={() => onCommand({ type: 'delete-column', columnId: node.id })}
          >
            <Trash2Icon data-icon="inline-start" /> {t('builderInspector.form.deleteColumn')}
          </Button>
        </div>
      )}
    </div>
  )
}
