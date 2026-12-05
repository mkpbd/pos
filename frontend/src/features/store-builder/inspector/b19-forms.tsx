/*
 * Content tab forms of the B19 elements: the scroll story (a sticky picture beside 2–6 steps) and
 * the horizontal gallery (pictures or products moving sideways). Steps and pictures are item
 * lists (add / remove / duplicate / drag or keyboard to reorder) with their own Bangla fields
 * (`steps.<id>.heading`, `items.<id>.alt`); products use the product grid's ordered picker. A
 * click on a step or picture on the canvas opens its card here (./item-reveal).
 */

import { useState } from 'react'
import { TriangleAlertIcon } from 'lucide-react'
import { useMediaLookup } from '@/features/media/api'
import { ProductPicker, type PickedItem } from '@/features/online-catalog/components/ordered-picker'
import { useProductNames } from '@/features/products/api'
import { useT } from '@/i18n/use-i18n'
import type { Element, HorizontalGalleryElement, HorizontalGalleryItem, HorizontalGalleryProps, ScrollStoryElement, ScrollStoryStep } from '@/storefront/builder/types'
import { B19_LIMITS, B19_TEXT_LIMITS } from '@/storefront/builder/validate'
import {
  CARD_WIDTHS,
  GALLERY_SOURCES,
  MEDIA_RATIOS,
  MEDIA_SIDES,
  STORY_TRANSITIONS,
  galleryCount,
  newGalleryItem,
  newStep,
  pictureWarning,
  pinIsLong,
  pinWarnLimit,
  stepSummary,
  withItemLink,
  withSource,
  withStepLink,
  withStepLinkLabel,
  withoutTranslation,
} from './b19-model'
import { ImageChooser, LinkField } from './fields'
import { ImageListBangla, ImageListField, ImageThumb, ItemBangla, Note } from './form-kit'
import { itemErrors, limitIn, patch, setList, type ElementFormProps } from './form-model'
import { useItemReveal } from './item-reveal'
import { ItemList } from './item-list'
import { ChoiceField, TextField, ToggleField } from './pickers'
import { FormGroup, FormGroups } from './inspector-group'

export type B19FormProps<N> = ElementFormProps<N> & {
  /** GET /elements `limits` (`horizontal_gallery_pin_warn`). */
  limits?: Record<string, unknown>
}

const limit = (type: string, field: string) => limitIn(B19_TEXT_LIMITS as Record<string, Record<string, number>>, type, field)

/** A gentle "still needed" line in a card (amber, not an error: the page still saves). */
function Warning({ children, testId }: { children: string; testId: string }) {
  return (
    <p className="flex items-start gap-1.5 text-sm text-amber-700 dark:text-amber-400" data-testid={testId}>
      <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>{children}</span>
    </p>
  )
}

/* ----------------------------------------------------------------------------------------------
 * Scroll story
 * -------------------------------------------------------------------------------------------- */

