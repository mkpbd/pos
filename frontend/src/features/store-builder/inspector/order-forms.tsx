/*
 * OP1: Content tab forms of the order page's own parts — heading, box, what the part shows (its
 * entries in the store's order and words, left out or put back, with lines of text of its own
 * between them) and each part's switches. The order itself — what was bought, what it cost, how to
 * pay — stays the store's. Rules: ./order-model.ts.
 */

import { EyeOffIcon, PlusIcon, RectangleHorizontalIcon, Trash2Icon, TypeIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useT } from '@/i18n/use-i18n'
import {
  isStandardOrderField,
  ORDER_FIXED_FIELDS,
  ORDER_LINES_MAX,
  ORDER_PART_TEXT,
  ORDER_WORDLESS_FIELDS,
  type OrderAddressProps,
  type OrderCardProps,
  type OrderHeadingProps,
  type OrderItemsProps,
  type OrderPartField,
  type OrderPartType,
  type OrderTimelineProps,
  type OrderTotalsProps,
} from '@/storefront/builder/templates/order-parts'
import type { Element } from '@/storefront/builder/types'
import { newItemId } from './b6-model'
import { PART_BOXES } from './checkout-model'
import { Bangla, ItemBangla, Note, type BanglaField } from './form-kit'
import { itemErrors, patch, setList, type AnyElement, type ElementFormProps } from './form-model'
import { FormGroup, FormGroups } from './inspector-group'
import { ItemAction, ItemList } from './item-list'
import { revealItem, useItemReveal } from './item-reveal'
import { ORDER_ALIGNS, orderEntryName, takesDetails } from './order-model'
import { OwnAccentField } from './own-accent-field'
import { ChoiceField, TextField, ToggleField } from './pickers'

type AllProps = Partial<OrderHeadingProps & OrderItemsProps & OrderTotalsProps & OrderAddressProps & OrderTimelineProps> & Pick<OrderCardProps, 'box' | 'fields'>
type PartNode = AnyElement & { props: AllProps & Record<string, unknown> }
type PartFormProps = ElementFormProps<PartNode>

const T = ORDER_PART_TEXT
const TOTALS = ['subtotal_label', 'tax_label', 'delivery_label', 'total_label'] as const
const ITEM_SWITCHES = ['show_image', 'show_variant', 'show_sku', 'show_quantity'] as const

/** What the part shows: its entries in order, each reworded, left out or put back; own lines added and removed. */
function Entries(props: PartFormProps) {
  const t = useT()
  const { node, onChange, errors } = props
  const type = node.type as OrderPartType
  const fields = node.props.fields
  // A click on an entry of the canvas opens its card.
  const reveal = useItemReveal(node.id)
  const own = (field: OrderPartField) => !isStandardOrderField(type, field.id)
  const full = fields.filter(own).length >= ORDER_LINES_MAX
  const addLine = () => {
    const line: OrderPartField = { id: newItemId(fields, 'f'), label: t('builderForms.op.newLine'), hidden: false }
    setList(node, onChange, 'fields', [...fields, line])
    revealItem(node.id, line.id)
  }
  const action = (field: OrderPartField) => {
    if (ORDER_FIXED_FIELDS.includes(field.id)) return null
    const name = orderEntryName(type, field)
    if (own(field)) {
      return (
        <ItemAction label={t('builderForms.cb.removeField', { name })} onClick={() => setList(node, onChange, 'fields', fields.filter((other) => other.id !== field.id), { removed: field.id })}>
          <Trash2Icon />
        </ItemAction>
      )
    }
    return (
      <ItemAction label={t(field.hidden ? 'builderForms.cb.putBackField' : 'builderForms.cb.removeField', { name })} onClick={() => setList(node, onChange, 'fields', fields.map((other) => (other.id === field.id ? { ...other, hidden: !field.hidden } : other)))}>
        {field.hidden ? <PlusIcon /> : <Trash2Icon />}
      </ItemAction>
    )
  }
  return (
    <>
      <Note>{t('builderForms.op.fieldsNote')}</Note>
      <ItemList<OrderPartField>
        fixed
        action={action}
        reveal={reveal}
        label={t('builderForms.op.fields')}
        noun={t('builderForms.op.noun')}
        items={fields}
        min={fields.length}
        max={fields.length}
        errors={errors}
        errorPrefix="fields"
        create={() => fields[0]!}
        summary={(field) => field.label.trim() || orderEntryName(type, field)}
        lead={(field) =>
          field.hidden ? (
            <EyeOffIcon role="img" aria-label={t('builderForms.cb.leftOut')} className="size-4 shrink-0 text-muted-foreground" />
          ) : own(field) ? (
            <TypeIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          ) : (
            <RectangleHorizontalIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          )
        }
        onChange={(next, change) => setList(node, onChange, 'fields', next, change)}
      >
        {(field, i, update) => {
          if (ORDER_WORDLESS_FIELDS.includes(field.id)) return <Note>{t(field.id === 'status' ? 'builderForms.op.statusNote' : 'builderForms.op.fixedNote')}</Note>
          const label = own(field) ? t('builderForms.op.line') : t('builderForms.op.words')
          return (
            <>
              <TextField
                label={label}
                multiline={own(field) || field.id === 'text'}
                hint={[...(own(field) ? [] : [t('builderForms.cb.standardWords')]), ...(takesDetails(type, field.id) ? [t('builderForms.op.details')] : [])].join(' ')}
                value={field.label}
                max={T.field}
                error={itemErrors(errors, 'fields', i).label}
                onChange={(value) => update({ label: value }, 'label')}
              />
              <ItemBangla {...props} list="fields" itemId={field.id} fields={[{ name: 'label', label, base: field.label, ...((own(field) || field.id === 'text') && { kind: 'textarea' as const }) }]} />
            </>
          )
        }}
      </ItemList>
      <Button type="button" variant="outline" size="sm" className="self-start" disabled={full} title={full ? t('builderInspector.list.atMost', { max: String(ORDER_LINES_MAX) }) : undefined} onClick={addLine}>
        <PlusIcon data-icon="inline-start" /> {t('builderForms.op.addLine')}
      </Button>
    </>
  )
}

