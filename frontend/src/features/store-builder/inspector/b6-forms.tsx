/*
 * Content tab forms of the B6 elements (contract §1, §3): accordion, tabs, icon box and list,
 * quote, notice, counter, steps, chart, gallery, image and logo carousels, map, category card,
 * product spotlight, shop the look, trust badges, recently viewed and marquee. Lists of items use
 * ItemList (add / remove / duplicate / drag to reorder); each item has its own Bangla fields
 * (`<list>.<item_id>.<field>`), which move along when items are removed or duplicated.
 */

import { useMemo, useState } from 'react'
import { ExternalLinkIcon } from 'lucide-react'
import { FormField } from '@/components/common/form-field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { flattenCategoryTree, useCatalogList } from '@/features/catalog/api'
import type { AdminTranslate } from '@/i18n/types'
import { useT } from '@/i18n/use-i18n'
import { ICON_NAMES } from '@/storefront/builder/icons'
import type {
  AccordionElement,
  AccordionItem,
  CarouselImage,
  CategoryCardElement,
  ChartDataSource,
  ChartElementNode,
  CounterElement,
  CounterItem,
  Element,
  GalleryAspect,
  GalleryElement,
  GalleryImage,
  IconBoxElement,
  IconListElement,
  IconListItem,
  ImageCarouselElement,
  LogoCarouselElement,
  LogoItem,
  MapElement,
  MarqueeElement,
  MarqueeItem,
  NoticeElement,
  ProductSpotlightElement,
  QuoteElement,
  RecentlyViewedElement,
  ShopTheLookElement,
  StepItem,
  StepsElement,
  TabItem,
  TabsElement,
  TrustBadgeItem,
  TrustBadgesElement,
} from '@/storefront/builder/types'
import { PHONE_GRID_MAX, phoneGridColumns } from '@/storefront/builder/elements/shared'
import { B6_LIMITS, B6_TEXT_LIMITS } from '@/storefront/builder/validate'
import { BuilderIcon } from '@/storefront/builder/icons'
import { chartLabelTranslations, mapsUrl } from './b6-model'
import { ChartDataEditor, ChartKindPicker } from './chart-data-editor'
import { DataSourceField, StoreChartPreview } from './chart-source'
import { OptionalProductPicker } from './b8a-forms'
import { isStackedKind, type ChartData, type ChartDataChange } from './chart-data'
import { FieldError, ImageChooser, LinkField } from './fields'
import { Bangla, ImageListBangla, ImageListField, ItemBangla, Note, NumberField, RichField } from './form-kit'
import { itemErrors, limitIn, patch, setList, type ElementFormProps } from './form-model'
import { HotspotEditor } from './hotspot-editor'
import { ItemList } from './item-list'
import { withBadgeLink } from './b17-model'
import { ChoiceField, IconPicker, PixelField, SingleProductPicker, TextField, ToggleField } from './pickers'
import { FormGroup, FormGroups } from './inspector-group'

export type B6FormProps<N> = ElementFormProps<N>

const TEXT = B6_TEXT_LIMITS as Record<string, Record<string, number>>
/** The text limit of a prop (`title`, `items.*.title`). */
const limit = (type: string, field: string) => limitIn(TEXT, type, field)

const iconStyleOptions = (t: AdminTranslate) =>
  [
    { value: 'plain', label: t('builderForms.b6.iconStyle.plain') },
    { value: 'circle', label: t('builderForms.b6.iconStyle.circle') },
    { value: 'square', label: t('builderForms.b6.iconStyle.square') },
  ] as const

const speedOptions = (t: AdminTranslate) =>
  [
    { value: 'slow', label: t('builderForms.common.speed.slow') },
    { value: 'normal', label: t('builderForms.common.speed.normal') },
    { value: 'fast', label: t('builderForms.common.speed.fast') },
  ] as const

const aspectOptions = (t: AdminTranslate): readonly { value: GalleryAspect; label: string }[] => [
  { value: 'square', label: t('builderForms.b6.aspect.square') },
  { value: '4:3', label: t('builderForms.b6.aspect.landscape') },
  { value: '3:4', label: t('builderForms.b6.aspect.portrait') },
  { value: '16:9', label: t('builderForms.b4.video.aspect.wide') },
  { value: 'auto', label: t('builderForms.b6.aspect.auto') },
]

/* ----------------------------------------------------------------------------------------------
 * Content
 * -------------------------------------------------------------------------------------------- */

export function AccordionForm(props: B6FormProps<AccordionElement>) {
  const t = useT()
  const { node, onChange, errors } = props
  const p = node.props
  return (
    <FormGroups>
      <FormGroup part="items" errors={errors} errorKeys={['items']}>
        <ItemList<AccordionItem>
          label={t('builderForms.b6.list.panel')}
          noun={t('builderForms.noun.panel')}
          items={p.items}
          min={B6_LIMITS.accordionItems.min}
          max={B6_LIMITS.accordionItems.max}
          errors={errors}
          create={(id) => ({ id, title: 'New question', html: '<p>The answer.</p>' })}
          summary={(item) => item.title}
          onChange={(items, change) => setList(node, onChange, 'items', items, change)}
        >
          {(item, i, update) => {
            const e = itemErrors(errors, 'items', i)
            return (
              <>
                <TextField label={t('builderForms.common.title')} value={item.title} max={limit('accordion', 'items.*.title')} error={e.title} onChange={(title) => update({ title }, 'title')} />
                <RichField id={`acc-${node.id}-${item.id}`} label={t('builderForms.b6.content')} value={item.html} max={limit('accordion', 'items.*.html')} error={e.html} onChange={(html) => update({ html }, 'html')} />
                <ItemBangla {...props} list="items" itemId={item.id} fields={[{ name: 'title', label: t('builderForms.common.title'), base: item.title }, { name: 'html', label: t('builderForms.b6.content'), base: item.html, kind: 'rich' }]} />
              </>
            )
          }}
        </ItemList>
      </FormGroup>
      <FormGroup part="advanced" errors={errors} errorKeys={['style']}>
        <ToggleField label={t('builderForms.b6.accordion.openFirst')} checked={p.open_first} onChange={(open_first) => patch(node, onChange, { open_first })} />
        <ToggleField label={t('builderForms.b6.accordion.multiple')} hint={t('builderForms.b6.accordion.multipleHint')} checked={p.allow_multiple} onChange={(allow_multiple) => patch(node, onChange, { allow_multiple })} />
        <ChoiceField label={t('builderForms.common.look')} value={p.style} error={errors.style} options={[{ value: 'boxed', label: t('builderForms.b6.accordion.boxed') }, { value: 'plain', label: t('builderForms.b6.accordion.plain') }]} onChange={(style) => patch(node, onChange, { style })} />
      </FormGroup>
    </FormGroups>
  )
}

