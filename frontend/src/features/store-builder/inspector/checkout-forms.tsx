/*
 * CB1–CB3: Content tab forms of the checkout's own parts — heading, box and inputs, the standard
 * fields' order, widths and words (contact, address), the look of the delivery and payment
 * choices, the summary, the order button — and of an input of the store's own. What the checkout
 * asks for and how it is priced and placed stays the store's. Rules: ./checkout-model.ts.
 */

import { EyeOffIcon, LockIcon, PlusIcon, RectangleHorizontalIcon, Trash2Icon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useT } from '@/i18n/use-i18n'
import { CHECKOUT_OPTIONAL_FIELDS, CHECKOUT_PART_TEXT, type CheckoutBoxPart, type CheckoutExtraProps, type CheckoutFieldProps, type CheckoutFieldsPartProps, type CheckoutNotesProps, type CheckoutOptionsPartProps, type CheckoutPartField, type CheckoutSubmitProps, type CheckoutSummaryProps } from '@/storefront/builder/templates/checkout-parts'
import type { BuilderContent, Element, FormFieldOption } from '@/storefront/builder/types'
import { B8B_LIMITS } from '@/storefront/builder/validate'
import { boxOf, endPlace, fieldsInBox } from '../checkout-fields-edit'
import { coreInsertRefusal } from '../store-page-core'
import { CheckoutFieldsSettings } from './b14-forms'
import { CHECKOUT_INPUT_STYLES, CHECKOUT_LABEL_STYLES, CHECKOUT_OPTION_STYLES } from './b14-model'
import type { ItemListChange } from './b6-model'
import { KindPicker, OptionalNumber } from './b8b-forms'
import { BUTTON_ALIGNS, BUTTON_SIZES, canBeReadOnly, CHECKOUT_FIELD_KINDS, COMMON_FIELD_KINDS, FIELD_PHONE_WIDTHS, FIELD_WIDTHS, fieldPlaces, hasDefault, hasExample, isChoiceKind, PART_BOXES, partFieldName, withFieldKind } from './checkout-model'
import { Bangla, ItemBangla, Note, type BanglaField } from './form-kit'
import { itemErrors, patch, setList, type AnyElement, type ElementFormProps } from './form-model'
import { FormGroup, FormGroups } from './inspector-group'
import { ItemAction, ItemList } from './item-list'
import { useItemReveal } from './item-reveal'
import { OwnAccentField } from './own-accent-field'
import { ChoiceField, ManageLink, TextField, ToggleField } from './pickers'
import type { InspectorCommand } from './types'

type PartNode<P> = AnyElement & { props: P & Record<string, unknown> }
/** CB4 `content`, `onCommand`: the page and the editor's commands, for the own inputs in a part's box. */
type PageProps = { content?: BuilderContent; onCommand?: (command: InspectorCommand) => void }
type PartFormProps<P> = ElementFormProps<PartNode<P>> & PageProps

const T = CHECKOUT_PART_TEXT

/** The heading and the box around a part; `numbered`: with its number down the page. */
function HeadingFields<P extends { title: string; show_title: boolean; box: CheckoutSummaryProps['box']; show_number?: boolean }>(props: PartFormProps<P>) {
  const t = useT()
  const { node, onChange, errors } = props
  const p = node.props
  const set = (values: Record<string, unknown>, key?: string) => patch(node as AnyElement, onChange as never, values, key)
  return (
    <>
      <ToggleField label={t('builderForms.cb.showTitle')} hint={t('builderForms.cb.showTitleHint')} checked={p.show_title} onChange={(show_title) => set({ show_title })} />
      {p.show_title && <TextField label={t('builderForms.cb.title')} hint={t('builderForms.cb.standardWords')} value={p.title} max={T.title} error={errors.title} onChange={(title) => set({ title }, 'title')} />}
      {p.show_title && p.show_number !== undefined && <ToggleField label={t('builderForms.cb.showNumber')} hint={t('builderForms.cb.showNumberHint')} checked={p.show_number} onChange={(show_number) => set({ show_number })} />}
      <ChoiceField label={t('builderForms.cb.boxLabel')} hint={t('builderForms.cb.boxHint')} value={p.box} options={PART_BOXES} error={errors.box} onChange={(box) => set({ box })} />
    </>
  )
}

