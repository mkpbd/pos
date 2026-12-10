/*
 * Content tab forms of the B8a selling blocks (contract §1): pricing table (plans with their
 * features), before / after, comparison table (columns + the rows grid), flash sale bar and bundle.
 * Lists use ItemList (add / remove / duplicate / reorder); every item has its own Bangla fields
 * (`<list>.<item_id>.<field>`, nested `plans.<plan_id>.features.<feature_id>.text`).
 * The trust & people forms live in ./b8a-people-forms.tsx.
 */

import { useId, useState } from 'react'
import { CheckIcon, ImageIcon, XIcon } from 'lucide-react'
import { FormField } from '@/components/common/form-field'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ProductSearchAdder } from '@/features/online-catalog/components/ordered-picker'
import { useProductNames } from '@/features/products/api'
import type { AdminTranslate } from '@/i18n/types'
import { useT } from '@/i18n/use-i18n'
import type {
  BeforeAfterElement,
  BeforeAfterImage,
  BundleElement,
  BundleItem,
  ComparisonColumn,
  ComparisonTableElement,
  Element,
  FlashSaleBarElement,
  PricingFeature,
  PricingPlan,
  PricingTableElement,
} from '@/storefront/builder/types'
import { B8A_LIMITS, B8A_TEXT_LIMITS } from '@/storefront/builder/validate'
import { moveItemTranslations, type ItemListChange } from './b6-model'
import { cellTranslationsForColumns, parseMoney, rowsForColumns } from './b8a-model'
import { B8aPeopleForm } from './b8a-people-forms'
import { ComparisonGrid } from './comparison-grid'
import { DataStateHint } from './data-hint'
import { FieldError, ImageChooser, LinkField } from './fields'
import { Bangla, ItemBangla, Note, NumberField } from './form-kit'
import { itemErrors, limitIn, patch, setList, type ElementFormProps } from './form-model'
import { ItemList } from './item-list'
import { ChoiceField, PromotionPicker, SingleProductPicker, TextField, ToggleField } from './pickers'
import { FormGroup, FormGroups } from './inspector-group'

export type B8aFormProps<N> = ElementFormProps<N>

const TEXT = B8A_TEXT_LIMITS as Record<string, Record<string, number>>
const limit = (type: string, field: string) => limitIn(TEXT, type, field)

/* ----------------------------------------------------------------------------------------------
 * Small fields
 * -------------------------------------------------------------------------------------------- */

/**
 * A price typed the way shop owners write it (1250, ১,২৫০, ৳ 99.50). Stored as a NUMERIC string
 * when it is one; otherwise the field keeps the text and says what is wrong.
 */
export function MoneyField({ label, value, onChange, error, hint }: { label: string; value: string | null; onChange: (value: string) => void; error?: string; hint?: string }) {
  const t = useT()
  const [text, setText] = useState(value ?? '')
  const [seen, setSeen] = useState(value)
  if (seen !== value) {
    setSeen(value)
    if (value !== null && parseMoney(text) !== value) setText(value)
  }
  const local = text.trim() === '' ? t('builderForms.b8a.money.empty') : parseMoney(text) === null ? t('builderForms.b8a.money.invalid') : undefined
  return (
    <FormField label={label} error={local ?? error} hint={hint}>
      <Input
        inputMode="decimal"
        value={text}
        placeholder="1250"
        onChange={(e) => {
          setText(e.target.value)
          const money = parseMoney(e.target.value)
          if (money !== null) onChange(money)
        }}
      />
    </FormField>
  )
}

/** An optional button (`null | {label, url}`): a switch, then its text and where it leads. */
function ButtonFields({ value, onChange, errors, labelMax, hint, defaultLabel }: {
  value: { label: string; url: string } | null
  onChange: (value: { label: string; url: string } | null, typing?: string) => void
  errors: Record<string, string | undefined>
  labelMax: number
  hint?: string
  defaultLabel: string
}) {
  const t = useT()
  return (
    <div className="flex flex-col gap-3">
      <ToggleField label={t('builderForms.b8a.button.show')} hint={hint} checked={value !== null} onChange={(on) => onChange(on ? { label: defaultLabel, url: '/shop' } : null)} />
      {value !== null && (
        <>
          <TextField label={t('builderForms.common.buttonText')} value={value.label} max={labelMax} error={errors.label} onChange={(label) => onChange({ ...value, label }, 'label')} />
          <LinkField label={t('builderForms.b8a.button.leadsTo')} required value={value.url} error={errors.url} onChange={(url) => onChange({ ...value, url: url ?? '' }, 'url')} />
        </>
      )}
    </div>
  )
}

