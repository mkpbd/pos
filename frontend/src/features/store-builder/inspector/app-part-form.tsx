/*
 * U1: Content tab of a part of an application page: which of its columns, inputs or buttons show,
 * in which order, their words and a column's width. The part's data, permissions and actions stay
 * the page's. Rules: ../app-parts-edit.ts and the page's own definition (app-designs/define-page).
 */

import { useState } from 'react'
import { EyeOffIcon, PlusIcon, RectangleHorizontalIcon, Trash2Icon } from 'lucide-react'
import { FormField } from '@/components/common/form-field'
import { Input } from '@/components/ui/input'
import { isNeeded } from '@/features/app-designs/define-page'
import { useI18n, useT } from '@/i18n/use-i18n'
import { APP_PART_HELP_MAX, APP_PART_LABEL_MAX, APP_PART_WIDTH, type AppFieldSpan, type AppPartField, type AppPartProps } from '@/storefront/builder/app/app-parts'
import type { Element } from '@/storefront/builder/types'
import { appPartOf, partEntries, type AppPart, type PartEntry } from '../app-parts-edit'
import { FIELD_WIDTHS } from './checkout-model'
import { ItemBangla, Note } from './form-kit'
import { itemErrors, setList, type AnyElement, type ElementFormProps } from './form-model'
import { FormGroup, FormGroups, InspectorGroup } from './inspector-group'
import { ItemAction, ItemList } from './item-list'
import { useItemReveal } from './item-reveal'
import { ChoiceField, TextField } from './pickers'
import { SplitButton } from './split-button'

/** U5: how much of its row an input takes; first as on the page (a Select has no empty value). */
const spans = (standard: string) => [{ value: 'page', label: standard }, ...FIELD_WIDTHS] as { value: AppFieldSpan | 'page'; label: string }[]

const range = { min: String(APP_PART_WIDTH.min), max: String(APP_PART_WIDTH.max) }

/** A column's width, empty for automatic. What is not a width yet ("2" on the way to "200") stays in the box. */
function WidthField({ value, onChange }: { value: number | null; onChange: (width: number | null) => void }) {
  const t = useT()
  const shown = value === null ? '' : String(value)
  const [text, setText] = useState(shown)
  const [seen, setSeen] = useState(shown)
  if (seen !== shown) {
    setSeen(shown)
    setText(shown)
  }
  const width = Number(text)
  const fits = text === '' || (Number.isInteger(width) && width >= APP_PART_WIDTH.min && width <= APP_PART_WIDTH.max)
  return (
    <FormField label={t('appDesigns.form.width')} error={fits ? undefined : t('appDesigns.form.widthRange', range)} hint={t('appDesigns.form.widthHint', range)}>
      <Input
        type="number"
        inputMode="numeric"
        min={APP_PART_WIDTH.min}
        max={APP_PART_WIDTH.max}
        step={1}
        value={text}
        onChange={(e) => {
          const next = e.target.value
          setText(next)
          const n = Number(next)
          if (next !== '' && !(Number.isInteger(n) && n >= APP_PART_WIDTH.min && n <= APP_PART_WIDTH.max)) return
          const width = next === '' ? null : n
          setSeen(width === null ? '' : String(width))
          if (width !== value) onChange(width)
        }}
      />
    </FormField>
  )
}

/** U5: what the part is bound to and which rules apply. To read only: they are the page's. */
function Rules({ part: { page, definition }, entries }: { part: AppPart; entries: readonly PartEntry[] }) {
  const { t, locale } = useI18n()
  const names = entries.filter((entry) => entry.definition.required).map((entry) => entry.name)
  return (
    <InspectorGroup id="content:rules" title={t('appDesigns.rules.title')} testId="form-group-rules" formGroup>
      <Note>{t('appDesigns.rules.data', { page: typeof page.title === 'string' ? t(page.title) : page.title[locale], address: page.route })}</Note>
      <Note>{t(isNeeded(definition) ? 'appDesigns.form.always' : 'appDesigns.rules.optional')}</Note>
      {names.length > 0 && <Note>{t('appDesigns.rules.needs', { names: names.join(', ') })}</Note>}
      {entries.some((entry) => entry.definition.help) && <Note>{t('appDesigns.rules.inputs')}</Note>}
    </InspectorGroup>
  )
}

