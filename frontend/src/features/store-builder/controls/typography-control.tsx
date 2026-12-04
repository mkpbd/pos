import type { ReactNode } from 'react'
import { AlignCenterIcon, AlignJustifyIcon, AlignLeftIcon, AlignRightIcon } from 'lucide-react'
import { useT } from '@/i18n/use-i18n'
import type { Typography } from '@/storefront/builder/types'
import { LengthControl } from './length-control'
import { FONT_WEIGHTS } from './model'
import { Segmented, SelectControl, SliderControl } from './primitives'

export type TypographyKey = keyof Typography

const ALL: readonly TypographyKey[] = ['font', 'size', 'weight', 'line_height', 'letter_spacing', 'align', 'transform']

/**
 * Text style: theme font (headings / body), size, weight, line height, letter spacing, alignment
 * and capitals. `value` holds what applies now; each change reports one key (undefined = unset).
 */
export function TypographyControl({ value, onChange, statusFor, fields = ALL }: {
  value: Typography
  onChange: <K extends TypographyKey>(key: K, value: Typography[K] | undefined) => void
  statusFor?: (key: TypographyKey) => ReactNode
  fields?: readonly TypographyKey[]
}) {
  const t = useT()
  const show = (key: TypographyKey) => fields.includes(key)
  return (
    <div className="flex flex-col gap-3" data-control="typography">
      {show('font') && (
        <SelectControl
          label={t('builderTools.type.font')}
          value={value.font}
          placeholder={t('builderTools.type.fontDefault')}
          tooltip={t('builderTools.type.fontHelp')}
          options={[{ value: 'theme:heading', label: t('builderTools.type.headingFont') }, { value: 'theme:body', label: t('builderTools.type.bodyFont') }]}
          onChange={(font) => onChange('font', font)}
          status={statusFor?.('font')}
        />
      )}
      {show('size') && (
        <LengthControl
          label={t('builderTools.type.size')}
          value={value.size}
          units={['px', 'rem', 'em']}
          slider={{ min: 10, max: 96, step: 1 }}
          placeholder={t('builderTools.control.default')}
          onChange={(size) => onChange('size', size)}
          status={statusFor?.('size')}
        />
      )}
      {show('weight') && (
        <SelectControl
          label={t('builderTools.type.weight')}
          value={value.weight === undefined ? undefined : (String(value.weight) as (typeof FONT_WEIGHTS)[number]['value'])}
          placeholder={t('builderTools.control.default')}
          tooltip={t('builderTools.type.weightHelp')}
          options={FONT_WEIGHTS}
          onChange={(weight) => onChange('weight', Number(weight))}
          status={statusFor?.('weight')}
        />
      )}
      {show('line_height') && (
        <SliderControl
          label={t('builderTools.type.lineHeight')}
          value={value.line_height}
          min={0.8}
          max={3}
          step={0.05}
          placeholder={1.5}
          tooltip={t('builderTools.type.lineHeightHelp')}
          format={(n) => `${Math.round(n * 100) / 100}×`}
          onChange={(n) => onChange('line_height', Math.round(n * 100) / 100)}
          status={statusFor?.('line_height')}
        />
      )}
      {show('letter_spacing') && (
        <LengthControl
          label={t('builderTools.type.letterSpacing')}
          value={value.letter_spacing}
          units={['em', 'px']}
          allowNegative
          placeholder={t('builderTools.type.normal')}
          tooltip={t('builderTools.type.letterSpacingHelp')}
          onChange={(spacing) => onChange('letter_spacing', spacing)}
          status={statusFor?.('letter_spacing')}
        />
      )}
      {show('align') && (
        <Segmented
          label={t('builderTools.type.alignment')}
          value={value.align}
          options={[
            { value: 'left', label: t('builderTools.type.alignLeft'), icon: <AlignLeftIcon aria-hidden /> },
            { value: 'center', label: t('builderTools.type.alignCentre'), icon: <AlignCenterIcon aria-hidden /> },
            { value: 'right', label: t('builderTools.type.alignRight'), icon: <AlignRightIcon aria-hidden /> },
            { value: 'justify', label: t('builderTools.type.justify'), icon: <AlignJustifyIcon aria-hidden /> },
          ]}
          onChange={(align) => onChange('align', align)}
          status={statusFor?.('align')}
        />
      )}
      {show('transform') && (
        <Segmented
          label={t('builderTools.type.capitals')}
          value={value.transform}
          options={[
            { value: 'none', label: t('builderTools.type.asTyped'), title: t('builderTools.type.asTyped') },
            { value: 'uppercase', label: 'AA', title: t('builderTools.type.upper') },
            { value: 'lowercase', label: 'aa', title: t('builderTools.type.lower') },
            { value: 'capitalize', label: 'Aa', title: t('builderTools.type.capitalise') },
          ]}
          onChange={(transform) => onChange('transform', transform)}
          status={statusFor?.('transform')}
        />
      )}
    </div>
  )
}