/** An optional product (null = none): the chosen product with "Remove", or a search to choose one. */
export function OptionalProductPicker({ value, onChange, label, hint, error }: { value: string | null; onChange: (id: string | null) => void; label: string; hint?: string; error?: string }) {
  const t = useT()
  const names = useProductNames(value ? [value] : [])
  const found = value ? names.get(value) : undefined
  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm font-medium">{label}</span>
      {value && (
        <div className="flex items-center gap-3 rounded-md border p-2" data-testid="chosen-product">
          <span className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded border bg-muted">
            {found?.image_url ? <img src={found.image_url} alt="" className="size-full object-cover" /> : <ImageIcon className="size-4 text-muted-foreground" aria-hidden />}
          </span>
          <span className="min-w-0 flex-1 truncate text-sm">{found?.name ?? t('builderForms.b8a.product.loading')}</span>
          <Button type="button" variant="ghost" size="sm" onClick={() => onChange(null)}>
            <XIcon data-icon="inline-start" /> {t('builderForms.b8a.product.remove')}
          </Button>
        </div>
      )}
      <ProductSearchAdder label={value ? t('builderForms.b8a.product.change') : t('builderForms.b8a.product.choose')} exclude={value ? [value] : []} onPick={(item) => onChange(item.id)} />
      <FieldError message={error} />
      {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
    </div>
  )
}

/* ----------------------------------------------------------------------------------------------
 * Pricing table
 * -------------------------------------------------------------------------------------------- */

const priceModes = (t: AdminTranslate) =>
  [
    { value: 'amount', label: t('builderForms.b8a.priceMode.amount') },
    { value: 'text', label: t('builderForms.b8a.priceMode.text') },
  ] as const

function FeatureLead({ included }: { included: boolean }) {
  const t = useT()
  return included ? (
    <CheckIcon role="img" className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-label={t('builderForms.b8a.feature.included')} />
  ) : (
    <XIcon role="img" className="size-4 shrink-0 text-muted-foreground" aria-label={t('builderForms.b8a.feature.notIncluded')} />
  )
}