export function TabsForm(props: B6FormProps<TabsElement>) {
  const t = useT()
  const { node, onChange, errors } = props
  const p = node.props
  return (
    <FormGroups>
      <FormGroup part="items" errors={errors} errorKeys={['items']}>
        <ItemList<TabItem>
          label={t('builderForms.b6.list.tab')}
          noun={t('builderForms.noun.tab')}
          items={p.items}
          min={B6_LIMITS.tabsItems.min}
          max={B6_LIMITS.tabsItems.max}
          errors={errors}
          create={(id) => ({ id, title: 'New tab', html: '<p>Write something here.</p>' })}
          summary={(item) => item.title}
          onChange={(items, change) => setList(node, onChange, 'items', items, change)}
        >
          {(item, i, update) => {
            const e = itemErrors(errors, 'items', i)
            return (
              <>
                <TextField label={t('builderForms.b6.tabs.name')} value={item.title} max={limit('tabs', 'items.*.title')} error={e.title} onChange={(title) => update({ title }, 'title')} />
                <RichField id={`tab-${node.id}-${item.id}`} label={t('builderForms.b6.content')} value={item.html} max={limit('tabs', 'items.*.html')} error={e.html} onChange={(html) => update({ html }, 'html')} />
                <ItemBangla {...props} list="items" itemId={item.id} fields={[{ name: 'title', label: t('builderForms.b6.tabs.name'), base: item.title }, { name: 'html', label: t('builderForms.b6.content'), base: item.html, kind: 'rich' }]} />
              </>
            )
          }}
        </ItemList>
      </FormGroup>
      <FormGroup part="advanced" errors={errors} errorKeys={['layout']}>
        <ChoiceField
          label={t('builderForms.b6.tabs.placement')}
          value={p.layout}
          error={errors.layout}
          hint={t('builderForms.b6.tabs.placementHint')}
          options={[{ value: 'horizontal', label: t('builderForms.b6.tabs.horizontal') }, { value: 'vertical', label: t('builderForms.b6.tabs.vertical') }]}
          onChange={(layout) => patch(node, onChange, { layout })}
        />
      </FormGroup>
    </FormGroups>
  )
}

export function IconBoxForm(props: B6FormProps<IconBoxElement>) {
  const t = useT()
  const { node, onChange, errors, icons = ICON_NAMES } = props
  const p = node.props
  return (
    <FormGroups>
      <FormGroup part="content" errors={errors} errorKeys={['icon', 'text', 'title']}>
        <IconPicker value={p.icon} icons={icons} error={errors.icon} onChange={(icon) => patch(node, onChange, { icon })} />
        <TextField label={t('builderForms.common.title')} value={p.title} max={limit('icon_box', 'title')} error={errors.title} onChange={(title) => patch(node, onChange, { title }, 'title')} />
        <TextField label={t('builderForms.common.text')} multiline value={p.text} max={limit('icon_box', 'text')} error={errors.text} onChange={(text) => patch(node, onChange, { text }, 'text')} />
      </FormGroup>
      <FormGroup part="link" errors={errors} errorKeys={['link']}>
        <LinkField key={node.id} label={t('builderForms.common.link')} value={p.link?.url ?? null} error={errors.link} hint={t('builderForms.b6.iconBox.linkHint')} onChange={(url) => patch(node, onChange, { link: url === null ? null : { url } }, 'link')} />
      </FormGroup>
      <FormGroup part="advanced" errors={errors} errorKeys={['icon_style', 'layout']}>
        <ChoiceField label={t('builderForms.b6.iconBox.placement')} value={p.layout} error={errors.layout} options={[{ value: 'top', label: t('builderForms.b6.iconBox.top') }, { value: 'left', label: t('builderForms.b6.iconBox.left') }]} onChange={(layout) => patch(node, onChange, { layout })} />
        <ChoiceField label={t('builderForms.b6.iconBox.iconLook')} value={p.icon_style} error={errors.icon_style} options={iconStyleOptions(t)} onChange={(icon_style) => patch(node, onChange, { icon_style })} />
      </FormGroup>
      <Bangla {...props} fields={[{ name: 'title', label: t('builderForms.common.title'), base: p.title }, { name: 'text', label: t('builderForms.common.text'), base: p.text, kind: 'textarea' }]} />
    </FormGroups>
  )
}

function IconLead({ name }: { name: string | null }) {
  return name ? <BuilderIcon name={name} size={16} /> : null
}

export function IconListForm(props: B6FormProps<IconListElement>) {
  const t = useT()
  const { node, onChange, errors, icons = ICON_NAMES } = props
  const p = node.props
  return (
    <FormGroups>
      <FormGroup part="items" errors={errors} errorKeys={['items']}>
        <ItemList<IconListItem>
          label={t('builderForms.b6.list.line')}
          noun={t('builderForms.noun.line')}
          items={p.items}
          min={B6_LIMITS.iconListItems.min}
          max={B6_LIMITS.iconListItems.max}
          errors={errors}
          create={(id) => ({ id, icon: p.items.at(-1)?.icon ?? 'check', text: 'New line', link: null })}
          summary={(item) => item.text}
          lead={(item) => <IconLead name={item.icon} />}
          onChange={(items, change) => setList(node, onChange, 'items', items, change)}
        >
          {(item, i, update) => {
            const e = itemErrors(errors, 'items', i)
            return (
              <>
                <TextField label={t('builderForms.common.text')} value={item.text} max={limit('icon_list', 'items.*.text')} error={e.text} onChange={(text) => update({ text }, 'text')} />
                <IconPicker value={item.icon} icons={icons} error={e.icon} onChange={(icon) => update({ icon })} />
                <LinkField label={t('builderForms.common.link')} value={item.link?.url ?? null} error={e.link} hint={t('builderForms.common.optional')} onChange={(url) => update({ link: url === null ? null : { url } }, 'link')} />
                <ItemBangla {...props} list="items" itemId={item.id} fields={[{ name: 'text', label: t('builderForms.common.text'), base: item.text }]} />
              </>
            )
          }}
        </ItemList>
      </FormGroup>
      <FormGroup part="advanced" errors={errors} errorKeys={['layout']}>
        <ChoiceField label={t('builderForms.common.layout')} value={p.layout} error={errors.layout} options={[{ value: 'vertical', label: t('builderForms.b6.layout.vertical') }, { value: 'inline', label: t('builderForms.b6.iconList.inline') }]} onChange={(layout) => patch(node, onChange, { layout })} />
      </FormGroup>
    </FormGroups>
  )
}

