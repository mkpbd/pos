import { useId, useState, type FormEvent } from 'react'
import { PlusIcon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { FormField } from '@/components/common/form-field'
import { PageItem } from '@/components/common/page-part'
import type { Help, Words } from '@/components/common/page-part-context'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { useSaveStorefrontSettingsMutation, type CheckoutCustomField, type CheckoutCustomFieldType, type StorefrontSettings } from '@/features/storefront/api'
import { fieldErrorMap } from '@/lib/forms'
import { useReportDirty } from '@/lib/dirty-parts'
import { useT } from '@/i18n/use-i18n'

/** As the server allows (CheckoutCustomFields). */
const MAX_FIELDS = 10
const LABEL_MAX = 80
const TYPES: CheckoutCustomFieldType[] = ['text', 'textarea', 'number', 'date', 'select']

type Row = { id: string; key?: string; label: string; label_bn: string; type: CheckoutCustomFieldType; required: boolean; options: string }

let nextRow = 0
const rowId = () => `row-${++nextRow}`

const rowsOf = (fields: CheckoutCustomField[] | undefined): Row[] =>
  (fields ?? []).map((f) => ({ id: rowId(), key: f.key, label: f.label, label_bn: f.label_bn ?? '', type: f.type, required: f.required, options: f.options.join('\n') }))

const toInput = (rows: Row[]): CheckoutCustomField[] =>
  rows.map((r) => ({
    ...(r.key ? { key: r.key } : {}),
    label: r.label.trim(),
    label_bn: r.label_bn.trim() || null,
    type: r.type,
    required: r.required,
    options: r.type === 'select' ? r.options.split('\n').map((o) => o.trim()).filter((o) => o !== '') : [],
  }))

/**
 * CF1: the store's own checkout fields — name (and Bangla name), type, required or optional, and
 * the choices of a drop-down. Saved as a whole list; the checkout shows them in this order.
 * Mounted with a key of the saved list, so it starts over after each save.
 */
export function CheckoutCustomFieldsEditor({ settings, canManage, words = (text) => text, help = (text) => text }: { settings: StorefrontSettings; canManage: boolean; words?: Words; help?: Help }) {
  const t = useT()
  const id = useId()
  const save = useSaveStorefrontSettingsMutation()
  const [saved] = useState(() => JSON.stringify(toInput(rowsOf(settings.checkout_custom_fields))))
  const [rows, setRows] = useState(() => rowsOf(settings.checkout_custom_fields))
  const [errors, setErrors] = useState<Record<string, string>>({})
  const dirty = JSON.stringify(toInput(rows)) !== saved
  useReportDirty('checkout-custom-fields', dirty)

  const update = (rowKey: string, change: Partial<Row>) => setRows((list) => list.map((r) => (r.id === rowKey ? { ...r, ...change } : r)))
  const add = () => setRows((list) => [...list, { id: rowId(), label: '', label_bn: '', type: 'text', required: false, options: '' }])
  const remove = (rowKey: string) => setRows((list) => list.filter((r) => r.id !== rowKey))

  const submit = (e: FormEvent) => {
    e.preventDefault()
    setErrors({})
    save.mutate(
      { checkout_custom_fields: toInput(rows) },
      {
        onSuccess: () => toast.success(t('storeAdmin.checkout.custom.saved')),
        onError: (err) => setErrors(fieldErrorMap(err)),
      },
    )
  }

  const errorOf = (i: number, field: string) => errors[`checkout_custom_fields.${i}.${field}`]
  const general = errors.checkout_custom_fields ?? errors.form

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-3 border-t pt-4" aria-labelledby={`${id}-title`} data-testid="checkout-custom-fields-editor">
      <div>
        <h3 id={`${id}-title`} className="font-medium">{words(t('storeAdmin.checkout.custom.title'))}</h3>
        <p className="text-sm text-muted-foreground">{help(t('storeAdmin.checkout.custom.description'))}</p>
      </div>
      {rows.length === 0 && <p className="text-sm text-muted-foreground">{t('storeAdmin.checkout.custom.none')}</p>}
      <ol className="flex flex-col gap-3">
        {rows.map((row, i) => {
          const name = row.label.trim() || t('storeAdmin.checkout.custom.field', { n: i + 1 })
          return (
            <li key={row.id} className="grid gap-3 rounded-md border p-3 @2xl:grid-cols-[1fr_1fr_10rem_auto]" aria-label={name}>
              <FormField label={t('storeAdmin.checkout.custom.label')} error={errorOf(i, 'label')}>
                <Input value={row.label} maxLength={LABEL_MAX} disabled={!canManage} onChange={(e) => update(row.id, { label: e.target.value })} />
              </FormField>
              <FormField label={t('storeAdmin.checkout.custom.labelBn')} error={errorOf(i, 'label_bn')}>
                <Input value={row.label_bn} maxLength={LABEL_MAX} lang="bn" disabled={!canManage} onChange={(e) => update(row.id, { label_bn: e.target.value })} />
              </FormField>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${id}-${row.id}-type`}>{t('storeAdmin.checkout.custom.type')}</Label>
                <Select value={row.type} onValueChange={(v) => update(row.id, { type: v as CheckoutCustomFieldType })} disabled={!canManage}>
                  <SelectTrigger id={`${id}-${row.id}-type`} className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {TYPES.map((type) => <SelectItem key={type} value={type}>{t(`storeAdmin.checkout.custom.type.${type}`)}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex items-end gap-3 pb-1">
                <div className="flex items-center gap-2">
                  <Switch id={`${id}-${row.id}-required`} checked={row.required} disabled={!canManage} onCheckedChange={(checked) => update(row.id, { required: checked })} />
                  <Label htmlFor={`${id}-${row.id}-required`}>{t('storeAdmin.checkout.custom.required')}</Label>
                </div>
                {canManage && (
                  <Button type="button" variant="ghost" size="icon" aria-label={t('storeAdmin.checkout.custom.remove', { name })} onClick={() => remove(row.id)}>
                    <Trash2Icon aria-hidden className="size-4" />
                  </Button>
                )}
              </div>
              {row.type === 'select' && (
                <FormField label={t('storeAdmin.checkout.custom.options')} error={errorOf(i, 'options')} className="@2xl:col-span-4">
                  <Textarea rows={3} value={row.options} disabled={!canManage} onChange={(e) => update(row.id, { options: e.target.value })} />
                </FormField>
              )}
            </li>
          )
        })}
      </ol>
      {general && <p role="alert" className="text-sm text-destructive">{general}</p>}
      {canManage && (
        <div className="flex flex-wrap items-center gap-3">
          <PageItem id="add_field">
            {(own) => (
              <Button type="button" variant="outline" onClick={add} disabled={rows.length >= MAX_FIELDS}>
                <PlusIcon aria-hidden className="size-4" />
                {own(t('storeAdmin.checkout.custom.add'))}
              </Button>
            )}
          </PageItem>
          <PageItem id="save_fields">{(own) => <Button type="submit" disabled={save.isPending || !dirty}>{own(t('storeAdmin.checkout.custom.save'))}</Button>}</PageItem>
          {rows.length >= MAX_FIELDS && <span className="text-sm text-muted-foreground">{t('storeAdmin.checkout.custom.max', { max: MAX_FIELDS })}</span>}
        </div>
      )}
    </form>
  )
}