export function OrderPartForm(given: ElementFormProps<Element>) {
  const t = useT()
  const props = given as unknown as PartFormProps
  const { node, onChange, errors } = props
  const type = node.type as OrderPartType
  const p = node.props
  const set = (values: Partial<AllProps>, key?: string) => patch(node, onChange, values as PartNode['props'], key)
  const heading = type === 'order_heading'
  const own: string[] = type === 'order_items' ? [...ITEM_SWITCHES] : type === 'order_totals' ? [...TOTALS] : type === 'order_timeline' ? ['show_dates', 'newest_first', 'accent_color'] : []
  const bangla: BanglaField[] = [
    ...(heading ? [{ name: 'later_title', label: t('builderForms.op.laterTitle'), base: p.later_title ?? '' }] : [{ name: 'title', label: t('builderForms.cb.title'), base: p.title ?? '' }]),
    ...(type === 'order_address' ? [{ name: 'pickup_title', label: t('builderForms.op.pickupTitle'), base: p.pickup_title ?? '' }] : []),
    ...(type === 'order_totals' ? TOTALS.map((name) => ({ name, label: t(`builderForms.op.${name}`), base: p[name] ?? '' })) : []),
  ]
  return (
    <FormGroups>
      <FormGroup part="content" errors={errors} errorKeys={['title', 'show_title', 'box', 'align', 'later_title', 'pickup_title', ...own]}>
        <Note>{t(type === 'order_payment' ? 'builderForms.op.payNote' : 'builderForms.op.note')}</Note>
        {heading ? (
          <>
            <ChoiceField label={t('builderForms.op.alignLabel')} value={p.align ?? 'left'} options={ORDER_ALIGNS} error={errors.align} onChange={(align) => set({ align })} />
            <TextField label={t('builderForms.op.laterTitle')} hint={`${t('builderForms.op.laterTitleHint')} ${t('builderForms.op.details')}`} value={p.later_title ?? ''} max={T.later_title} error={errors.later_title} onChange={(later_title) => set({ later_title }, 'later_title')} />
          </>
        ) : (
          <>
            <ToggleField label={t('builderForms.cb.showTitle')} hint={t('builderForms.cb.showTitleHint')} checked={p.show_title ?? true} onChange={(show_title) => set({ show_title })} />
            {(p.show_title ?? true) && <TextField label={t('builderForms.cb.title')} hint={t('builderForms.cb.standardWords')} value={p.title ?? ''} max={T.title} error={errors.title} onChange={(title) => set({ title }, 'title')} />}
          </>
        )}
        {type === 'order_address' && <TextField label={t('builderForms.op.pickupTitle')} hint={t('builderForms.op.pickupTitleHint')} value={p.pickup_title ?? ''} max={T.title} error={errors.pickup_title} onChange={(pickup_title) => set({ pickup_title }, 'pickup_title')} />}
        <ChoiceField label={t('builderForms.cb.boxLabel')} hint={t('builderForms.cb.boxHint')} value={p.box} options={PART_BOXES} error={errors.box} onChange={(box) => set({ box })} />
        {type === 'order_items' && ITEM_SWITCHES.map((name) => <ToggleField key={name} label={t(`builderForms.op.${name}`)} checked={p[name] ?? true} onChange={(on) => set({ [name]: on })} />)}
        {type === 'order_totals' && TOTALS.map((name) => <TextField key={name} label={t(`builderForms.op.${name}`)} hint={t('builderForms.cb.standardWords')} value={p[name] ?? ''} max={T.total_label} error={errors[name]} onChange={(value) => set({ [name]: value }, name)} />)}
        {type === 'order_timeline' && (
          <>
            <ToggleField label={t('builderForms.op.show_dates')} checked={p.show_dates ?? true} onChange={(show_dates) => set({ show_dates })} />
            <ToggleField label={t('builderForms.op.newest_first')} checked={p.newest_first ?? false} onChange={(newest_first) => set({ newest_first })} />
            <OwnAccentField label={t('builderForms.op.accent')} hint={t('builderForms.op.accentHint')} colorLabel={t('builderForms.cb.colour')} value={p.accent_color ?? null} error={errors.accent_color} onChange={(accent_color) => set({ accent_color }, 'accent_color')} />
          </>
        )}
      </FormGroup>
      <FormGroup part="items" errors={errors} errorKeys={['fields']}>
        <Entries {...props} />
      </FormGroup>
      <Bangla {...props} fields={bangla} />
    </FormGroups>
  )
}