export function QuoteForm(props: B6FormProps<QuoteElement>) {
  const t = useT()
  const { node, onChange, errors } = props
  const p = node.props
  return (
    <div className="flex flex-col gap-4">
      <TextField label={t('builderForms.b6.quote.text')} multiline value={p.text} max={limit('quote', 'text')} error={errors.text} onChange={(text) => patch(node, onChange, { text }, 'text')} />
      <TextField label={t('builderForms.b6.quote.author')} hint={t('builderForms.common.optional')} value={p.author} max={limit('quote', 'author')} error={errors.author} onChange={(author) => patch(node, onChange, { author }, 'author')} />
      <TextField label={t('builderForms.b6.quote.role')} hint={t('builderForms.b6.quote.roleHint')} value={p.role} max={limit('quote', 'role')} error={errors.role} onChange={(role) => patch(node, onChange, { role }, 'role')} />
      <ChoiceField label={t('builderForms.common.look')} value={p.style} error={errors.style} options={[{ value: 'card', label: t('builderForms.b6.quote.card') }, { value: 'plain', label: t('builderForms.b6.iconStyle.plain') }, { value: 'large', label: t('builderForms.b6.quote.large') }]} onChange={(style) => patch(node, onChange, { style })} />
      <Bangla
        {...props}
        fields={[
          { name: 'text', label: t('builderForms.b6.quote.text'), base: p.text, kind: 'textarea' },
          { name: 'author', label: t('builderForms.b6.quote.author'), base: p.author },
          { name: 'role', label: t('builderForms.b6.quote.role'), base: p.role },
        ]}
      />
    </div>
  )
}

export function NoticeForm(props: B6FormProps<NoticeElement>) {
  const t = useT()
  const { node, onChange, errors } = props
  const p = node.props
  return (
    <div className="flex flex-col gap-4">
      <ChoiceField
        label={t('builderForms.b6.notice.kind')}
        value={p.tone}
        error={errors.tone}
        hint={t('builderForms.b6.notice.kindHint')}
        options={[
          { value: 'info', label: t('builderForms.b6.notice.info') },
          { value: 'success', label: t('builderForms.b6.notice.success') },
          { value: 'warning', label: t('builderForms.b6.notice.warning') },
          { value: 'promo', label: t('builderForms.b4.discount.promotion') },
        ]}
        onChange={(tone) => patch(node, onChange, { tone })}
      />
      <TextField label={t('builderForms.common.title')} hint={t('builderForms.common.optional')} value={p.title} max={limit('notice', 'title')} error={errors.title} onChange={(title) => patch(node, onChange, { title }, 'title')} />
      <TextField label={t('builderForms.common.text')} multiline value={p.text} max={limit('notice', 'text')} error={errors.text} onChange={(text) => patch(node, onChange, { text }, 'text')} />
      <ToggleField label={t('builderForms.b6.notice.showIcon')} checked={p.show_icon} onChange={(show_icon) => patch(node, onChange, { show_icon })} />
      <Bangla {...props} fields={[{ name: 'title', label: t('builderForms.common.title'), base: p.title }, { name: 'text', label: t('builderForms.common.text'), base: p.text, kind: 'textarea' }]} />
    </div>
  )
}

export function CounterForm(props: B6FormProps<CounterElement>) {
  const t = useT()
  const { node, onChange, errors } = props
  const p = node.props
  return (
    <FormGroups>
      <FormGroup part="items" errors={errors} errorKeys={['items']}>
        <ItemList<CounterItem>
          label={t('builderForms.b6.list.number')}
          noun={t('builderForms.noun.number')}
          items={p.items}
          min={B6_LIMITS.counterItems.min}
          max={B6_LIMITS.counterItems.max}
          errors={errors}
          create={(id) => ({ id, value: 10, prefix: '', suffix: '', label: 'New number' })}
          summary={(item) => `${item.prefix}${item.value.toLocaleString()}${item.suffix} ${item.label}`.trim()}
          onChange={(items, change) => setList(node, onChange, 'items', items, change)}
        >
          {(item, i, update) => {
            const e = itemErrors(errors, 'items', i)
            return (
              <>
                <NumberField label={t('builderForms.b6.counter.number')} value={item.value} min={B6_LIMITS.counterValue.min} max={B6_LIMITS.counterValue.max} step={0.01} error={e.value} hint={t('builderForms.b6.counter.numberHint')} onChange={(value) => update({ value }, 'value')} />
                <div className="grid grid-cols-2 gap-2">
                  <TextField label={t('builderForms.b6.counter.before')} placeholder="৳" value={item.prefix} max={limit('counter', 'items.*.prefix')} error={e.prefix} onChange={(prefix) => update({ prefix }, 'prefix')} />
                  <TextField label={t('builderForms.b6.counter.after')} placeholder="+" value={item.suffix} max={limit('counter', 'items.*.suffix')} error={e.suffix} onChange={(suffix) => update({ suffix }, 'suffix')} />
                </div>
                <TextField label={t('builderForms.b6.counter.label')} value={item.label} max={limit('counter', 'items.*.label')} error={e.label} onChange={(label) => update({ label }, 'label')} />
                <ItemBangla {...props} list="items" itemId={item.id} fields={[{ name: 'suffix', label: t('builderForms.b6.counter.after'), base: item.suffix }, { name: 'label', label: t('builderForms.b6.counter.label'), base: item.label }]} />
              </>
            )
          }}
        </ItemList>
      </FormGroup>
      <FormGroup part="advanced" errors={errors} errorKeys={[]}>
        <ToggleField
          label={t('builderForms.b6.counter.animate')}
          hint={t('builderForms.b6.counter.animateHint')}
          checked={p.animate}
          onChange={(animate) => patch(node, onChange, { animate })}
        />
      </FormGroup>
    </FormGroups>
  )
}

export function StepsForm(props: B6FormProps<StepsElement>) {
  const t = useT()
  const { node, onChange, errors, icons = ICON_NAMES } = props
  const p = node.props
  return (
    <FormGroups>
      <FormGroup part="items" errors={errors} errorKeys={['items']}>
        <ItemList<StepItem>
          label={t('builderForms.b6.list.step')}
          noun={t('builderForms.noun.step')}
          items={p.items}
          min={B6_LIMITS.stepsItems.min}
          max={B6_LIMITS.stepsItems.max}
          errors={errors}
          create={(id) => ({ id, title: 'New step', text: '', icon: null })}
          summary={(item, i) => `${i + 1}. ${item.title}`}
          lead={(item) => <IconLead name={item.icon} />}
          onChange={(items, change) => setList(node, onChange, 'items', items, change)}
        >
          {(item, i, update) => {
            const e = itemErrors(errors, 'items', i)
            return (
              <>
                <TextField label={t('builderForms.common.title')} value={item.title} max={limit('steps', 'items.*.title')} error={e.title} onChange={(title) => update({ title }, 'title')} />
                <TextField label={t('builderForms.common.text')} multiline value={item.text} max={limit('steps', 'items.*.text')} error={e.text} onChange={(text) => update({ text }, 'text')} />
                <ToggleField label={t('builderForms.b6.steps.icon')} checked={item.icon !== null} onChange={(on) => update({ icon: on ? 'check' : null })} />
                {item.icon !== null && <IconPicker value={item.icon} icons={icons} error={e.icon} onChange={(icon) => update({ icon })} />}
                <ItemBangla {...props} list="items" itemId={item.id} fields={[{ name: 'title', label: t('builderForms.common.title'), base: item.title }, { name: 'text', label: t('builderForms.common.text'), base: item.text, kind: 'textarea' }]} />
              </>
            )
          }}
        </ItemList>
      </FormGroup>
      <FormGroup part="advanced" errors={errors} errorKeys={['layout']}>
        <ChoiceField label={t('builderForms.common.layout')} value={p.layout} error={errors.layout} hint={t('builderForms.b6.steps.layoutHint')} options={[{ value: 'horizontal', label: t('builderForms.b4.menu.layout.horizontal') }, { value: 'vertical', label: t('builderForms.b6.layout.vertical') }]} onChange={(layout) => patch(node, onChange, { layout })} />
        <ToggleField label={t('builderForms.b6.steps.numbered')} checked={p.numbered} onChange={(numbered) => patch(node, onChange, { numbered })} />
      </FormGroup>
    </FormGroups>
  )
}

