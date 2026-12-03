import { z } from 'zod'
import { ATTRIBUTE_DISPLAYS, type Attribute, type AttributeInput } from '@/features/catalog/api'
import { SLUG_PATTERN } from '@/features/content/slug'
import { say } from '@/i18n/zod-messages'
import { translate } from '@/i18n/use-i18n'

export const MAX_ATTRIBUTE_VALUES = 100
export const HEX_PATTERN = /^#[0-9a-fA-F]{6}$/

export const attributeFormSchema = z
  .object({
    name: z.string().trim().min(1, say('catalog.required')).max(60, say('catalog.attributes.maxChars', { max: 60 })),
    slug: z.union([z.literal(''), z.string().max(80, say('catalog.attributes.maxChars', { max: 80 })).regex(SLUG_PATTERN, say('catalog.attributes.slugInvalid'))]),
    display: z.enum(ATTRIBUTE_DISPLAYS),
    is_filterable: z.boolean(),
    values: z
      .array(z.object({ id: z.string().optional(), value: z.string().trim().min(1, say('catalog.attributes.valueRequired')).max(60, say('catalog.attributes.maxChars', { max: 60 })), swatch_hex: z.string() }))
      .max(MAX_ATTRIBUTE_VALUES, say('catalog.attributes.maxValues', { max: MAX_ATTRIBUTE_VALUES })),
  })
  .superRefine((form, ctx) => {
    const seen = new Set<string>()
    form.values.forEach((v, i) => {
      const key = v.value.trim().toLowerCase()
      if (key && seen.has(key)) ctx.addIssue({ code: 'custom', path: ['values', i, 'value'], message: translate('catalog.attributes.duplicate') })
      seen.add(key)
      if (form.display === 'swatch' && !HEX_PATTERN.test(v.swatch_hex)) ctx.addIssue({ code: 'custom', path: ['values', i, 'swatch_hex'], message: translate('catalog.attributes.pickColour') })
    })
  })

export type AttributeFormValues = z.infer<typeof attributeFormSchema>

export function toAttributeFormValues(attribute: Attribute | null): AttributeFormValues {
  return {
    name: attribute?.name ?? '',
    slug: attribute?.slug ?? '',
    display: attribute?.display ?? 'button',
    is_filterable: attribute?.is_filterable ?? true,
    values: [...(attribute?.values ?? [])].sort((a, b) => a.sort_order - b.sort_order).map((v) => ({ id: v.id, value: v.value, swatch_hex: v.swatch_hex ?? '' })),
  }
}

/** Swatch colours are only sent for swatch attributes; values keep their order. */
export function toAttributeInput(form: AttributeFormValues): AttributeInput {
  return {
    name: form.name.trim(),
    ...(form.slug ? { slug: form.slug } : {}),
    display: form.display,
    is_filterable: form.is_filterable,
    values: form.values.map((v) => ({
      ...(v.id ? { id: v.id } : {}),
      value: v.value.trim(),
      swatch_hex: form.display === 'swatch' ? v.swatch_hex.toLowerCase() : null,
    })),
  }
}
