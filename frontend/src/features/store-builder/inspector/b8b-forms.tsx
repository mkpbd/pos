/*
 * B8b: the Content tab of the `form` element — the form builder. Fields are a B6 item list
 * (add / remove / duplicate / reorder); each field has a kind picker with icons, its label,
 * placeholder and help, "must be filled in", its choices (drop-down, choose one, choose several),
 * a number range, a longest answer, and "reply to this address" for one e-mail field. Below: the
 * button text, the thank-you message, an optional "I agree" box, an extra e-mail for each answer
 * and the layout. Every text has its Bangla field (`fields.<id>.label`, nested
 * `fields.<id>.options.<id>.label`).
 */

import { useId, useState } from 'react'
import { TypeIcon, type LucideIcon } from 'lucide-react'
import { FormField } from '@/components/common/form-field'
import { Input } from '@/components/ui/input'
import { useT } from '@/i18n/use-i18n'
import { cn } from '@/lib/utils'
import { formFieldDefaults } from '@/storefront/builder/registry'
import type { Element, FormElement, FormField as FormFieldValue, FormFieldKind, FormFieldOption } from '@/storefront/builder/types'
import { B8B_LIMITS, B8B_TEXT_LIMITS, isEmailAddress } from '@/storefront/builder/validate'
import { moveItemTranslations, type ItemListChange } from './b6-model'
import { FORM_FIELD_KINDS, hasPlaceholder, isChoice, KIND_INFO, oneReplyTo, withKind } from './b8b-model'
import { FieldError, LinkField } from './fields'
import { Bangla, ItemBangla, Note } from './form-kit'
import { itemErrors, patch, type ElementFormProps } from './form-model'
import { ItemList } from './item-list'
import { ChoiceField, TextField, ToggleField } from './pickers'
import { FormGroup, FormGroups } from './inspector-group'

export type B8bFormProps<N> = ElementFormProps<N>

const T = B8B_TEXT_LIMITS.form

/** A number that may be empty (null): decimals allowed. */
export function OptionalNumber({ label, value, onChange, error, hint, integer = false }: { label: string; value: number | null; onChange: (n: number | null) => void; error?: string; hint?: string; integer?: boolean }) {
  const [text, setText] = useState(value === null ? '' : String(value))
  const [seen, setSeen] = useState(value)
  if (seen !== value) {
    setSeen(value)
    if (value === null ? text.trim() !== '' : Number(text) !== value) setText(value === null ? '' : String(value))
  }
  return (
    <FormField label={label} error={error} hint={hint}>
      <Input
        type="number"
        inputMode={integer ? 'numeric' : 'decimal'}
        step={integer ? 1 : 'any'}
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          if (e.target.value.trim() === '') return onChange(null)
          const n = Number(e.target.value)
          if (Number.isFinite(n)) onChange(integer ? Math.round(n) : Math.round(n * 100) / 100)
        }}
      />
    </FormField>
  )
}

/** The kind of answer a field takes. */
export function KindPicker<K extends string>({ kinds, value, onChange }: { kinds: readonly { kind: K; label: string; hint: string; icon: LucideIcon }[]; value: K; onChange: (kind: K) => void }) {
  const t = useT()
  const name = useId()
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="mb-1 text-sm font-medium">{t('builderForms.b8b.kindPicker')}</legend>
      <div className="grid grid-cols-2 gap-1.5" data-testid="field-kinds">
        {kinds.map(({ kind, label, hint, icon: Icon }) => (
          <label
            key={kind}
            title={hint}
            className={cn(
              'flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1.5 text-xs transition-colors has-[:focus-visible]:ring-[3px] has-[:focus-visible]:ring-ring/50',
              value === kind ? 'border-primary bg-primary/5 font-medium' : 'hover:bg-muted/50',
            )}
          >
            <input type="radio" name={name} value={kind} checked={value === kind} onChange={() => onChange(kind)} className="sr-only" />
            <Icon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
            {label}
          </label>
        ))}
      </div>
      <p className="text-sm text-muted-foreground">{kinds.find((option) => option.kind === value)?.hint}</p>
    </fieldset>
  )
}