/* ----------------------------------------------------------------------------------------------
 * Chart
 * -------------------------------------------------------------------------------------------- */

export function ChartForm(props: B6FormProps<ChartElementNode>) {
  const t = useT()
  const { node, onChange, errors } = props
  const p = node.props
  const data: ChartData = { labels: p.labels, series: p.series }
  const lines = p.kind === 'line' || p.kind === 'area'
  const setData = (next: ChartData, change?: ChartDataChange) =>
    onChange(
      { ...node, props: { ...node.props, labels: next.labels, series: next.series }, translations: chartLabelTranslations(node.translations, p.labels, next.labels, change, next.series) },
      change?.typing ? { coalesceKey: `${node.id}:data:${change.typing}` } : undefined,
    )
  // B8a: the numbers may come from the store (counted by the server; one series, so not stacked).
  const source = p.data_source ?? 'manual'
  const fromStore = source !== 'manual'
  const setSource = (data_source: ChartDataSource) =>
    patch(node, onChange, {
      data_source,
      source_product_id: data_source === 'store.rating_breakdown' ? (p.source_product_id ?? null) : null,
      ...(data_source !== 'manual' && isStackedKind(p.kind) ? { kind: p.kind === 'stacked-bar' ? ('bar' as const) : ('column' as const) } : {}),
    })
  return (
    <FormGroups>
      <FormGroup part="content" errors={errors} errorKeys={['data_source', 'description', 'kind', 'source_product_id', 'title', 'unit', 'unit_position']}>
        <DataSourceField value={source} error={errors.data_source} onChange={setSource} />
        {source === 'store.rating_breakdown' && (
          <OptionalProductPicker
            label={t('builderForms.b6.chart.reviewsOf')}
            hint={t('builderForms.b6.chart.reviewsOfHint')}
            value={p.source_product_id ?? null}
            error={errors.source_product_id}
            onChange={(source_product_id) => patch(node, onChange, { source_product_id })}
          />
        )}
        <ChartKindPicker
          kind={p.kind}
          data={data}
          onChange={(kind) => patch(node, onChange, { kind })}
          disabled={fromStore ? ['stacked-column', 'stacked-bar'] : []}
          disabledReason={fromStore ? t('builderForms.b6.chart.noStack') : undefined}
          hideHint={fromStore}
        />
        {errors.kind && <FieldError message={errors.kind} />}
        <TextField label={t('builderForms.common.title')} hint={t('builderForms.b6.chart.titleHint')} value={p.title} max={limit('chart', 'title')} error={errors.title} onChange={(title) => patch(node, onChange, { title }, 'title')} />
        <TextField
          label={t('builderForms.b6.chart.description')}
          multiline
          hint={t('builderForms.b6.chart.descriptionHint')}
          value={p.description}
          max={limit('chart', 'description')}
          error={errors.description}
          onChange={(description) => patch(node, onChange, { description }, 'description')}
        />
        {fromStore ? <StoreChartPreview node={node} /> : <ChartDataEditor kind={p.kind} data={data} onChange={setData} errors={errors} />}
        <div className="grid grid-cols-2 gap-2">
          <TextField label={t('builderForms.b6.chart.unit')} placeholder={t('builderForms.b6.chart.unitPlaceholder')} value={p.unit} max={limit('chart', 'unit')} error={errors.unit} onChange={(unit) => patch(node, onChange, { unit }, 'unit')} />
          <ChoiceField label={t('builderForms.b6.chart.unitGoes')} value={p.unit_position} error={errors.unit_position} options={[{ value: 'before', label: t('builderForms.b6.chart.unitBefore') }, { value: 'after', label: t('builderForms.b6.chart.unitAfter') }]} onChange={(unit_position) => patch(node, onChange, { unit_position })} />
        </div>
      </FormGroup>
      <FormGroup part="advanced" errors={errors} errorKeys={['height', 'show_values']}>
        <ToggleField
          label={t('builderForms.b6.chart.zero')}
          hint={p.kind === 'line' ? t('builderForms.b6.chart.zeroHintLine') : t('builderForms.b6.chart.zeroHintOther')}
          checked={p.kind === 'line' ? p.y_starts_at_zero : true}
          disabled={p.kind !== 'line'}
          onChange={(y_starts_at_zero) => patch(node, onChange, { y_starts_at_zero })}
        />
        <ChoiceField
          label={t('builderForms.b6.chart.values')}
          value={p.show_values}
          error={errors.show_values}
          hint={t('builderForms.b6.chart.valuesHint')}
          options={[
            { value: 'none', label: t('builderForms.b6.chart.values.none') },
            { value: 'last', label: lines ? t('builderForms.b6.chart.values.lastLine') : t('builderForms.b6.chart.values.largest') },
            { value: 'all-small', label: t('builderForms.b6.chart.values.all') },
          ]}
          onChange={(show_values) => patch(node, onChange, { show_values })}
        />
        {lines && (
          <ToggleField
            label={t('builderForms.b6.chart.hideLegend')}
            hint={t('builderForms.b6.chart.hideLegendHint')}
            checked={!p.show_legend}
            onChange={(hide) => patch(node, onChange, { show_legend: !hide })}
          />
        )}
        <ToggleField
          label={t('builderForms.b6.chart.table')}
          hint={t('builderForms.b6.chart.tableHint')}
          checked={p.show_table}
          onChange={(show_table) => patch(node, onChange, { show_table })}
        />
        <PixelField label={t('builderForms.common.height')} value={p.height} min={B6_LIMITS.chartHeight.min} max={B6_LIMITS.chartHeight.max} error={errors.height} onChange={(height) => patch(node, onChange, { height }, 'height')} />
      </FormGroup>
      <Bangla
        {...props}
        fields={[
          { name: 'title', label: t('builderForms.common.title'), base: p.title },
          { name: 'description', label: t('builderForms.b6.chart.description'), base: p.description, kind: 'textarea' },
          // Store numbers come with their own Bangla labels.
          ...(fromStore ? [] : p.labels.map((label, i) => ({ name: `labels.${i}`, label: t('builderForms.b6.chart.labelN', { n: i + 1 }), base: label }))),
          ...(fromStore ? [] : p.series.map((s, i) => ({ name: `series.${s.id}.name`, label: t('builderForms.b6.chart.seriesN', { n: i + 1 }), base: s.name }))),
        ]}
      />
    </FormGroups>
  )
}