export function PricingTableForm(props: B8aFormProps<PricingTableElement>) {
  const t = useT()
  const { node, onChange, errors } = props
  const p = node.props
  const L = (field: string) => limit('pricing_table', `plans.*.${field}`)

  /** A plan's features changed: write them and move their Bangla texts (`plans.<id>.features.<fid>.text`). */
  const setFeatures = (planId: string, features: PricingFeature[], change?: ItemListChange) => {
    const plans = p.plans.map((plan) => (plan.id === planId ? { ...plan, features } : plan))
    onChange(
      { ...node, props: { ...p, plans }, translations: moveItemTranslations(node.translations, `plans.${planId}.features`, change) },
      change?.typing ? { coalesceKey: `${node.id}:plans:${planId}:features:${change.typing}` } : undefined,
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <ItemList<PricingPlan>
        label={t('builderForms.b8a.list.plans')}
        noun={t('builderForms.noun.plan')}
        items={p.plans}
        min={B8A_LIMITS.plans.min}
        max={B8A_LIMITS.plans.max}
        errors={errors}
        errorPrefix="plans"
        create={(id) => ({ id, name: 'New plan', price: '0', price_text: '', period: '/month', description: '', features: [{ id: 'i_first1', text: 'What’s included', included: true }], button: null, highlighted: false, badge: '' })}
        summary={(plan) => [plan.name, plan.price !== null ? plan.price : plan.price_text].filter(Boolean).join(' · ') + (plan.highlighted ? ' ★' : '')}
        onChange={(plans, change) => setList(node, onChange, 'plans', plans, change)}
      >
        {(plan, i, update) => {
          const e = itemErrors(errors, 'plans', i)
          const mode = plan.price === null ? 'text' : 'amount'
          return (
            <>
              <TextField label={t('builderForms.b8a.plan.name')} value={plan.name} max={L('name')} error={e.name} onChange={(name) => update({ name }, 'name')} />
              <ChoiceField
                label={t('builderForms.b8a.plan.show')}
                value={mode}
                options={priceModes(t)}
                onChange={(next) => update(next === 'text' ? { price: null, price_text: plan.price_text || 'Free' } : { price: '0' })}
              />
              {plan.price !== null ? (
                <MoneyField label={t('builderForms.b8a.plan.price')} hint={t('builderForms.b8a.plan.priceHint')} value={plan.price} error={e.price} onChange={(price) => update({ price }, 'price')} />
              ) : (
                <TextField label={t('builderForms.b8a.plan.priceText')} placeholder={t('builderForms.b8a.plan.priceTextPlaceholder')} value={plan.price_text} max={L('price_text')} error={e.price_text} onChange={(price_text) => update({ price_text }, 'price_text')} />
              )}
              <TextField label={t('builderForms.b8a.plan.period')} hint={t('builderForms.b8a.plan.periodHint')} value={plan.period} max={L('period')} error={e.period} onChange={(period) => update({ period }, 'period')} />
              <TextField label={t('builderForms.b6.chart.description')} multiline hint={t('builderForms.b8a.plan.descriptionHint')} value={plan.description} max={L('description')} error={e.description} onChange={(description) => update({ description }, 'description')} />
              <ItemList<PricingFeature>
                label={t('builderForms.b8a.list.features')}
                noun={t('builderForms.noun.feature')}
                items={plan.features}
                min={B8A_LIMITS.planFeatures.min}
                max={B8A_LIMITS.planFeatures.max}
                errors={e}
                errorPrefix="features"
                create={(id) => ({ id, text: 'New feature', included: true })}
                summary={(feature) => feature.text}
                lead={(feature) => <FeatureLead included={feature.included} />}
                onChange={(features, change) => setFeatures(plan.id, features, change)}
              >
                {(feature, f, updateFeature) => {
                  const fe = itemErrors(e, 'features', f)
                  return (
                    <>
                      <TextField label={t('builderForms.b8a.feature')} value={feature.text} max={L('features.*.text')} error={fe.text} onChange={(text) => updateFeature({ text }, 'text')} />
                      <ToggleField
                        label={feature.included ? t('builderForms.b8a.feature.included') : t('builderForms.b8a.feature.notIncluded')}
                        hint={t('builderForms.b8a.feature.hint')}
                        checked={feature.included}
                        onChange={(included) => updateFeature({ included })}
                      />
                      <ItemBangla {...props} list={`plans.${plan.id}.features`} itemId={feature.id} fields={[{ name: 'text', label: t('builderForms.b8a.feature'), base: feature.text }]} />
                    </>
                  )
                }}
              </ItemList>
              <ButtonFields
                value={plan.button}
                defaultLabel="Choose"
                labelMax={L('button.label')}
                errors={{ label: e['button.label'], url: e['button.url'] ?? e.button }}
                onChange={(button, typing) => update({ button }, typing ? `button.${typing}` : undefined)}
              />
              <ToggleField label={t('builderForms.b8a.plan.highlight')} hint={t('builderForms.b8a.plan.highlightHint')} checked={plan.highlighted} onChange={(highlighted) => update({ highlighted })} />
              <TextField label={t('builderForms.b4.promo.badge')} hint={t('builderForms.b8a.plan.badgeHint')} value={plan.badge} max={L('badge')} error={e.badge} onChange={(badge) => update({ badge }, 'badge')} />
              <ItemBangla
                {...props}
                list="plans"
                itemId={plan.id}
                fields={[
                  { name: 'name', label: t('builderForms.b8a.plan.name'), base: plan.name },
                  ...(plan.price === null ? [{ name: 'price_text', label: t('builderForms.b8a.plan.priceText'), base: plan.price_text }] : []),
                  { name: 'period', label: t('builderForms.b8a.plan.period'), base: plan.period },
                  { name: 'description', label: t('builderForms.b6.chart.description'), base: plan.description, kind: 'textarea' as const },
                  ...(plan.button ? [{ name: 'button.label', label: t('builderForms.common.buttonText'), base: plan.button.label }] : []),
                  { name: 'badge', label: t('builderForms.b4.promo.badge'), base: plan.badge },
                ]}
              />
            </>
          )
        }}
      </ItemList>
      <Note>{t('builderForms.b8a.pricing.note')}</Note>
    </div>
  )
}

/* ----------------------------------------------------------------------------------------------
 * Before / after
 * -------------------------------------------------------------------------------------------- */

function SideFields({ side, value, label, onChange, errors, alt }: {
  side: 'before' | 'after'
  value: BeforeAfterImage
  label: string
  alt: number
  onChange: (value: BeforeAfterImage, typing?: string, media?: Parameters<Parameters<typeof ImageChooser>[0]['onChange']>[1]) => void
  errors: Record<string, string>
}) {
  const t = useT()
  return (
    <fieldset className="flex flex-col gap-3 rounded-md border p-3" data-testid={`side-${side}`}>
      <legend className="px-1 text-sm font-medium">{label}</legend>
      <ImageChooser title={t(`builderForms.b8a.side.choose.${side}`)} value={value.media_id} error={errors[`${side}.media_id`] ?? errors[side]} onChange={(media_id, ref) => onChange({ ...value, media_id }, undefined, ref)} />
      <TextField label={t('builderForms.b6.alt')} hint={t('builderForms.b8a.side.altHint')} value={value.alt} max={alt} error={errors[`${side}.alt`]} onChange={(text) => onChange({ ...value, alt: text }, 'alt')} />
    </fieldset>
  )
}

export function BeforeAfterForm(props: B8aFormProps<BeforeAfterElement>) {
  const t = useT()
  const { node, onChange, errors } = props
  const p = node.props
  const id = useId()
  const L = (field: string) => limit('before_after', field)
  const side = (key: 'before' | 'after') => (value: BeforeAfterImage, typing?: string, ref?: { id: string } & Record<string, unknown>) =>
    patch(node, onChange, { [key]: value } as Partial<BeforeAfterElement['props']>, typing ? `${key}.${typing}` : undefined, ref ? { [ref.id]: ref as never } : undefined)
  return (
    <FormGroups>
      <FormGroup part="content" errors={errors} errorKeys={['after_label', 'before_label', 'start']}>
        <SideFields side="before" label={t('builderForms.b6.counter.before')} value={p.before} alt={L('before.alt')} errors={errors} onChange={side('before')} />
        <SideFields side="after" label={t('builderForms.b6.counter.after')} value={p.after} alt={L('after.alt')} errors={errors} onChange={side('after')} />
        <div className="grid grid-cols-2 gap-2">
          <TextField label={t('builderForms.b8a.ba.beforeLabel')} value={p.before_label} max={L('before_label')} error={errors.before_label} onChange={(before_label) => patch(node, onChange, { before_label }, 'before_label')} />
          <TextField label={t('builderForms.b8a.ba.afterLabel')} value={p.after_label} max={L('after_label')} error={errors.after_label} onChange={(after_label) => patch(node, onChange, { after_label }, 'after_label')} />
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${id}-start`}>{t('builderForms.b8a.ba.start')}</Label>
          <div className="flex items-center gap-3">
            <input
              id={`${id}-start`}
              type="range"
              min={B8A_LIMITS.beforeAfterStart.min}
              max={B8A_LIMITS.beforeAfterStart.max}
              step={1}
              value={p.start}
              aria-valuetext={`${p.start} %`}
              className="flex-1 accent-primary"
              onChange={(e) => patch(node, onChange, { start: Number(e.target.value) }, 'start')}
            />
            <output htmlFor={`${id}-start`} className="w-12 text-right text-sm tabular-nums">{p.start} %</output>
          </div>
          <p className="text-sm text-muted-foreground">{t('builderForms.b8a.ba.startHint')}</p>
          <FieldError message={errors.start} />
        </div>
      </FormGroup>
      <FormGroup part="advanced" errors={errors} errorKeys={['aspect', 'orientation']}>
        <ChoiceField
          label={t('builderForms.b8a.ba.orientation')}
          value={p.orientation}
          error={errors.orientation}
          options={[{ value: 'horizontal', label: t('builderForms.b8a.ba.horizontal') }, { value: 'vertical', label: t('builderForms.b8a.ba.vertical') }]}
          onChange={(orientation) => patch(node, onChange, { orientation })}
        />
        <ChoiceField
          label={t('builderForms.common.shape')}
          value={p.aspect}
          error={errors.aspect}
          options={[{ value: '1:1', label: t('builderForms.b4.video.aspect.square') }, { value: '4:3', label: t('builderForms.b6.aspect.landscape') }, { value: '3:2', label: t('builderForms.b8a.ba.photo') }, { value: '16:9', label: t('builderForms.b4.video.aspect.wide') }]}
          onChange={(aspect) => patch(node, onChange, { aspect })}
        />
        <Note>{t('builderForms.b8a.ba.note')}</Note>
      </FormGroup>
      <Bangla
        {...props}
        fields={[
          { name: 'before.alt', label: t('builderForms.b8a.ba.beforeAlt'), base: p.before.alt },
          { name: 'after.alt', label: t('builderForms.b8a.ba.afterAlt'), base: p.after.alt },
          { name: 'before_label', label: t('builderForms.b8a.ba.beforeLabel'), base: p.before_label },
          { name: 'after_label', label: t('builderForms.b8a.ba.afterLabel'), base: p.after_label },
        ]}
      />
    </FormGroups>
  )
}

/* ----------------------------------------------------------------------------------------------
 * Comparison table
 * -------------------------------------------------------------------------------------------- */

export function ComparisonTableForm(props: B8aFormProps<ComparisonTableElement>) {
  const t = useT()
  const { node, onChange, errors } = props
  const p = node.props
  const L = (field: string) => limit('comparison_table', field)
  const rowErrors = Object.fromEntries(Object.entries(errors).filter(([k]) => k === 'rows' || k.startsWith('rows.')))

  const setColumns = (columns: ComparisonColumn[], change?: ItemListChange) => {
    const rows = rowsForColumns(p.rows, columns.map((c) => c.id), change)
    const translations = cellTranslationsForColumns(moveItemTranslations(node.translations, 'columns', change), change)
    onChange({ ...node, props: { ...p, columns, rows }, translations }, change?.typing ? { coalesceKey: `${node.id}:columns:${change.typing}` } : undefined)
  }

  return (
    <FormGroups>
      <FormGroup part="items" errors={errors} errorKeys={['columns']}>
        <ItemList<ComparisonColumn>
          label={t('builderForms.b8a.list.columns')}
          noun={t('builderForms.noun.column')}
          items={p.columns}
          min={B8A_LIMITS.comparisonColumns.min}
          max={B8A_LIMITS.comparisonColumns.max}
          errors={errors}
          errorPrefix="columns"
          create={(id) => ({ id, title: 'New column', product_id: null, highlighted: false })}
          summary={(column) => column.title + (column.highlighted ? ' ★' : '')}
          onChange={setColumns}
        >
          {(column, i, update) => {
            const e = itemErrors(errors, 'columns', i)
            return (
              <>
                <TextField label={t('builderForms.b8a.column.title')} hint={t('builderForms.b8a.column.titleHint')} value={column.title} max={L('columns.*.title')} error={e.title} onChange={(title) => update({ title }, 'title')} />
                <OptionalProductPicker
                  label={t('builderForms.b8a.column.product')}
                  hint={t('builderForms.b8a.column.productHint')}
                  value={column.product_id}
                  error={e.product_id}
                  onChange={(product_id) => update({ product_id })}
                />
                <ToggleField label={t('builderForms.b8a.column.highlight')} checked={column.highlighted} onChange={(highlighted) => update({ highlighted })} />
                <ItemBangla {...props} list="columns" itemId={column.id} fields={[{ name: 'title', label: t('builderForms.b8a.column.title'), base: column.title }]} />
              </>
            )
          }}
        </ItemList>
      </FormGroup>
      <FormGroup part="content" errors={errors} errorKeys={['rows']}>
        {!props.setup && <DataStateHint node={node} />}
        <ComparisonGrid
          columns={p.columns}
          rows={p.rows}
          errors={rowErrors}
          limits={B8A_LIMITS.comparisonRows}
          textLimits={{ label: L('rows.*.label'), cell: L('rows.*.cells.*.text') }}
          onChange={(rows, change) => setList(node, onChange, 'rows', rows, change)}
        />
      </FormGroup>
      <FormGroup part="advanced" errors={errors} errorKeys={[]}>
        <ToggleField label={t('builderForms.b8a.comparison.prices')} hint={t('builderForms.b8a.comparison.linkedHint')} checked={p.show_prices} onChange={(show_prices) => patch(node, onChange, { show_prices })} />
        <ToggleField label={t('builderForms.b8a.comparison.buttons')} hint={t('builderForms.b8a.comparison.linkedHint')} checked={p.show_buttons} onChange={(show_buttons) => patch(node, onChange, { show_buttons })} />
      </FormGroup>
      <Bangla
        {...props}
        fields={p.rows.flatMap((row, r) => [
          { name: `rows.${row.id}.label`, label: t('builderForms.b8a.comparison.rowFeature', { n: r + 1 }), base: row.label },
          ...p.columns
            .filter((column) => row.cells[column.id]?.kind === 'text')
            .map((column) => ({ name: `rows.${row.id}.cells.${column.id}.text`, label: t('builderForms.b8a.comparison.rowCell', { n: r + 1, column: column.title || t('builderForms.b8a.comparison.column') }), base: row.cells[column.id]!.text })),
        ])}
      />
    </FormGroups>
  )
}

/* ----------------------------------------------------------------------------------------------
 * Flash sale bar
 * -------------------------------------------------------------------------------------------- */

export function FlashSaleBarForm(props: B8aFormProps<FlashSaleBarElement>) {
  const t = useT()
  const { node, onChange, errors } = props
  const p = node.props
  const L = (field: string) => limit('flash_sale_bar', field)
  const [choose, setChoose] = useState(p.promotion_id !== null)
  return (
    <div className="flex flex-col gap-4">
      <ChoiceField
        label={t('builderForms.b8a.flash.which')}
        value={choose ? 'chosen' : 'auto'}
        hint={choose ? undefined : t('builderForms.b8a.flash.autoHint')}
        options={[{ value: 'auto', label: t('builderForms.b8a.flash.auto') }, { value: 'chosen', label: t('builderForms.b8a.flash.chosen') }]}
        onChange={(mode) => {
          setChoose(mode === 'chosen')
          if (mode === 'auto') patch(node, onChange, { promotion_id: null })
        }}
      />
      {choose && <PromotionPicker kind="countdown" label={t('builderForms.b4.countdown.sale')} value={p.promotion_id} error={errors.promotion_id} onChange={(promotion_id) => patch(node, onChange, { promotion_id })} />}
      {!props.setup && <DataStateHint node={node} />}
      <TextField label={t('builderForms.common.title')} value={p.title} max={L('title')} error={errors.title} onChange={(title) => patch(node, onChange, { title }, 'title')} />
      <TextField label={t('builderForms.common.text')} multiline hint={t('builderForms.b8a.flash.textHint')} value={p.text} max={L('text')} error={errors.text} onChange={(text) => patch(node, onChange, { text }, 'text')} />
      <ToggleField label={t('builderForms.b8a.flash.products')} checked={p.show_products} onChange={(show_products) => patch(node, onChange, { show_products })} />
      {p.show_products && (
        <NumberField
          label={t('builderForms.b6.recent.limit')}
          value={p.product_limit}
          min={B8A_LIMITS.flashSaleProducts.min}
          max={B8A_LIMITS.flashSaleProducts.max}
          hint={t('builderForms.common.range', { min: B8A_LIMITS.flashSaleProducts.min, max: B8A_LIMITS.flashSaleProducts.max })}
          error={errors.product_limit}
          onChange={(product_limit) => patch(node, onChange, { product_limit }, 'product_limit')}
        />
      )}
      <ChoiceField label={t('builderForms.common.look')} value={p.style} error={errors.style} options={[{ value: 'bar', label: t('builderForms.b8a.flash.bar') }, { value: 'card', label: t('builderForms.b8a.flash.card') }]} onChange={(style) => patch(node, onChange, { style })} />
      <ButtonFields
        value={p.button}
        defaultLabel="Shop the sale"
        labelMax={L('button.label')}
        errors={{ label: errors['button.label'], url: errors['button.url'] ?? errors.button }}
        onChange={(button, typing) => patch(node, onChange, { button }, typing ? `button.${typing}` : undefined)}
      />
      <Note>{t('builderForms.b8a.flash.note')}</Note>
      <Bangla
        {...props}
        fields={[
          { name: 'title', label: t('builderForms.common.title'), base: p.title },
          { name: 'text', label: t('builderForms.common.text'), base: p.text, kind: 'textarea' },
          ...(p.button ? [{ name: 'button.label', label: t('builderForms.common.buttonText'), base: p.button.label }] : []),
        ]}
      />
    </div>
  )
}

/* ----------------------------------------------------------------------------------------------
 * Bundle
 * -------------------------------------------------------------------------------------------- */

export function BundleForm(props: B8aFormProps<BundleElement>) {
  const t = useT()
  const { node, onChange, errors } = props
  const p = node.props
  const L = (field: string) => limit('bundle', field)
  const names = useProductNames(p.items.map((i) => i.product_id).filter(Boolean))
  return (
    <FormGroups>
      <FormGroup part="items" errors={errors} errorKeys={['items']}>
        <ItemList<BundleItem>
          label={t('builderForms.b8a.list.products')}
          noun={t('builderForms.noun.product')}
          items={p.items}
          min={B8A_LIMITS.bundleItems.min}
          max={B8A_LIMITS.bundleItems.max}
          errors={errors}
          create={(id) => ({ id, product_id: '' })}
          summary={(item, i) => (item.product_id ? (names.get(item.product_id)?.name ?? t('builderForms.b8a.product.loading')) : t('builderForms.b8a.bundle.notChosen', { n: i + 1 }))}
          lead={(item) => {
            const image = item.product_id ? names.get(item.product_id)?.image_url : null
            return (
              <span className="flex size-7 shrink-0 items-center justify-center overflow-hidden rounded border bg-muted">
                {image ? <img src={image} alt="" className="size-full object-cover" /> : null}
              </span>
            )
          }}
          onChange={(items, change) => setList(node, onChange, 'items', items, change)}
        >
          {(item, i, update) => (
            <SingleProductPicker value={item.product_id || null} error={itemErrors(errors, 'items', i).product_id} onChange={(product_id) => update({ product_id })} />
          )}
        </ItemList>
      </FormGroup>
      <FormGroup part="content" errors={errors} errorKeys={['button_label', 'text', 'title']}>
        {!props.setup && <DataStateHint node={node} />}
        <TextField label={t('builderForms.common.title')} value={p.title} max={L('title')} error={errors.title} onChange={(title) => patch(node, onChange, { title }, 'title')} />
        <TextField label={t('builderForms.common.text')} multiline hint={t('builderForms.b8a.bundle.textHint')} value={p.text} max={L('text')} error={errors.text} onChange={(text) => patch(node, onChange, { text }, 'text')} />
        <TextField label={t('builderForms.common.buttonText')} value={p.button_label} max={L('button_label')} error={errors.button_label} onChange={(button_label) => patch(node, onChange, { button_label }, 'button_label')} />
        <Note>
          {t('builderForms.b8a.bundle.note')}
        </Note>
      </FormGroup>
      <Bangla
        {...props}
        fields={[
          { name: 'title', label: t('builderForms.common.title'), base: p.title },
          { name: 'text', label: t('builderForms.common.text'), base: p.text, kind: 'textarea' },
          { name: 'button_label', label: t('builderForms.common.buttonText'), base: p.button_label },
        ]}
      />
    </FormGroups>
  )
}

/** The B8a form for a node, or null for other types. */
export function B8aForm(props: B8aFormProps<Element>) {
  const pass = <N,>() => props as unknown as B8aFormProps<N>
  switch (props.node.type) {
    case 'pricing_table':
      return <PricingTableForm {...pass<PricingTableElement>()} />
    case 'before_after':
      return <BeforeAfterForm {...pass<BeforeAfterElement>()} />
    case 'comparison_table':
      return <ComparisonTableForm {...pass<ComparisonTableElement>()} />
    case 'flash_sale_bar':
      return <FlashSaleBarForm {...pass<FlashSaleBarElement>()} />
    case 'bundle':
      return <BundleForm {...pass<BundleElement>()} />
    default:
      return <B8aPeopleForm {...props} />
  }
}