function InputFields<P extends { input_style: CheckoutExtraProps['input_style']; label_style: CheckoutExtraProps['label_style'] }>({ node, onChange, errors }: PartFormProps<P>) {
  const t = useT()
  const p = node.props
  const set = (values: Record<string, unknown>) => patch(node as AnyElement, onChange as never, values)
  return (
    <>
      <ChoiceField label={t('builderForms.b14.checkout.inputStyle')} value={p.input_style} options={CHECKOUT_INPUT_STYLES} error={errors.input_style} onChange={(input_style) => set({ input_style })} />
      <ChoiceField label={t('builderForms.b14.checkout.labelStyle')} hint={t('builderForms.b14.checkout.labelStyleHint')} value={p.label_style} options={CHECKOUT_LABEL_STYLES} error={errors.label_style} onChange={(label_style) => set({ label_style })} />
    </>
  )
}

const HEADING_KEYS = ['title', 'show_title', 'show_number', 'box']
const INPUT_KEYS = ['input_style', 'label_style']

function useTitleBangla(title: string): BanglaField[] {
  const t = useT()
  return [{ name: 'title', label: t('builderForms.cb.title'), base: title }]
}

/** CB4: the store's own inputs in this part's box — open, remove, add. */
function BoxFields({ node, content, onCommand }: { node: { type: string } } & PageProps) {
  const t = useT()
  if (!content || !onCommand) return null
  const part = node.type as CheckoutBoxPart
  const fields = fieldsInBox(content, part)
  const full = coreInsertRefusal(content, 'checkout_field', 'checkout')
  return (
    <section aria-label={t('builderForms.cb.inBox.fields')} className="flex flex-col gap-2" data-testid="box-fields">
      <h3 className="text-sm font-medium">{t('builderForms.cb.inBox.fields')}</h3>
      {fields.length === 0 && <p className="text-sm text-muted-foreground">{t('builderForms.cb.inBox.none')}</p>}
      {fields.length > 0 && (
        <ul className="flex flex-col gap-2">
          {fields.map((field) => {
            const { kind, label } = field.props as unknown as CheckoutFieldProps
            const Icon = CHECKOUT_FIELD_KINDS.find((entry) => entry.kind === kind)?.icon ?? RectangleHorizontalIcon
            return (
              <li key={field.id} className="flex items-center gap-1 rounded-md border bg-background p-1">
                <button type="button" onClick={() => onCommand({ type: 'select', nodeId: field.id })} className="flex min-w-0 flex-1 items-center gap-1.5 rounded px-1 py-1 text-left text-sm outline-none hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50">
                  <Icon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                  <span className="truncate">{label}</span>
                </button>
                <ItemAction label={t('builderForms.cb.removeField', { name: label })} onClick={() => onCommand({ type: 'delete-element', nodeId: field.id })}><Trash2Icon /></ItemAction>
              </li>
            )
          })}
        </ul>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="outline" size="sm" className="self-start" disabled={full !== null} title={full ?? undefined}>
            <PlusIcon data-icon="inline-start" /> {t('builderForms.cb.inBox.add')}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-max max-w-72">
          {COMMON_FIELD_KINDS.map(({ kind, label, icon: Icon }) => (
            <DropdownMenuItem key={kind} onSelect={() => onCommand({ type: 'add-checkout-field', place: endPlace(part), fieldKind: kind })}>
              <Icon aria-hidden /> {label}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </section>
  )
}

/** Contact details and Delivery address: their standard fields in the store's order, width and words. */
function FieldsPartForm(props: PartFormProps<CheckoutFieldsPartProps>) {
  const t = useT()
  const { node, onChange, errors, onCommand } = props
  const p = node.props
  // CB4: a click on a field of the canvas opens its card.
  const reveal = useItemReveal(node.id)
  /** Remove, put back, or why it stays (the editor's command says so in words). */
  const action = (field: CheckoutPartField) => {
    const name = partFieldName(field.id)
    const optional = CHECKOUT_OPTIONAL_FIELDS.includes(field.id)
    const label = !optional ? t('builderForms.cb.neededField', { name }) : t(field.hidden ? 'builderForms.cb.putBackField' : 'builderForms.cb.removeField', { name })
    return (
      <ItemAction label={label} onClick={() => onCommand?.({ type: 'set-checkout-field', nodeId: node.id, field: field.id, hidden: !field.hidden })}>
        {!optional ? <LockIcon /> : field.hidden ? <PlusIcon /> : <Trash2Icon />}
      </ItemAction>
    )
  }
  return (
    <FormGroups>
      <FormGroup part="content" errors={errors} errorKeys={HEADING_KEYS}>
        <HeadingFields {...props} />
      </FormGroup>
      <FormGroup part="items" errors={errors} errorKeys={['fields']}>
        <Note>{t('builderForms.cb.fieldsNote')}</Note>
        <ItemList<CheckoutPartField>
          fixed
          action={onCommand && action}
          reveal={reveal}
          label={t('builderForms.cb.fields')}
          noun={t('builderForms.noun.field')}
          items={p.fields}
          min={p.fields.length}
          max={p.fields.length}
          errors={errors}
          errorPrefix="fields"
          create={() => p.fields[0]!}
          summary={(field) => field.label.trim() || partFieldName(field.id)}
          lead={(field) => (field.hidden ? <EyeOffIcon role="img" aria-label={t('builderForms.cb.leftOut')} className="size-4 shrink-0 text-muted-foreground" /> : <RectangleHorizontalIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />)}
          onChange={(fields, change) => setList(node, onChange, 'fields', fields, change)}
        >
          {(field, i, update) => {
            const e = itemErrors(errors, 'fields', i)
            return (
              <>
                {CHECKOUT_OPTIONAL_FIELDS.includes(field.id) && <ToggleField label={t('builderForms.cb.leaveOut')} hint={t('builderForms.cb.leaveOutHint')} checked={field.hidden} onChange={(hidden) => update({ hidden })} />}
                <ChoiceField label={t('builderForms.cb.widthLabel')} value={field.width} options={FIELD_WIDTHS} error={e.width} onChange={(width) => update({ width })} />
                <ChoiceField label={t('builderForms.cb.phoneWidthLabel')} value={field.phone_width} options={FIELD_PHONE_WIDTHS} error={e.phone_width} onChange={(phone_width) => update({ phone_width })} />
                <TextField label={t('builderForms.cb.label')} hint={t('builderForms.cb.labelHint')} value={field.label} placeholder={partFieldName(field.id)} max={T.part_field.label} error={e.label} onChange={(label) => update({ label }, 'label')} />
                <TextField label={t('builderForms.b8b.placeholder.example')} hint={t('builderForms.b8b.placeholder.hint')} value={field.placeholder} max={T.part_field.placeholder} error={e.placeholder} onChange={(placeholder) => update({ placeholder }, 'placeholder')} />
                <TextField label={t('builderForms.b8b.help')} hint={t('builderForms.b8b.help.hint')} value={field.help} max={T.part_field.help} error={e.help} onChange={(help) => update({ help }, 'help')} />
                <ItemBangla
                  {...props}
                  list="fields"
                  itemId={field.id}
                  fields={[
                    { name: 'label', label: t('builderForms.cb.label'), base: field.label },
                    { name: 'placeholder', label: t('builderForms.b8b.placeholder.example'), base: field.placeholder },
                    { name: 'help', label: t('builderForms.b8b.help'), base: field.help },
                  ]}
                />
              </>
            )
          }}
        </ItemList>
        <BoxFields {...props} />
      </FormGroup>
      <FormGroup part="advanced" errors={errors} errorKeys={INPUT_KEYS}>
        <InputFields {...props} />
        <CheckoutFieldsSettings />
      </FormGroup>
      <Bangla {...props} fields={useTitleBangla(p.title)} />
    </FormGroups>
  )
}

/** Delivery method and Payment method: how the choices look. */
function OptionsPartForm(props: PartFormProps<CheckoutOptionsPartProps>) {
  const t = useT()
  const { node, onChange, errors } = props
  const p = node.props
  const delivery = (node.type as string) === 'checkout_delivery'
  return (
    <FormGroups>
      <FormGroup part="content" errors={errors} errorKeys={HEADING_KEYS}>
        <HeadingFields {...props} />
      </FormGroup>
      <FormGroup part="items" errors={errors} errorKeys={['option_style', 'show_icons', 'accent_color']}>
        <ChoiceField label={t(delivery ? 'builderForms.b14.checkout.delivery' : 'builderForms.b14.checkout.payment')} value={p.option_style} options={CHECKOUT_OPTION_STYLES} error={errors.option_style} onChange={(option_style) => patch(node, onChange, { option_style })} />
        <ToggleField label={t('builderForms.b14.checkout.icons')} checked={p.show_icons} onChange={(show_icons) => patch(node, onChange, { show_icons })} />
        <OwnAccentField
          label={t('builderForms.b14.checkout.ownColour')}
          hint={t('builderForms.b14.checkout.ownColourHint')}
          colorLabel={t('builderForms.b14.checkout.colour')}
          value={p.accent_color}
          error={errors.accent_color}
          onChange={(accent_color) => patch(node, onChange, { accent_color }, 'accent_color')}
        />
        <Note>{t('builderForms.b14.checkout.choicesNote')}</Note>
        <ManageLink to={delivery ? '/storefront/shipping' : '/storefront/payments'}>{t(delivery ? 'builderForms.b17.delivery.manage' : 'builderForms.b17.payment.manage')}</ManageLink>
        <BoxFields {...props} />
      </FormGroup>
      <Bangla {...props} fields={useTitleBangla(p.title)} />
    </FormGroups>
  )
}

/** The settings' own fields, and the order note. */
function InputsPartForm(props: PartFormProps<CheckoutExtraProps & Partial<Pick<CheckoutNotesProps, 'open'>>>) {
  const t = useT()
  const { node, onChange, errors } = props
  const p = node.props
  const notes = (node.type as string) === 'checkout_notes'
  return (
    <FormGroups>
      <FormGroup part="content" errors={errors} errorKeys={HEADING_KEYS}>
        <Note>{t(notes ? 'builderForms.cb.notesNote' : 'builderForms.cb.extraNote')}</Note>
        <HeadingFields {...props} />
        {notes && <ToggleField label={t('builderForms.b14.checkout.notesOpen')} hint={t('builderForms.b14.checkout.notesOpenHint')} checked={p.open === true} onChange={(open) => patch(node, onChange, { open })} />}
      </FormGroup>
      <FormGroup part="advanced" errors={errors} errorKeys={INPUT_KEYS}>
        <InputFields {...props} />
        <CheckoutFieldsSettings />
      </FormGroup>
      <Bangla {...props} fields={useTitleBangla(p.title)} />
    </FormGroups>
  )
}

function SummaryPartForm(props: PartFormProps<CheckoutSummaryProps>) {
  const t = useT()
  const { node, onChange, errors } = props
  const p = node.props
  return (
    <FormGroups>
      <FormGroup part="content" errors={errors} errorKeys={HEADING_KEYS}>
        <Note>{t('builderForms.cb.summaryNote')}</Note>
        <HeadingFields {...props} />
        <ToggleField label={t('builderForms.b14.checkout.coupon')} hint={t('builderForms.b14.checkout.couponHint')} checked={p.show_coupon} onChange={(show_coupon) => patch(node, onChange, { show_coupon })} />
        <ToggleField label={t('builderForms.b14.checkout.editCart')} checked={p.show_edit_cart} onChange={(show_edit_cart) => patch(node, onChange, { show_edit_cart })} />
        <ToggleField label={t('builderForms.b14.summary.sticky')} checked={p.sticky} onChange={(sticky) => patch(node, onChange, { sticky })} />
        <ToggleField label={t('builderForms.cb.phoneFirst')} hint={t('builderForms.cb.phoneFirstHint')} checked={p.phone_first} onChange={(phone_first) => patch(node, onChange, { phone_first })} />
      </FormGroup>
      <Bangla {...props} fields={useTitleBangla(p.title)} />
    </FormGroups>
  )
}

function SubmitPartForm(props: PartFormProps<CheckoutSubmitProps>) {
  const t = useT()
  const { node, onChange, errors } = props
  const p = node.props
  return (
    <FormGroups>
      <FormGroup part="content" errors={errors} errorKeys={['label', 'button_size', 'button_align', 'button_color', 'button_text_color', 'box']}>
        <TextField label={t('builderForms.common.buttonText')} hint={t('builderForms.cb.standardWords')} value={p.label} max={T.submit_label} error={errors.label} onChange={(label) => patch(node, onChange, { label }, 'label')} />
        <ChoiceField label={t('builderForms.cb.buttonSizeLabel')} value={p.button_size} options={BUTTON_SIZES} error={errors.button_size} onChange={(button_size) => patch(node, onChange, { button_size })} />
        <ChoiceField label={t('builderForms.cb.buttonAlignLabel')} hint={t('builderForms.cb.buttonAlignHint')} value={p.button_align} options={BUTTON_ALIGNS} error={errors.button_align} onChange={(button_align) => patch(node, onChange, { button_align })} />
        <OwnAccentField label={t('builderForms.cb.buttonColour')} hint={t('builderForms.cb.themeColour')} colorLabel={t('builderForms.cb.colour')} value={p.button_color} error={errors.button_color} onChange={(button_color) => patch(node, onChange, { button_color }, 'button_color')} />
        <OwnAccentField label={t('builderForms.cb.buttonTextColour')} hint={t('builderForms.cb.themeColour')} colorLabel={t('builderForms.cb.colour')} value={p.button_text_color} error={errors.button_text_color} initial="#ffffff" onChange={(button_text_color) => patch(node, onChange, { button_text_color }, 'button_text_color')} />
        <ChoiceField label={t('builderForms.cb.boxLabel')} hint={t('builderForms.cb.boxHint')} value={p.box} options={PART_BOXES} error={errors.box} onChange={(box) => patch(node, onChange, { box })} />
        <BoxFields {...props} />
      </FormGroup>
      <FormGroup part="advanced" errors={errors} errorKeys={['show_trust', 'trust_text', 'mobile_bar']}>
        <ToggleField label={t('builderForms.b14.checkout.mobileBar')} hint={t('builderForms.b14.checkout.mobileBarHint')} checked={p.mobile_bar} onChange={(mobile_bar) => patch(node, onChange, { mobile_bar })} />
        <ToggleField label={t('builderForms.b14.checkout.trust')} checked={p.show_trust} onChange={(show_trust) => patch(node, onChange, { show_trust })} />
        {p.show_trust && <TextField label={t('builderForms.b14.checkout.trustText')} hint={t('builderForms.b14.checkout.trustTextHint')} value={p.trust_text} max={T.trust_text} error={errors.trust_text} onChange={(trust_text) => patch(node, onChange, { trust_text }, 'trust_text')} />}
      </FormGroup>
      <Bangla
        {...props}
        fields={[
          { name: 'label', label: t('builderForms.common.buttonText'), base: p.label },
          ...(p.show_trust ? [{ name: 'trust_text', label: t('builderForms.b14.checkout.trustText'), base: p.trust_text }] : []),
        ]}
      />
    </FormGroups>
  )
}

/** CB3: an input of the store's own. */
function OwnFieldForm(props: PartFormProps<CheckoutFieldProps>) {
  const t = useT()
  const { node, onChange, errors } = props
  const p = node.props
  const words = p.kind === 'label'
  const filledIn = p.kind !== 'hidden' && !words && !p.read_only
  const { content, onCommand } = props
  const boxed = content !== undefined && boxOf(content, node.id) !== null
  const set = (values: Partial<CheckoutFieldProps>, key?: string) => patch(node, onChange, values, key)
  const setOptions = (options: FormFieldOption[], change?: ItemListChange) => {
    // The choice it starts with is gone: nothing is chosen at the start.
    if (p.default_value !== '' && !options.some((option) => option.id === p.default_value)) {
      return setList({ ...node, props: { ...node.props, default_value: '' } } as typeof node, onChange, 'options', options, change)
    }
    setList(node, onChange, 'options', options, change)
  }
  return (
    <FormGroups>
      <FormGroup part="content" errors={errors} errorKeys={['kind', 'label', 'placeholder', 'help', 'required', 'options', 'place', 'width', 'phone_width']}>
        {!words && <Note>{t('builderForms.cb.ownNote')}</Note>}
        <KindPicker kinds={CHECKOUT_FIELD_KINDS} value={p.kind} onChange={(kind) => set(withFieldKind(p, kind))} />
        <TextField label={t(words ? 'builderForms.cb.words' : 'builderForms.b8b.question')} hint={words ? undefined : t('builderForms.cb.ownLabelHint')} value={p.label} max={T.field.label} error={errors.label} onChange={(label) => set({ label }, 'label')} />
        {filledIn && <ToggleField label={p.kind === 'checkbox' ? t('builderForms.b8b.required.ticked') : t('builderForms.b8b.required.filled')} checked={p.required} onChange={(required) => set({ required })} />}
        {hasExample(p.kind) && !p.read_only && (
          <TextField label={p.kind === 'select' ? t('builderForms.b8b.placeholder.select') : t('builderForms.b8b.placeholder.example')} hint={t('builderForms.b8b.placeholder.hint')} value={p.placeholder} max={T.field.placeholder} error={errors.placeholder} onChange={(placeholder) => set({ placeholder }, 'placeholder')} />
        )}
        {p.kind !== 'hidden' && <TextField label={t('builderForms.b8b.help')} hint={t('builderForms.b8b.help.hint')} value={p.help} max={T.field.help} error={errors.help} onChange={(help) => set({ help }, 'help')} />}
        {isChoiceKind(p.kind) && (
          <ItemList<FormFieldOption>
            label={t('builderForms.b8b.list.choices')}
            noun={t('builderForms.noun.choice')}
            items={p.options}
            min={B8B_LIMITS.formOptions.min}
            max={B8B_LIMITS.formOptions.max}
            errors={errors}
            errorPrefix="options"
            create={(id) => ({ id, label: 'New choice' })}
            summary={(option) => option.label}
            onChange={setOptions}
          >
            {(option, i, update) => (
              <>
                <TextField label={t('builderForms.b8b.choice')} value={option.label} max={T.field.option} error={itemErrors(errors, 'options', i).label} onChange={(label) => update({ label }, 'label')} />
                <ItemBangla {...props} list="options" itemId={option.id} fields={[{ name: 'label', label: t('builderForms.b8b.choice'), base: option.label }]} />
              </>
            )}
          </ItemList>
        )}
        {content && onCommand && (
          <ChoiceField
            label={t('builderForms.cb.placeLabel')}
            hint={t('builderForms.cb.placeHint')}
            value={(boxed ? p.place : '') || OWN_PLACE}
            options={fieldPlaces(content).map((place) => ({ value: place.value || OWN_PLACE, label: place.label }))}
            error={errors.place}
            onChange={(place) => onCommand({ type: 'place-checkout-field', nodeId: node.id, place: place === OWN_PLACE ? '' : (place as CheckoutFieldProps['place']) })}
          />
        )}
        {boxed && (
          <>
            <ChoiceField label={t('builderForms.cb.widthLabel')} value={p.width} options={FIELD_WIDTHS} error={errors.width} onChange={(width) => set({ width })} />
            <ChoiceField label={t('builderForms.cb.phoneWidthLabel')} value={p.phone_width} options={FIELD_PHONE_WIDTHS} error={errors.phone_width} onChange={(phone_width) => set({ phone_width })} />
          </>
        )}
      </FormGroup>
      <FormGroup part="advanced" errors={errors} errorKeys={['default_value', 'read_only', 'searchable', 'min', 'max', 'min_length', 'max_length', ...INPUT_KEYS]}>
        {(p.kind === 'select' || p.kind === 'radio') && (
          <ChoiceField
            label={t('builderForms.cb.startValue')}
            value={p.default_value || NONE}
            options={[{ value: NONE, label: t('builderForms.cb.startNone') }, ...p.options.map((option) => ({ value: option.id, label: option.label || option.id }))]}
            error={errors.default_value}
            onChange={(value) => set({ default_value: value === NONE ? '' : value })}
          />
        )}
        {hasDefault(p.kind) && !isChoiceKind(p.kind) && (
          <TextField
            label={t(p.kind === 'hidden' ? 'builderForms.cb.hiddenValue' : 'builderForms.cb.startValue')}
            multiline={p.kind === 'textarea'}
            hint={p.kind === 'hidden' ? t('builderForms.cb.hiddenValueHint') : undefined}
            value={p.default_value}
            max={T.field.default_value}
            error={errors.default_value}
            onChange={(default_value) => set({ default_value }, 'default_value')}
          />
        )}
        {canBeReadOnly(p.kind) && <ToggleField label={t('builderForms.cb.readOnly')} hint={t('builderForms.cb.readOnlyHint')} checked={p.read_only} onChange={(read_only) => set({ read_only, ...(read_only && { required: false }) })} />}
        {p.kind === 'select' && <ToggleField label={t('builderForms.cb.searchable')} hint={t('builderForms.cb.searchableHint')} checked={p.searchable} onChange={(searchable) => set({ searchable })} />}
        {p.kind === 'number' && filledIn && (
          <div className="grid grid-cols-2 gap-2">
            <OptionalNumber label={t('builderForms.b8b.number.min')} hint={t('builderForms.b8b.number.noLimit')} value={p.min} error={errors.min} onChange={(min) => set({ min })} />
            <OptionalNumber label={t('builderForms.b8b.number.max')} hint={t('builderForms.b8b.number.noLimit')} value={p.max} error={errors.max} onChange={(max) => set({ max })} />
          </div>
        )}
        {(p.kind === 'text' || p.kind === 'textarea') && filledIn && (
          <div className="grid grid-cols-2 gap-2">
            <OptionalNumber label={t('builderForms.cb.minLength')} integer hint={t('builderForms.b8b.number.noLimit')} value={p.min_length} error={errors.min_length} onChange={(min_length) => set({ min_length })} />
            <OptionalNumber label={t('builderForms.cb.maxLength')} integer hint={t('builderForms.cb.maxLengthHint', { max: p.kind === 'text' ? 255 : 2000 })} value={p.max_length} error={errors.max_length} onChange={(max_length) => set({ max_length })} />
          </div>
        )}
        {p.kind !== 'hidden' && !words && <InputFields {...props} />}
        <Note>{t('builderForms.cb.ownBoxNote')}</Note>
      </FormGroup>
      <Bangla
        {...props}
        fields={[
          { name: 'label', label: t(words ? 'builderForms.cb.words' : 'builderForms.b8b.question'), base: p.label },
          ...(hasExample(p.kind) ? [{ name: 'placeholder', label: t('builderForms.b8b.placeholder.example'), base: p.placeholder }] : []),
          { name: 'help', label: t('builderForms.b8b.help'), base: p.help },
        ]}
      />
    </FormGroups>
  )
}

/** No starting choice (a select needs a value for it). */
const NONE = '__none'
/** By itself, not in a part's box (as above). */
const OWN_PLACE = '__own'

/** The form of a checkout part or own input, or null for other types. */
export function CheckoutPartForm(props: ElementFormProps<Element> & PageProps) {
  const pass = <P,>() => props as unknown as PartFormProps<P>
  switch (props.node.type as string) {
    case 'checkout_contact':
    case 'checkout_address':
      return <FieldsPartForm {...pass<CheckoutFieldsPartProps>()} />
    case 'checkout_delivery':
    case 'checkout_payment':
      return <OptionsPartForm {...pass<CheckoutOptionsPartProps>()} />
    case 'checkout_extra':
    case 'checkout_notes':
      return <InputsPartForm {...pass<CheckoutExtraProps>()} />
    case 'checkout_summary':
      return <SummaryPartForm {...pass<CheckoutSummaryProps>()} />
    case 'checkout_submit':
      return <SubmitPartForm {...pass<CheckoutSubmitProps>()} />
    case 'checkout_field':
      return <OwnFieldForm {...pass<CheckoutFieldProps>()} />
    default:
      return null
  }
}
