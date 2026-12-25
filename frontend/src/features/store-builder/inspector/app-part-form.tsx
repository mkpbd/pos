/*
 * U1: Content tab of a part of an application page: which of its columns, inputs or buttons show,
 * in which order, their words and a column's width. The part's data, permissions and actions stay
 * the page's. Rules: ../app-parts-edit.ts and the page's own definition (app-designs/define-page).
 */

import { useState } from 'react'
import { EyeOffIcon, PlusIcon, RectangleHorizontalIcon, Trash2Icon } from 'lucide-react'
import { FormField } from '@/components/common/form-field'
import { Input } from '@/components/ui/input'
import { useT } from '@/i18n/use-i18n'
import { APP_PART_LABEL_MAX, APP_PART_WIDTH, type AppPartField, type AppPartProps } from '@/storefront/builder/app/app-parts'
import type { Element } from '@/storefront/builder/types'
import { appPartOf, partEntries } from '../app-parts-edit'
import { ItemBangla, Note } from './form-kit'
import { itemErrors, setList, type AnyElement, type ElementFormProps } from './form-model'
import { FormGroup, FormGroups } from './inspector-group'
import { ItemAction, ItemList } from './item-list'
import { useItemReveal } from './item-reveal'
import { TextField } from './pickers'
import { SplitButton } from './split-button'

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
              return (
                <>
                  {/* What it is, once its card is titled by its own words. */}
                  {own && <Note>{name}</Note>}
                  {definition.required && <Note>{t('appDesigns.field.needed', { name })}</Note>}
                  {definition.words === false ? (
                    <Note>{t('appDesigns.form.wordless')}</Note>
                  ) : (
                    <>
                      <TextField
                        label={t('appDesigns.form.words')}
                        hint={t('builderForms.cb.standardWords')}
                        value={field.label}
                        max={APP_PART_LABEL_MAX}
                        error={itemErrors(errors, 'fields', i).label}
                        onChange={(label) => update({ label }, 'label')}
                      />
                      <ItemBangla {...props} list="fields" itemId={field.id} fields={[{ name: 'label', label: t('appDesigns.form.words'), base: field.label }]} />
                    </>
                  )}
                  {definition.width && <WidthField key={field.id} value={field.width} onChange={(width) => update({ width }, 'width')} />}
                </>
              )
            }}
          </ItemList>
          <Note>{t('appDesigns.form.looksOnly')}</Note>
        </FormGroup>
      )}
    </FormGroups>
  )
}