/** `onSplit`: takes the page as a whole apart into its parts (U4). */
export function AppPartForm({ onSplit, ...given }: ElementFormProps<Element> & { onSplit: () => void }) {
  const t = useT()
  const props = given as unknown as ElementFormProps<AnyElement & { props: AppPartProps & Record<string, unknown> }>
  const { node, onChange, errors } = props
  // A click on a column, input or button of the canvas opens its card.
  const reveal = useItemReveal(node.id)
  const part = appPartOf(node)
  if (!part) return <Note>{t('appDesigns.form.gone')}</Note>

  const entries = new Map(partEntries(node).map((entry) => [entry.field.id, entry]))
  const fields = [...entries.values()].map((entry) => entry.field)
  const entryOf = (field: AppPartField) => entries.get(field.id)!
  const action = (field: AppPartField) => {
    const { definition, name } = entryOf(field)
    if (definition.required) return null
    return (
      <ItemAction label={t(field.hidden ? 'builderForms.cb.putBackField' : 'builderForms.cb.removeField', { name })} onClick={() => setList(node, onChange, 'fields', fields.map((other) => (other.id === field.id ? { ...other, hidden: !field.hidden } : other)))}>
        {field.hidden ? <PlusIcon /> : <Trash2Icon />}
      </ItemAction>
    )
  }

  return (
    <FormGroups>
      <FormGroup part="content" errors={errors} errorKeys={['part']}>
        <Note>{t('appDesigns.form.note')}</Note>
        {part.definition.whole && Object.keys(part.page.parts).length > 1 && <SplitButton text={t('appDesigns.form.splitText')} onSplit={onSplit} />}
        {fields.length === 0 && <Note>{t('appDesigns.form.nothing')}</Note>}
      </FormGroup>
      {fields.length > 0 && (
        <FormGroup part="items" errors={errors} errorKeys={['fields']}>
          <Note>{t('appDesigns.form.order')}</Note>
          <ItemList<AppPartField>
            fixed
            pinned={(field) => entryOf(field).definition.fixed === true}
            action={action}
            reveal={reveal}
            label={t('appDesigns.form.fields')}
            noun={t('appDesigns.form.noun')}
            items={fields}
            min={fields.length}
            max={fields.length}
            errors={errors}
            errorPrefix="fields"
            create={() => fields[0]!}
            summary={(field) => field.label.trim() || entryOf(field).name}
            lead={(field) =>
              field.hidden ? (
                <EyeOffIcon role="img" aria-label={t('builderForms.cb.leftOut')} className="size-4 shrink-0 text-muted-foreground" />
              ) : (
                <RectangleHorizontalIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              )
            }
            onChange={(next, change) => setList(node, onChange, 'fields', next, change)}
          >
            {(field, i, update) => {
              const { definition, name } = entryOf(field)
              const own = field.label.trim() !== ''
              const texts = [
                ...(definition.words === false ? [] : [{ name: 'label' as const, label: t('appDesigns.form.words'), hint: t('builderForms.cb.standardWords'), max: APP_PART_LABEL_MAX }]),
                ...(definition.help ? [{ name: 'help' as const, label: t('appDesigns.form.help'), hint: t('appDesigns.form.helpHint'), max: APP_PART_HELP_MAX }] : []),
              ]
              return (
                <>
                  {/* What it is, once its card is titled by its own words. */}
                  {own && <Note>{name}</Note>}
                  {definition.required && <Note>{t('appDesigns.field.needed', { name })}</Note>}
                  {texts.length === 0 && <Note>{t('appDesigns.form.wordless')}</Note>}
                  {texts.map(({ name, label, hint, max }) => (
                    <TextField key={name} label={label} hint={hint} value={field[name] ?? ''} max={max} error={itemErrors(errors, 'fields', i)[name]} onChange={(text) => update({ [name]: text }, name)} />
                  ))}
                  {texts.length > 0 && <ItemBangla {...props} list="fields" itemId={field.id} fields={texts.map(({ name, label }) => ({ name, label, base: field[name] ?? '' }))} />}
                  {definition.span && (
                    <ChoiceField
                      label={t('builderForms.cb.widthLabel')}
                      hint={t('appDesigns.form.spanHint')}
                      value={field.span ?? 'page'}
                      options={spans(t('appDesigns.form.spanStandard'))}
                      onChange={(span) => update({ span: span === 'page' ? undefined : span })}
                    />
                  )}
                  {definition.width && <WidthField key={field.id} value={field.width} onChange={(width) => update({ width }, 'width')} />}
                </>
              )
            }}
          </ItemList>
          <Note>{t('appDesigns.form.looksOnly')}</Note>
        </FormGroup>
      )}
      <Rules part={part} entries={[...entries.values()]} />
    </FormGroups>
  )
}