export function ScrollStoryForm(props: B19FormProps<ScrollStoryElement>) {
  const t = useT()
  const { node, onChange, errors } = props
  const p = node.props
  const steps = p.steps
  const reveal = useItemReveal(node.id)
  const { byId } = useMediaLookup(steps.map((s) => s.media_id).filter((id): id is string => !!id))
  const replace = (step: ScrollStoryStep, typing?: string, media?: Parameters<typeof setList>[5]) =>
    setList(node, onChange, 'steps', steps.map((x) => (x.id === step.id ? step : x)), typing ? { typing: `${step.id}.${typing}` } : undefined, media)

  return (
    <FormGroups>
      <FormGroup part="items" errors={errors} errorKeys={['steps']}>
        <ItemList<ScrollStoryStep>
          label={t('builderForms.b6.list.step')}
          noun={t('builderForms.noun.step')}
          items={steps}
          min={B19_LIMITS.scrollStorySteps.min}
          max={B19_LIMITS.scrollStorySteps.max}
          errors={errors}
          errorPrefix="steps"
          reveal={reveal}
          create={(id) => newStep(id, steps.length + 1)}
          summary={stepSummary}
          lead={(step) => <ImageThumb id={step.media_id} byId={byId} />}
          onChange={(next, change) => setList(node, onChange, 'steps', next, change)}
        >
          {(step, i, update) => {
            const e = itemErrors(errors, 'steps', i)
            const warning = pictureWarning(step)
            return (
              <>
                <fieldset className="flex flex-col gap-1.5" data-check-field={`steps.${step.id}.media_id`}>
                  <legend className="mb-1.5 text-sm font-medium">{t('builderForms.b6.category.picture')}</legend>
                  <ImageChooser
                    title={t('builderForms.b19.step.choose')}
                    value={step.media_id}
                    error={e.media_id}
                    onChange={(media_id, ref) => replace({ ...step, media_id, alt: step.alt || ref?.alt || '' }, undefined, ref ? { [ref.id]: ref } : undefined)}
                  />
                </fieldset>
                <TextField
                  label={t('builderForms.b6.alt')}
                  hint={t('builderForms.b19.altHint')}
                  value={step.alt}
                  max={limit('scroll_story', 'steps.*.alt')}
                  error={e.alt}
                  onChange={(alt) => update({ alt }, 'alt')}
                />
                {warning && <Warning testId="step-picture-warning">{warning}</Warning>}
                <TextField label={t('builderForms.b19.step.kicker')} hint={t('builderForms.b19.step.kickerHint')} value={step.kicker} max={limit('scroll_story', 'steps.*.kicker')} error={e.kicker} onChange={(kicker) => update({ kicker }, 'kicker')} />
                <TextField label={t('builderForms.b14.name.heading')} value={step.heading} max={limit('scroll_story', 'steps.*.heading')} error={e.heading} onChange={(heading) => update({ heading }, 'heading')} />
                <TextField label={t('builderForms.common.text')} multiline hint={t('builderForms.b19.step.textHint')} value={step.text} max={limit('scroll_story', 'steps.*.text')} error={e.text} onChange={(text) => update({ text }, 'text')} />
                <LinkField
                  label={t('builderForms.common.link')}
                  value={step.link?.url ?? null}
                  error={e['link.url'] ?? e.link}
                  hint={t('builderForms.b19.step.linkHint')}
                  onChange={(url) => {
                    const next = withStepLink(step, url)
                    if (next.link) return replace(next, 'link')
                    onChange({ ...node, props: { ...p, steps: steps.map((x) => (x.id === step.id ? next : x)) }, translations: withoutTranslation(node.translations, `steps.${step.id}.link.label`) })
                  }}
                />
                {step.link && (
                  <TextField label={t('builderForms.b19.step.linkText')} value={step.link.label} max={limit('scroll_story', 'steps.*.link.label')} error={e['link.label']} onChange={(label) => replace(withStepLinkLabel(step, label), 'link.label')} />
                )}
                <ItemBangla
                  {...props}
                  list="steps"
                  itemId={step.id}
                  fields={[
                    { name: 'alt', label: t('builderForms.b6.alt'), base: step.alt },
                    { name: 'kicker', label: t('builderForms.b19.step.kicker'), base: step.kicker },
                    { name: 'heading', label: t('builderForms.b14.name.heading'), base: step.heading },
                    { name: 'text', label: t('builderForms.common.text'), base: step.text, kind: 'textarea' },
                    ...(step.link ? [{ name: 'link.label', label: t('builderForms.b19.step.linkText'), base: step.link.label }] : []),
                  ]}
                />
              </>
            )
          }}
        </ItemList>
      </FormGroup>
      <FormGroup part="advanced" errors={errors} errorKeys={['media_ratio', 'media_side', 'transition']}>
        <ChoiceField label={t('builderForms.b19.side.label')} value={p.media_side} error={errors.media_side} options={MEDIA_SIDES} onChange={(media_side) => patch(node, onChange, { media_side })} />
        <ChoiceField label={t('builderForms.b19.ratio.label')} value={p.media_ratio} error={errors.media_ratio} options={MEDIA_RATIOS} onChange={(media_ratio) => patch(node, onChange, { media_ratio })} />
        <ChoiceField label={t('builderForms.b19.transition.label')} value={p.transition} error={errors.transition} options={STORY_TRANSITIONS} onChange={(transition) => patch(node, onChange, { transition })} />
        <ToggleField
          label={t('builderForms.b19.dots')}
          hint={t('builderForms.b19.dotsHint')}
          checked={p.progress_dots}
          onChange={(progress_dots) => patch(node, onChange, { progress_dots })}
        />
        <Note>
          {t('builderForms.b19.story.note')}
        </Note>
      </FormGroup>
    </FormGroups>
  )
}

/* ----------------------------------------------------------------------------------------------
 * Horizontal gallery
 * -------------------------------------------------------------------------------------------- */

function GalleryProducts({ ids, onChange, error }: { ids: string[]; onChange: (ids: string[]) => void; error?: string }) {
  // Names of products picked in this session, so the list doesn't flash "Loading" after each edit.
  const t = useT()
  const [picked, setPicked] = useState<Map<string, PickedItem>>(() => new Map())
  const names = useProductNames(ids)
  const { min, max } = B19_LIMITS.horizontalGalleryProducts
  const value: PickedItem[] = ids.map((id) => {
    const found = names.get(id)
    return { id, name: found?.name ?? picked.get(id)?.name ?? t('builderForms.b8a.product.loading'), image_url: found?.image_url ?? picked.get(id)?.image_url ?? null }
  })
  return (
    <div data-check-field="product_ids">
      <ProductPicker
        label={t('builderForms.b8a.list.products')}
        addLabel={t('builderForms.b19.products.add')}
        value={value}
        max={max}
        error={error}
        hint={t('builderForms.b19.products.hint', { min, max })}
        onChange={(next) => {
          setPicked((current) => {
            const map = new Map(current)
            for (const item of next) if (item.name && item.name !== t('builderForms.b8a.product.loading')) map.set(item.id, item)
            return map
          })
          onChange(next.map((item) => item.id))
        }}
      />
    </div>
  )
}