/**
 * "Also e-mail each answer": the address is stored only once it looks like one (a half-typed
 * address would stop the draft from saving); turning the switch off removes it.
 */
function NotifyEmail({ node, onChange, error }: { node: FormElement; onChange: B8bFormProps<FormElement>['onChange']; error?: string }) {
  const t = useT()
  const stored = node.props.notify_email
  const id = useId()
  const [open, setOpen] = useState(stored !== null)
  const [text, setText] = useState(stored ?? '')
  const [seen, setSeen] = useState(stored)
  if (seen !== stored) {
    setSeen(stored)
    if (stored !== null) {
      setText(stored)
      setOpen(true)
    } else if (isEmailAddress(text.trim())) setOpen(false)
  }
  const typed = text.trim()
  const local = open && typed !== '' && !isEmailAddress(typed) ? t('builderForms.b8b.notify.invalid') : undefined
  return (
    <div className="flex flex-col gap-3 rounded-md border p-3">
      <ToggleField
        label={t('builderForms.b8b.notify.label')}
        hint={t('builderForms.b8b.notify.hint')}
        checked={open || stored !== null}
        onChange={(on) => {
          setOpen(on)
          if (!on) {
            setText('')
            if (stored !== null) patch(node, onChange, { notify_email: null })
          } else if (isEmailAddress(typed)) patch(node, onChange, { notify_email: typed })
        }}
      />
      {(open || stored !== null) && (
        <FormField label={t('builderForms.b8b.notify.address')} error={local ?? error} hint={typed === '' ? t('builderForms.b8b.notify.example') : undefined}>
          <Input
            id={id}
            type="email"
            inputMode="email"
            autoComplete="off"
            spellCheck={false}
            maxLength={254}
            placeholder="orders@myshop.com"
            value={text}
            onChange={(event) => {
              setText(event.target.value)
              const next = event.target.value.trim()
              if (isEmailAddress(next)) patch(node, onChange, { notify_email: next }, 'notify_email')
              else if (stored !== null) patch(node, onChange, { notify_email: null }, 'notify_email')
            }}
          />
        </FormField>
      )}
    </div>
  )
}