/* ----------------------------------------------------------------------------------------------
 * Media
 * -------------------------------------------------------------------------------------------- */

const COLUMN_CHOICES = [2, 3, 4, 5, 6]
const INHERIT = 'inherit'

export function GalleryForm(props: B6FormProps<GalleryElement>) {
  const t = useT()
  const { node, onChange, errors } = props
  const p = node.props
  const setColumns = (device: 'base' | 'tablet' | 'mobile', value: string) => {
    const columns = { ...p.columns }
    if (value === INHERIT) delete columns[device as 'tablet' | 'mobile']
    else columns[device] = Number(value)
    patch(node, onChange, { columns })
  }
  return (
    <FormGroups>
      <FormGroup part="items" errors={errors} errorKeys={['images']}>
        <ImageListField<GalleryImage>
          label={t('builderForms.b6.list.images')}
          noun={t('builderForms.noun.image')}
          list="images"
          items={p.images}
          range={B6_LIMITS.galleryImages}
          errors={errors}
          make={(id, media, media_id) => ({ id, media_id, alt: media?.alt ?? '', caption: '' })}
          onChange={(images, change, media) => setList(node, onChange, 'images', images, change, media)}
        >
          {(item, i, update) => {
            const e = itemErrors(errors, 'images', i)
            return (
              <>
                <TextField label={t('builderForms.b6.alt')} hint={t('builderForms.b6.altHint')} value={item.alt} max={limit('gallery', 'images.*.alt')} error={e.alt} onChange={(alt) => update({ alt }, 'alt')} />
                <TextField label={t('builderForms.b6.caption')} hint={t('builderForms.b6.gallery.captionHint')} value={item.caption} max={limit('gallery', 'images.*.caption')} error={e.caption} onChange={(caption) => update({ caption }, 'caption')} />
                <ImageListBangla {...props} list="images" item={item} />
              </>
            )
          }}
        </ImageListField>
      </FormGroup>
      <FormGroup part="advanced" errors={errors} errorKeys={['aspect', 'columns.base', 'columns.mobile', 'columns.tablet', 'gap']}>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1.5 text-sm font-medium">{t('builderForms.b6.gallery.perRow')}</legend>
          <div className="grid grid-cols-3 gap-2">
            {(['base', 'tablet', 'mobile'] as const).map((device) => {
              const label = device === 'base' ? t('builderForms.common.device.desktop') : device === 'tablet' ? t('builderForms.common.device.tablet') : t('builderForms.common.device.mobile')
              const value = p.columns[device]
              const choices = device === 'base' ? COLUMN_CHOICES : [1, ...COLUMN_CHOICES]
              return (
                <div key={device} className="flex flex-col gap-1">
                  <span className="text-xs text-muted-foreground">{label}</span>
                  <Select value={value === undefined ? INHERIT : String(value)} onValueChange={(v) => setColumns(device, v)}>
                    <SelectTrigger className="w-full" aria-label={t(`builderForms.b6.gallery.perRowOn.${device}`)}><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {device !== 'base' && <SelectItem value={INHERIT}>{device === 'tablet' ? t('builderForms.b6.gallery.asDesktop') : t('builderInspector.kit.phoneAuto', { count: phoneGridColumns({ ...p.columns, mobile: undefined }, PHONE_GRID_MAX.gallery) })}</SelectItem>}
                      {choices.map((n) => <SelectItem key={n} value={String(n)}>{n}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
              )
            })}
          </div>
          <FieldError message={errors['columns.base'] ?? errors['columns.tablet'] ?? errors['columns.mobile']} />
        </fieldset>
        <ChoiceField label={t('builderForms.common.shape')} value={p.aspect} error={errors.aspect} options={aspectOptions(t)} onChange={(aspect) => patch(node, onChange, { aspect })} />
        <ChoiceField label={t('builderForms.b6.gallery.gap')} value={p.gap} error={errors.gap} options={[{ value: 'sm', label: t('builderForms.common.size.sm') }, { value: 'md', label: t('builderForms.common.size.md') }, { value: 'lg', label: t('builderForms.common.size.lg') }]} onChange={(gap) => patch(node, onChange, { gap })} />
        <ToggleField label={t('builderForms.b6.gallery.lightbox')} hint={t('builderForms.b6.gallery.lightboxHint')} checked={p.lightbox} onChange={(lightbox) => patch(node, onChange, { lightbox })} />
      </FormGroup>
    </FormGroups>
  )
}

export function ImageCarouselForm(props: B6FormProps<ImageCarouselElement>) {
  const t = useT()
  const { node, onChange, errors } = props
  const p = node.props
  return (
    <FormGroups>
      <FormGroup part="items" errors={errors} errorKeys={['images']}>
        <ImageListField<CarouselImage>
          label={t('builderForms.b6.list.slides')}
          noun={t('builderForms.noun.image')}
          list="images"
          items={p.images}
          range={B6_LIMITS.carouselImages}
          errors={errors}
          make={(id, media, media_id) => ({ id, media_id, alt: media?.alt ?? '', caption: '', link: null })}
          onChange={(images, change, media) => setList(node, onChange, 'images', images, change, media)}
        >
          {(item, i, update) => {
            const e = itemErrors(errors, 'images', i)
            return (
              <>
                <TextField label={t('builderForms.b6.alt')} value={item.alt} max={limit('image_carousel', 'images.*.alt')} error={e.alt} onChange={(alt) => update({ alt }, 'alt')} />
                <TextField label={t('builderForms.b6.caption')} hint={t('builderForms.b6.carousel.captionHint')} value={item.caption} max={limit('image_carousel', 'images.*.caption')} error={e.caption} onChange={(caption) => update({ caption }, 'caption')} />
                <LinkField label={t('builderForms.common.link')} value={item.link?.url ?? null} error={e.link} hint={t('builderForms.b6.carousel.linkHint')} onChange={(url) => update({ link: url === null ? null : { url } }, 'link')} />
                <ImageListBangla {...props} list="images" item={item} />
              </>
            )
          }}
        </ImageListField>
      </FormGroup>
      <FormGroup part="advanced" errors={errors} errorKeys={['aspect', 'autoplay']}>
        <PixelField
          label={t('builderForms.b6.carousel.autoplay')}
          value={p.autoplay}
          min={B6_LIMITS.carouselAutoplay.min}
          max={B6_LIMITS.carouselAutoplay.max}
          error={errors.autoplay}
          hint={t('builderForms.b6.carousel.autoplayHint')}
          onChange={(autoplay) => patch(node, onChange, { autoplay }, 'autoplay')}
        />
        <ToggleField label={t('builderForms.b6.carousel.dots')} checked={p.show_dots} onChange={(show_dots) => patch(node, onChange, { show_dots })} />
        <ToggleField label={t('builderForms.b6.carousel.arrows')} checked={p.show_arrows} onChange={(show_arrows) => patch(node, onChange, { show_arrows })} />
        <ChoiceField label={t('builderForms.common.shape')} value={p.aspect} error={errors.aspect} options={aspectOptions(t)} onChange={(aspect) => patch(node, onChange, { aspect })} />
      </FormGroup>
    </FormGroups>
  )
}

export function LogoCarouselForm(props: B6FormProps<LogoCarouselElement>) {
  const t = useT()
  const { node, onChange, errors } = props
  const p = node.props
  return (
    <FormGroups>
      <FormGroup part="items" errors={errors} errorKeys={['logos']}>
        <ImageListField<LogoItem>
          label={t('builderForms.b6.list.logos')}
          noun={t('builderForms.noun.logo')}
          list="logos"
          items={p.logos}
          range={B6_LIMITS.logos}
          errors={errors}
          make={(id, media, media_id) => ({ id, media_id, alt: media?.alt ?? '', link: null })}
          onChange={(logos, change, media) => setList(node, onChange, 'logos', logos, change, media)}
        >
          {(item, i, update) => {
            const e = itemErrors(errors, 'logos', i)
            return (
              <>
                <TextField label={t('builderForms.b6.logos.alt')} hint={t('builderForms.b6.logos.altHint')} value={item.alt} max={limit('logo_carousel', 'logos.*.alt')} error={e.alt} onChange={(alt) => update({ alt }, 'alt')} />
                <LinkField label={t('builderForms.common.link')} value={item.link?.url ?? null} error={e.link} hint={t('builderForms.common.optional')} onChange={(url) => update({ link: url === null ? null : { url } }, 'link')} />
                <ImageListBangla {...props} list="logos" item={item} captions={false} />
              </>
            )
          }}
        </ImageListField>
      </FormGroup>
      <FormGroup part="advanced" errors={errors} errorKeys={['speed']}>
        <ToggleField label={t('builderForms.b6.logos.grey')} hint={t('builderForms.b6.logos.greyHint')} checked={p.grayscale} onChange={(grayscale) => patch(node, onChange, { grayscale })} />
        <ChoiceField label={t('builderForms.common.speed')} value={p.speed} error={errors.speed} hint={t('builderForms.b6.logos.speedHint')} options={speedOptions(t)} onChange={(speed) => patch(node, onChange, { speed })} />
      </FormGroup>
    </FormGroups>
  )
}

export function MapForm(props: B6FormProps<MapElement>) {
  const t = useT()
  const { node, onChange, errors } = props
  const p = node.props
  return (
    <FormGroups>
      <FormGroup part="content" errors={errors} errorKeys={['query', 'title']}>
        <TextField
          label={t('builderForms.b4.contactBlock.address')}
          hint={t('builderForms.b6.map.addressHint')}
          placeholder={t('builderForms.b6.map.addressPlaceholder')}
          value={p.query}
          max={limit('map', 'query')}
          error={errors.query}
          onChange={(query) => patch(node, onChange, { query }, 'query')}
        />
        {p.query.trim() !== '' && (
          <a href={mapsUrl(p.query)} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 self-start text-sm underline underline-offset-2">
            {t('builderForms.b6.map.check')} <ExternalLinkIcon className="size-3.5" aria-hidden />
          </a>
        )}
        <TextField label={t('builderForms.b6.map.place')} hint={t('builderForms.b6.map.placeHint')} value={p.title} max={limit('map', 'title')} error={errors.title} onChange={(title) => patch(node, onChange, { title }, 'title')} />
      </FormGroup>
      <FormGroup part="advanced" errors={errors} errorKeys={['height', 'zoom']}>
        <PixelField label={t('builderForms.common.height')} value={p.height} min={B6_LIMITS.mapHeight.min} max={B6_LIMITS.mapHeight.max} error={errors.height} onChange={(height) => patch(node, onChange, { height }, 'height')} />
        <ChoiceField
          label={t('builderForms.b6.map.zoom')}
          value={String(p.zoom)}
          error={errors.zoom}
          options={Array.from({ length: B6_LIMITS.mapZoom.max - B6_LIMITS.mapZoom.min + 1 }, (_, i) => {
            const z = B6_LIMITS.mapZoom.min + i
            return { value: String(z), label: z <= 6 ? t('builderForms.b6.map.zoom.country', { z }) : z <= 10 ? t('builderForms.b6.map.zoom.region', { z }) : z <= 13 ? t('builderForms.b6.map.zoom.city', { z }) : z <= 16 ? t('builderForms.b6.map.zoom.streets', { z }) : t('builderForms.b6.map.zoom.buildings', { z }) }
          })}
          onChange={(zoom) => patch(node, onChange, { zoom: Number(zoom) })}
        />
        <Note>{t('builderForms.b6.map.note')}</Note>
      </FormGroup>
      <Bangla {...props} fields={[{ name: 'query', label: t('builderForms.b4.contactBlock.address'), base: p.query }, { name: 'title', label: t('builderForms.b6.map.place'), base: p.title }]} />
    </FormGroups>
  )
}

/* ----------------------------------------------------------------------------------------------
 * Shop
 * -------------------------------------------------------------------------------------------- */

function CategoryPicker({ value, onChange, error }: { value: string | null; onChange: (id: string) => void; error?: string }) {
  const t = useT()
  const list = useCatalogList('categories')
  const categories = useMemo(() => flattenCategoryTree(list.data ?? []).filter((c) => c.is_active), [list.data])
  return (
    <FormField label={t('builderForms.b6.category.label')} error={error}>
      <Select value={value ?? undefined} onValueChange={onChange} disabled={list.isPending || categories.length === 0}>
        <SelectTrigger className="w-full" aria-label={t('builderForms.b6.category.label')}>
          <SelectValue placeholder={list.isPending ? t('builderForms.b6.category.loading') : categories.length === 0 ? t('builderForms.b6.category.none') : t('builderForms.b6.category.choose')} />
        </SelectTrigger>
        <SelectContent>
          {categories.map((c) => (
            <SelectItem key={c.id} value={c.id}>
              {'  '.repeat(c.depth)}
              {c.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </FormField>
  )
}

export function CategoryCardForm(props: B6FormProps<CategoryCardElement>) {
  const t = useT()
  const { node, onChange, errors } = props
  const p = node.props
  return (
    <FormGroups>
      <FormGroup part="content" errors={errors} errorKeys={['button_label', 'category_id', 'media_id', 'title']}>
        <CategoryPicker value={p.category_id} error={errors.category_id} onChange={(category_id) => patch(node, onChange, { category_id })} />
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-medium">{t('builderForms.b6.category.picture')}</span>
          <ImageChooser title={t('builderForms.b6.category.choosePicture')} value={p.media_id} error={errors.media_id} onChange={(media_id, ref) => patch(node, onChange, { media_id }, undefined, ref ? { [ref.id]: ref } : undefined)} />
          <Note>{t('builderForms.b6.category.pictureNote')}</Note>
        </div>
        <TextField label={t('builderForms.common.title')} hint={t('builderForms.b6.category.titleHint')} value={p.title ?? ''} max={limit('category_card', 'title')} error={errors.title} onChange={(title) => patch(node, onChange, { title: title === '' ? null : title }, 'title')} />
        <TextField label={t('builderForms.common.buttonText')} value={p.button_label} max={limit('category_card', 'button_label')} error={errors.button_label} onChange={(button_label) => patch(node, onChange, { button_label }, 'button_label')} />
      </FormGroup>
      <FormGroup part="advanced" errors={errors} errorKeys={['layout']}>
        <ChoiceField label={t('builderForms.b6.category.placement')} value={p.layout} error={errors.layout} options={[{ value: 'overlay', label: t('builderForms.b6.category.overlay') }, { value: 'below', label: t('builderForms.b6.category.below') }]} onChange={(layout) => patch(node, onChange, { layout })} />
        <Note>{t('builderForms.b6.category.note')}</Note>
      </FormGroup>
      <Bangla {...props} fields={[{ name: 'title', label: t('builderForms.common.title'), base: p.title ?? '' }, { name: 'button_label', label: t('builderForms.common.buttonText'), base: p.button_label }]} />
    </FormGroups>
  )
}

export function ProductSpotlightForm(props: B6FormProps<ProductSpotlightElement>) {
  const t = useT()
  const { node, onChange, errors } = props
  const p = node.props
  return (
    <div className="flex flex-col gap-4">
      <SingleProductPicker value={p.product_id} error={errors.product_id} onChange={(product_id) => patch(node, onChange, { product_id })} />
      <ChoiceField label={t('builderForms.b6.spotlight.placement')} value={p.layout} error={errors.layout} options={[{ value: 'image-left', label: t('builderForms.b6.spotlight.left') }, { value: 'image-right', label: t('builderForms.b6.spotlight.right') }]} onChange={(layout) => patch(node, onChange, { layout })} />
      <ToggleField label={t('builderForms.b6.spotlight.description')} checked={p.show_description} onChange={(show_description) => patch(node, onChange, { show_description })} />
      <TextField label={t('builderForms.b4.promo.badge')} hint={t('builderForms.b6.spotlight.badgeHint')} value={p.badge} max={limit('product_spotlight', 'badge')} error={errors.badge} onChange={(badge) => patch(node, onChange, { badge }, 'badge')} />
      <Note>{t('builderForms.b6.spotlight.note')}</Note>
      <Bangla {...props} fields={[{ name: 'badge', label: t('builderForms.b4.promo.badge'), base: p.badge }]} />
    </div>
  )
}

export function ShopTheLookForm(props: B6FormProps<ShopTheLookElement>) {
  const t = useT()
  const { node, onChange, errors } = props
  const p = node.props
  const [imageUrl, setImageUrl] = useState<string | null>(null)
  const hotspotErrors = Object.fromEntries(Object.entries(errors).filter(([k]) => k === 'hotspots' || k.startsWith('hotspots.')))
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">{t('builderForms.b6.look.photo')}</span>
        <ImageChooser
          title={t('builderForms.b6.look.choose')}
          value={p.media_id}
          error={errors.media_id}
          onChange={(media_id, ref) => {
            setImageUrl(ref?.url ?? null)
            patch(node, onChange, { media_id }, undefined, ref ? { [ref.id]: ref } : undefined)
          }}
        />
      </div>
      <TextField label={t('builderForms.b6.alt')} hint={t('builderForms.b6.altHint')} value={p.alt} max={limit('shop_the_look', 'alt')} error={errors.alt} onChange={(alt) => patch(node, onChange, { alt }, 'alt')} />
      <TextField label={t('builderForms.common.title')} hint={t('builderForms.b6.look.titleHint')} value={p.title} max={limit('shop_the_look', 'title')} error={errors.title} onChange={(title) => patch(node, onChange, { title }, 'title')} />
      <HotspotEditor
        mediaId={p.media_id}
        imageUrl={imageUrl}
        hotspots={p.hotspots}
        errors={hotspotErrors}
        onChange={(hotspots, change) => setList(node, onChange, 'hotspots', hotspots, change)}
      />
      <Note>{t('builderForms.b6.look.note')}</Note>
      <Bangla {...props} fields={[{ name: 'alt', label: t('builderForms.b6.alt'), base: p.alt }, { name: 'title', label: t('builderForms.common.title'), base: p.title }]} />
    </div>
  )
}

export function TrustBadgesForm(props: B6FormProps<TrustBadgesElement>) {
  const t = useT()
  const { node, onChange, errors, icons = ICON_NAMES } = props
  const p = node.props
  // B17: up to 8 badges, each may link to a page (e.g. the returns policy).
  const items = p.items
  return (
    <FormGroups>
      <FormGroup part="items" errors={errors} errorKeys={['items']}>
        <ItemList<TrustBadgeItem>
          label={t('builderForms.b6.list.badge')}
          noun={t('builderForms.noun.badge')}
          items={items}
          min={B6_LIMITS.trustBadges.min}
          max={B6_LIMITS.trustBadges.max}
          errors={errors}
          create={(id) => ({ id, icon: 'shield-check', title: 'New badge', text: '' })}
          summary={(item) => item.title}
          lead={(item) => <IconLead name={item.icon} />}
          onChange={(next, change) => setList(node, onChange, 'items', next, change)}
        >
          {(item, i, update) => {
            const e = itemErrors(errors, 'items', i)
            return (
              <>
                <TextField label={t('builderForms.common.title')} value={item.title} max={limit('trust_badges', 'items.*.title')} error={e.title} onChange={(title) => update({ title }, 'title')} />
                <TextField label={t('builderForms.common.text')} hint={t('builderForms.common.optional')} value={item.text} max={limit('trust_badges', 'items.*.text')} error={e.text} onChange={(text) => update({ text }, 'text')} />
                <IconPicker value={item.icon} icons={icons} error={e.icon} onChange={(icon) => update({ icon })} />
                <LinkField
                  label={t('builderForms.common.link')}
                  value={item.link?.url ?? null}
                  error={e.link ?? e['link.url']}
                  hint={t('builderForms.b6.badges.linkHint')}
                  onChange={(url) => setList(node, onChange, 'items', items.map((x) => (x.id === item.id ? withBadgeLink(x, url) : x)), { typing: `${item.id}.link` })}
                />
                <ItemBangla {...props} list="items" itemId={item.id} fields={[{ name: 'title', label: t('builderForms.common.title'), base: item.title }, { name: 'text', label: t('builderForms.common.text'), base: item.text }]} />
              </>
            )
          }}
        </ItemList>
      </FormGroup>
      <FormGroup part="advanced" errors={errors} errorKeys={['style']}>
        <ChoiceField label={t('builderForms.common.layout')} value={p.style} error={errors.style} options={[{ value: 'row', label: t('builderForms.b6.badges.row') }, { value: 'grid', label: t('builderForms.b6.badges.grid') }]} onChange={(style) => patch(node, onChange, { style })} />
      </FormGroup>
    </FormGroups>
  )
}

export function RecentlyViewedForm(props: B6FormProps<RecentlyViewedElement>) {
  const t = useT()
  const { node, onChange, errors } = props
  const p = node.props
  return (
    <div className="flex flex-col gap-4">
      <TextField label={t('builderForms.common.title')} value={p.title} max={limit('recently_viewed', 'title')} error={errors.title} onChange={(title) => patch(node, onChange, { title }, 'title')} />
      <PixelField label={t('builderForms.b6.recent.limit')} value={p.limit} min={B6_LIMITS.recentlyViewed.min} max={B6_LIMITS.recentlyViewed.max} hint={t('builderForms.b6.recent.limitHint', { min: B6_LIMITS.recentlyViewed.min, max: B6_LIMITS.recentlyViewed.max })} error={errors.limit} onChange={(limit) => patch(node, onChange, { limit }, 'limit')} />
      <Note>{t('builderForms.b6.recent.note')}</Note>
      <Bangla {...props} fields={[{ name: 'title', label: t('builderForms.common.title'), base: p.title }]} />
    </div>
  )
}

/* ----------------------------------------------------------------------------------------------
 * Motion
 * -------------------------------------------------------------------------------------------- */

export function MarqueeForm(props: B6FormProps<MarqueeElement>) {
  const t = useT()
  const { node, onChange, errors } = props
  const p = node.props
  return (
    <FormGroups>
      <FormGroup part="items" errors={errors} errorKeys={['items']}>
        <ItemList<MarqueeItem>
          label={t('builderForms.b6.list.text')}
          noun={t('builderForms.noun.text')}
          items={p.items}
          min={B6_LIMITS.marqueeItems.min}
          max={B6_LIMITS.marqueeItems.max}
          errors={errors}
          create={(id) => ({ id, text: 'New text' })}
          summary={(item) => item.text}
          onChange={(items, change) => setList(node, onChange, 'items', items, change)}
        >
          {(item, i, update) => (
            <>
              <TextField label={t('builderForms.common.text')} value={item.text} max={limit('marquee', 'items.*.text')} error={itemErrors(errors, 'items', i).text} onChange={(text) => update({ text }, 'text')} />
              <ItemBangla {...props} list="items" itemId={item.id} fields={[{ name: 'text', label: t('builderForms.common.text'), base: item.text }]} />
            </>
          )}
        </ItemList>
      </FormGroup>
      <FormGroup part="advanced" errors={errors} errorKeys={['direction', 'separator', 'speed']}>
        <ChoiceField label={t('builderForms.common.speed')} value={p.speed} error={errors.speed} options={speedOptions(t)} onChange={(speed) => patch(node, onChange, { speed })} />
        <ChoiceField label={t('builderForms.b4.menu.direction')} value={p.direction} error={errors.direction} options={[{ value: 'left', label: t('builderForms.b6.marquee.left') }, { value: 'right', label: t('builderForms.b6.marquee.right') }]} onChange={(direction) => patch(node, onChange, { direction })} />
        <ChoiceField
          label={t('builderForms.b6.marquee.separator')}
          value={p.separator}
          error={errors.separator}
          options={[{ value: 'dot', label: t('builderForms.b6.marquee.dot') }, { value: 'star', label: t('builderForms.b6.marquee.star') }, { value: 'leaf', label: t('builderForms.b6.marquee.leaf') }, { value: 'none', label: t('builderForms.b6.marquee.none') }]}
          onChange={(separator) => patch(node, onChange, { separator })}
        />
        <Note>{t('builderForms.b6.marquee.note')}</Note>
      </FormGroup>
    </FormGroups>
  )
}

/** The B6 form for a node, or null for other types. */
export function B6Form(props: B6FormProps<Element>) {
  const pass = <N,>() => props as unknown as B6FormProps<N>
  switch (props.node.type) {
    case 'accordion':
      return <AccordionForm {...pass<AccordionElement>()} />
    case 'tabs':
      return <TabsForm {...pass<TabsElement>()} />
    case 'icon_box':
      return <IconBoxForm {...pass<IconBoxElement>()} />
    case 'icon_list':
      return <IconListForm {...pass<IconListElement>()} />
    case 'quote':
      return <QuoteForm {...pass<QuoteElement>()} />
    case 'notice':
      return <NoticeForm {...pass<NoticeElement>()} />
    case 'counter':
      return <CounterForm {...pass<CounterElement>()} />
    case 'steps':
      return <StepsForm {...pass<StepsElement>()} />
    case 'chart':
      return <ChartForm {...pass<ChartElementNode>()} />
    case 'gallery':
      return <GalleryForm {...pass<GalleryElement>()} />
    case 'image_carousel':
      return <ImageCarouselForm {...pass<ImageCarouselElement>()} />
    case 'logo_carousel':
      return <LogoCarouselForm {...pass<LogoCarouselElement>()} />
    case 'map':
      return <MapForm {...pass<MapElement>()} />
    case 'category_card':
      return <CategoryCardForm {...pass<CategoryCardElement>()} />
    case 'product_spotlight':
      return <ProductSpotlightForm {...pass<ProductSpotlightElement>()} />
    case 'shop_the_look':
      return <ShopTheLookForm {...pass<ShopTheLookElement>()} />
    case 'trust_badges':
      return <TrustBadgesForm {...pass<TrustBadgesElement>()} />
    case 'recently_viewed':
      return <RecentlyViewedForm {...pass<RecentlyViewedElement>()} />
    case 'marquee':
      return <MarqueeForm {...pass<MarqueeElement>()} />
    default:
      return null
  }
}