export function HorizontalGalleryForm(props: B19FormProps<HorizontalGalleryElement>) {
  const t = useT()
  const { node, onChange, errors, limits } = props
  const p = node.props
  const reveal = useItemReveal(node.id)
  // What the other source had, so switching back and forth in one session loses nothing.
  const [stash, setStash] = useState<{ items?: HorizontalGalleryItem[]; product_ids?: string[] }>({})
  const pinLimit = pinWarnLimit(limits)
  const items = p.items ?? []
  const productIds = p.product_ids ?? []
  const switchSource = (source: HorizontalGalleryProps['source']) => {
    if (source === p.source) return
    setStash((current) => (p.source === 'products' ? { ...current, product_ids: productIds } : { ...current, items }))
    onChange({ ...node, props: withSource({ ...p, items, product_ids: productIds }, source, stash) })
  }
  const productError = errors.product_ids ?? Object.entries(errors).find(([key]) => key.startsWith('product_ids.'))?.[1]

  return (
    <FormGroups>
      <FormGroup part="content" errors={errors} errorKeys={['card_width', 'items', 'source']}>
        <ChoiceField
          label={t('builderForms.b8a.plan.show')}
          value={p.source}
          error={errors.source}
          options={GALLERY_SOURCES}
          hint={p.source === 'products' ? t('builderForms.b19.source.productsHint') : t('builderForms.b19.source.imagesHint')}
          onChange={switchSource}
        />
        {p.source === 'products' ? (
          <GalleryProducts ids={productIds} error={productError} onChange={(product_ids) => patch(node, onChange, { product_ids })} />
        ) : (
          <ImageListField<HorizontalGalleryItem>
            label={t('builderForms.b19.list.pictures')}
            noun={t('builderForms.noun.picture')}
            list="items"
            items={items}
            range={B19_LIMITS.horizontalGalleryItems}
            errors={errors}
            reveal={reveal}
            make={(id, media, mediaId) => newGalleryItem(id, mediaId, media?.alt ?? '')}
            onChange={(next, change, media) => setList(node, onChange, 'items', next, change, media)}
          >
            {(item, i, update) => {
              const e = itemErrors(errors, 'items', i)
              const warning = pictureWarning(item)
              return (
                <>
                  <TextField label={t('builderForms.b6.alt')} hint={t('builderForms.b19.altHint')} value={item.alt} max={limit('horizontal_gallery', 'items.*.alt')} error={e.alt} onChange={(alt) => update({ alt }, 'alt')} />
                  {warning && <Warning testId="gallery-picture-warning">{warning}</Warning>}
                  <TextField label={t('builderForms.b6.caption')} hint={t('builderForms.b19.captionHint')} value={item.caption} max={limit('horizontal_gallery', 'items.*.caption')} error={e.caption} onChange={(caption) => update({ caption }, 'caption')} />
                  <LinkField
                    label={t('builderForms.common.link')}
                    value={item.link?.url ?? null}
                    error={e.link ?? e['link.url']}
                    hint={t('builderForms.b19.linkHint')}
                    onChange={(url) => setList(node, onChange, 'items', items.map((x) => (x.id === item.id ? withItemLink(x, url) : x)), { typing: `${item.id}.link` })}
                  />
                  <ImageListBangla {...props} list="items" item={item} />
                </>
              )
            }}
          </ImageListField>
        )}
        <ChoiceField label={t('builderForms.b19.cardWidth.label')} value={p.card_width} error={errors.card_width} options={CARD_WIDTHS} onChange={(card_width) => patch(node, onChange, { card_width })} />
        <ToggleField
          label={t('builderForms.b19.pin')}
          hint={t('builderForms.b19.pinHint')}
          checked={p.pin}
          onChange={(pin) => patch(node, onChange, { pin })}
        />
        {pinIsLong({ ...p, items, product_ids: productIds }, pinLimit) && (
          <Warning testId="gallery-pin-hint">{t('builderForms.b19.pinLong', { count: galleryCount({ ...p, items, product_ids: productIds }), limit: pinLimit })}</Warning>
        )}
      </FormGroup>
      <FormGroup part="advanced" errors={errors} errorKeys={[]}>
        <ToggleField label={t('builderForms.b19.progress')} hint={t('builderForms.b19.progressHint')} checked={p.show_progress} onChange={(show_progress) => patch(node, onChange, { show_progress })} />
        <Note>{t('builderForms.b19.gallery.note')}</Note>
      </FormGroup>
    </FormGroups>
  )
}

/** The B19 form for a node, or null for other types. */
export function B19Form(props: B19FormProps<Element>) {
  const pass = <N,>() => props as unknown as B19FormProps<N>
  switch (props.node.type) {
    case 'scroll_story':
      return <ScrollStoryForm {...pass<ScrollStoryElement>()} />
    case 'horizontal_gallery':
      return <HorizontalGalleryForm {...pass<HorizontalGalleryElement>()} />
    default:
      return null
  }
}