export function FormElementForm(props: B8bFormProps<FormElement>) {
  const t = useT()
  const { node, onChange, errors } = props
  const p = node.props

  const setFields = (fields: FormFieldValue[], change?: ItemListChange) => {
    const clean = oneReplyTo(fields, change?.duplicated?.from)
    onChange(
      { ...node, props: { ...p, fields: clean }, translations: moveItemTranslations(node.translations, 'fields', change) },
      change?.typing ? { coalesceKey: `${node.id}:fields:${change.typing}` } : undefined,
    )
  }
  const setOptions = (fieldId: string, options: FormFieldOption[], change?: ItemListChange) => {
    const fields = p.fields.map((f) => (f.id === fieldId ? { ...f, options } : f))
    onChange(
      { ...node, props: { ...p, fields }, translations: moveItemTranslations(node.translations, `fields.${fieldId}.options`, change) },
      change?.typing ? { coalesceKey: `${node.id}:fields:${fieldId}:options:${change.typing}` } : undefined,
    )
  }

  return (
    <FormGroups>
      <FormGroup part="content" errors={errors} errorKeys={['text', 'title']}>
        <TextField label={t('builderForms.common.title')} hint={t('builderForms.common.optional')} value={p.title} max={T.title} error={errors.title} onChange={(title) => patch(node, onChange, { title }, 'title')} />
        <TextField label={t('builderForms.common.text')} multiline hint={t('builderForms.b8b.textHint')} value={p.text} max={T.text} error={errors.text} onChange={(text) => patch(node, onChange, { text }, 'text')} />

      </FormGroup>
      <FormGroup part="items" errors={errors} errorKeys={['fields']}>
        <ItemList<FormFieldValue>
          label={t('builderForms.b8b.list.fields')}
          noun={t('builderForms.noun.field')}
          items={p.fields}
          min={B8B_LIMITS.formFields.min}
          max={B8B_LIMITS.formFields.max}
          errors={errors}
          errorPrefix="fields"
          create={(id) => formFieldDefaults(id, 'text', 'New question')}
          summary={(field) => `${field.label || KIND_INFO[field.kind].label}${field.required ? ' *' : ''}`}
          lead={(field) => {
            const Icon = KIND_INFO[field.kind]?.icon ?? TypeIcon
            return <Icon role="img" className="size-4 shrink-0 text-muted-foreground" aria-label={KIND_INFO[field.kind]?.label ?? field.kind} />
          }}
          onChange={setFields}
        >
          {(field, i, update) => {
            const e = itemErrors(errors, 'fields', i)
            return (
              <>
                <KindPicker<FormFieldKind> kinds={FORM_FIELD_KINDS} value={field.kind} onChange={(kind) => setFields(p.fields.map((f) => (f.id === field.id ? withKind(f, kind) : f)))} />
                <TextField label={t('builderForms.b8b.question')} value={field.label} max={T['fields.*.label']} error={e.label} onChange={(label) => update({ label }, 'label')} />
                {hasPlaceholder(field.kind) && (
                  <TextField
                    label={field.kind === 'select' ? t('builderForms.b8b.placeholder.select') : t('builderForms.b8b.placeholder.example')}
                    hint={t('builderForms.b8b.placeholder.hint')}
                    value={field.placeholder}
                    max={T['fields.*.placeholder']}
                    error={e.placeholder}
                    onChange={(placeholder) => update({ placeholder }, 'placeholder')}
                  />
                )}
                <TextField label={t('builderForms.b8b.help')} hint={t('builderForms.b8b.help.hint')} value={field.help} max={T['fields.*.help']} error={e.help} onChange={(help) => update({ help }, 'help')} />
                <ToggleField label={field.kind === 'checkbox' ? t('builderForms.b8b.required.ticked') : t('builderForms.b8b.required.filled')} checked={field.required} onChange={(required) => update({ required })} />
                {isChoice(field.kind) && (
                  <ItemList<FormFieldOption>
                    label={t('builderForms.b8b.list.choices')}
                    noun={t('builderForms.noun.choice')}
                    items={field.options}
                    min={B8B_LIMITS.formOptions.min}
                    max={B8B_LIMITS.formOptions.max}
                    errors={e}
                    errorPrefix="options"
                    create={(id) => ({ id, label: 'New choice' })}
                    summary={(option) => option.label}
                    onChange={(options, change) => setOptions(field.id, options, change)}
                  >
                    {(option, o, updateOption) => (
                      <>
                        <TextField label={t('builderForms.b8b.choice')} value={option.label} max={T['fields.*.options.*.label']} error={itemErrors(e, 'options', o).label} onChange={(label) => updateOption({ label }, 'label')} />
                        <ItemBangla {...props} list={`fields.${field.id}.options`} itemId={option.id} fields={[{ name: 'label', label: t('builderForms.b8b.choice'), base: option.label }]} />
                      </>
                    )}
                  </ItemList>
                )}
                {field.kind === 'number' && (
                  <div className="grid grid-cols-2 gap-2">
                    <OptionalNumber label={t('builderForms.b8b.number.min')} hint={t('builderForms.b8b.number.noLimit')} value={field.min} error={e.min} onChange={(min) => update({ min })} />
                    <OptionalNumber label={t('builderForms.b8b.number.max')} hint={t('builderForms.b8b.number.noLimit')} value={field.max} error={e.max} onChange={(max) => update({ max })} />
                  </div>
                )}
                {(field.kind === 'text' || field.kind === 'textarea') && (
                  <OptionalNumber
                    label={t('builderForms.b8b.maxLength')}
                    integer
                    hint={t('builderForms.b8b.maxLength.hint', { min: B8B_LIMITS.formMaxLength.min, max: B8B_LIMITS.formMaxLength.max, fallback: field.kind === 'text' ? 255 : 2000 })}
                    value={field.max_length}
                    error={e.max_length}
                    onChange={(max_length) => update({ max_length })}
                  />
                )}
                {field.kind === 'email' && (
                  <ToggleField
                    label={t('builderForms.b8b.replyTo')}
                    hint={t('builderForms.b8b.replyTo.hint')}
                    checked={field.reply_to}
                    onChange={(reply_to) => setFields(p.fields.map((f) => (f.id === field.id ? { ...f, reply_to } : reply_to ? { ...f, reply_to: false } : f)))}
                  />
                )}
                <FieldError message={e.reply_to ?? e.options ?? e.kind} />
                <ItemBangla
                  {...props}
                  list="fields"
                  itemId={field.id}
                  fields={[
                    { name: 'label', label: t('builderForms.b8b.question'), base: field.label },
                    ...(hasPlaceholder(field.kind) ? [{ name: 'placeholder', label: t('builderForms.b8b.placeholder.example'), base: field.placeholder }] : []),
                    { name: 'help', label: t('builderForms.b8b.help'), base: field.help },
                  ]}
                />
              </>
            )
          }}
        </ItemList>

      </FormGroup>
      <FormGroup part="advanced" errors={errors} errorKeys={['consent.link', 'consent.text', 'layout', 'notify_email', 'submit_label', 'success_message']}>
        <TextField label={t('builderForms.common.buttonText')} value={p.submit_label} max={T.submit_label} error={errors.submit_label} onChange={(submit_label) => patch(node, onChange, { submit_label }, 'submit_label')} />
        <TextField
          label={t('builderForms.b8b.success')}
          multiline
          hint={t('builderForms.b8b.success.hint')}
          value={p.success_message}
          max={T.success_message}
          error={errors.success_message}
          onChange={(success_message) => patch(node, onChange, { success_message }, 'success_message')}
        />

        <div className="flex flex-col gap-3 rounded-md border p-3">
          <ToggleField
            label={t('builderForms.b8b.consent')}
            hint={t('builderForms.b8b.consent.hint')}
            checked={p.consent !== null}
            onChange={(on) => patch(node, onChange, { consent: on ? { text: 'I agree that my answers are stored to reply to me.', link: { url: '/pages/privacy-policy' } } : null })}
          />
          {p.consent !== null && (
            <>
              <TextField label={t('builderForms.b8b.consent.text')} multiline value={p.consent.text} max={T['consent.text']} error={errors['consent.text']} onChange={(text) => patch(node, onChange, { consent: { ...p.consent!, text } }, 'consent.text')} />
              <LinkField
                label={t('builderForms.b8b.consent.link')}
                hint={t('builderForms.b8b.consent.linkHint')}
                value={p.consent.link?.url ?? null}
                error={errors['consent.link']}
                onChange={(url) => patch(node, onChange, { consent: { ...p.consent!, link: url === null ? null : { url } } }, 'consent.link')}
              />
            </>
          )}
        </div>

        <NotifyEmail node={node} onChange={onChange} error={errors.notify_email} />

        <ChoiceField
          label={t('builderForms.common.layout')}
          value={p.layout}
          error={errors.layout}
          options={[
            { value: 'stacked', label: t('builderForms.b8b.layout.stacked') },
            { value: 'two_columns', label: t('builderForms.b8b.layout.twoColumns') },
          ]}
          onChange={(layout) => patch(node, onChange, { layout })}
        />
        <Note>{t('builderForms.b8b.note')}</Note>
      </FormGroup>
      <Bangla
        {...props}
        fields={[
          { name: 'title', label: t('builderForms.common.title'), base: p.title },
          { name: 'text', label: t('builderForms.common.text'), base: p.text, kind: 'textarea' },
          { name: 'submit_label', label: t('builderForms.common.buttonText'), base: p.submit_label },
          { name: 'success_message', label: t('builderForms.b8b.success'), base: p.success_message, kind: 'textarea' },
          ...(p.consent ? [{ name: 'consent.text', label: t('builderForms.b8b.consent.text'), base: p.consent.text, kind: 'textarea' as const }] : []),
        ]}
      />
    </FormGroups>
  )
}

/** The B8b form for a node, or null for other types. */
export function B8bForm(props: B8bFormProps<Element>) {
  if (props.node.type === 'form') return <FormElementForm {...(props as unknown as B8bFormProps<FormElement>)} />
  return null
}
