import { useMemo, useState, type ReactNode } from 'react'
import { PencilIcon, PlusIcon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { PageHeader } from '@/components/common/page-header'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useCan } from '@/features/auth/use-auth'
import {
  flattenCategoryTree,
  useCatalogList,
  useDeleteCatalogRecord,
  useSaveCatalogRecord,
  type Brand,
  type CatalogKind,
  type Category,
  type TaxRate,
  type Unit,
} from '@/features/catalog/api'
import { AttributesSection } from '@/features/catalog/components/attributes-section'
import { CatalogRecordDialog, type FieldConfig } from '@/features/catalog/components/catalog-record-dialog'
import { errorMessage } from '@/i18n/api-errors'
import { useI18n, useT } from '@/i18n/use-i18n'
import { decimalPattern, trimDecimal } from '@/lib/money'

type Column<T> = { header: string; cell: (row: T) => ReactNode; className?: string }

type SectionProps<T extends { id: string; name: string; is_active: boolean }, V extends Record<string, unknown>> = {
  /** Also names the texts: `catalog.<kind>.new`, `.create`, `.loading`, `.empty`, `.inUse`. */
  kind: CatalogKind
  rows: T[] | undefined
  isPending: boolean
  error: unknown
  onRetry: () => void
  canManage: boolean
  columns: Column<T>[]
  fields: FieldConfig<V>[]
  toValues: (row: T | null) => V
}

function CatalogSection<T extends { id: string; name: string; is_active: boolean }, V extends Record<string, unknown>>(props: SectionProps<T, V>) {
  const { kind, rows, isPending, error, onRetry, canManage, columns, fields, toValues } = props
  const t = useT()
  const save = useSaveCatalogRecord(kind)
  const remove = useDeleteCatalogRecord(kind)
  const [editing, setEditing] = useState<T | null | undefined>(undefined)
  const [deleting, setDeleting] = useState<T | null>(null)
  // Form defaults are captured when the dialog opens, so re-renders never reset what the user typed.
  const [defaults, setDefaults] = useState<V>(() => toValues(null))
  const openEditor = (row: T | null) => {
    setDefaults(toValues(row))
    setEditing(row)
  }

  return (
    <div className="flex flex-col gap-4">
      {canManage && (
        <Button className="self-start" variant="outline" onClick={() => openEditor(null)}>
          <PlusIcon data-icon="inline-start" /> {t(`catalog.${kind}.new`)}
        </Button>
      )}

      {isPending ? (
        <LoadingState rows={4} label={t(`catalog.${kind}.loading`)} />
      ) : error ? (
        <ErrorState error={error} onRetry={onRetry} />
      ) : !rows?.length ? (
        <EmptyState title={t(`catalog.${kind}.empty`)} />
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                {columns.map((c) => <TableHead key={c.header} className={c.className}>{c.header}</TableHead>)}
                <TableHead>{t('catalog.status')}</TableHead>
                {canManage && <TableHead className="w-24"><span className="sr-only">{t('catalog.actions')}</span></TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.id}>
                  {columns.map((c) => <TableCell key={c.header} className={c.className}>{c.cell(row)}</TableCell>)}
                  <TableCell><Badge variant={row.is_active ? 'success' : 'outline'}>{row.is_active ? t('catalog.active') : t('catalog.inactive')}</Badge></TableCell>
                  {canManage && (
                    <TableCell className="text-right">
                      <Button variant="ghost" size="icon-sm" aria-label={t('catalog.edit', { name: row.name })} onClick={() => openEditor(row)}><PencilIcon /></Button>
                      <Button variant="ghost" size="icon-sm" aria-label={t('catalog.delete', { name: row.name })} onClick={() => setDeleting(row)}><Trash2Icon /></Button>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <CatalogRecordDialog<V>
        open={editing !== undefined}
        onOpenChange={(open) => !open && setEditing(undefined)}
        title={editing ? t('catalog.edit', { name: editing.name }) : t(`catalog.${kind}.new`)}
        fields={fields}
        defaultValues={defaults}
        submitLabel={editing ? t('catalog.saveChanges') : t(`catalog.${kind}.create`)}
        isPending={save.isPending}
        onSubmit={(values) =>
          save.mutateAsync({ id: editing?.id, input: values as never }).then((saved) => toast.success(t('catalog.saved', { name: (saved as { name: string }).name })))
        }
      />

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={t('catalog.deleteTitle', { name: deleting?.name ?? '' })}
        description={t(`catalog.${kind}.inUse`)}
        confirmLabel={t('catalog.deleteConfirm')}
        pending={remove.isPending}
        onConfirm={() =>
          deleting &&
          remove.mutate(deleting.id, {
            onSuccess: () => toast.success(t('catalog.deleted', { name: deleting.name })),
            onError: (e) => toast.error(errorMessage(e)),
            onSettled: () => setDeleting(null),
          })
        }
      />
    </div>
  )
}

const MONEY_RATE = decimalPattern(4)
const FACTOR = decimalPattern(6)

export function CatalogPage() {
  const can = useCan()
  const { t, money } = useI18n()
  const categories = useCatalogList('categories')
  const brands = useCatalogList('brands')
  const units = useCatalogList('units')
  const taxRates = useCatalogList('taxRates')

  const tree = useMemo(() => flattenCategoryTree(categories.data ?? []), [categories.data])
  const unitNames = new Map((units.data ?? []).map((u) => [u.id, u.code]))

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('catalog.title')} description={t('catalog.description')} />
      <Tabs defaultValue="categories">
        <TabsList className="max-w-full justify-start overflow-x-auto">
          <TabsTrigger value="categories">{t('catalog.tab.categories')}</TabsTrigger>
          <TabsTrigger value="brands">{t('catalog.tab.brands')}</TabsTrigger>
          <TabsTrigger value="units">{t('catalog.tab.units')}</TabsTrigger>
          <TabsTrigger value="taxes">{t('catalog.tab.taxes')}</TabsTrigger>
          {can('attributes.manage') && <TabsTrigger value="attributes">{t('catalog.tab.attributes')}</TabsTrigger>}
        </TabsList>

        <TabsContent value="categories" className="pt-4">
          <CatalogSection<Category & { depth: number }, { name: string; parent_id: string | null; description: string | null; is_active: boolean }>
            kind="categories"
            rows={tree}
            isPending={categories.isPending}
            error={categories.error}
            onRetry={() => categories.refetch()}
            canManage={can('categories.manage')}
            columns={[
              { header: t('catalog.col.name'), cell: (c) => <span style={{ paddingLeft: `${c.depth * 1.25}rem` }} className="font-medium">{c.depth > 0 && '└ '}{c.name}</span> },
              { header: t('catalog.col.description'), cell: (c) => c.description ?? '—', className: 'hidden md:table-cell text-muted-foreground' },
            ]}
            fields={[
              { name: 'name', label: t('catalog.field.name'), type: 'text', rules: { required: t('catalog.required') } },
              { name: 'parent_id', label: t('catalog.field.parent'), type: 'select', noneLabel: t('catalog.field.topLevel'), options: tree.map((c) => ({ value: c.id, label: c.path })) },
              { name: 'description', label: t('catalog.field.description'), type: 'text' },
              { name: 'is_active', label: t('catalog.field.active'), type: 'switch' },
            ]}
            toValues={(c) => ({ name: c?.name ?? '', parent_id: c?.parent_id ?? null, description: c?.description ?? null, is_active: c?.is_active ?? true })}
          />
        </TabsContent>

        <TabsContent value="brands" className="pt-4">
          <CatalogSection<Brand, { name: string; description: string | null; is_active: boolean }>
            kind="brands"
            rows={brands.data}
            isPending={brands.isPending}
            error={brands.error}
            onRetry={() => brands.refetch()}
            canManage={can('brands.manage')}
            columns={[
              { header: t('catalog.col.name'), cell: (b) => <span className="font-medium">{b.name}</span> },
              { header: t('catalog.col.description'), cell: (b) => b.description ?? '—', className: 'hidden md:table-cell text-muted-foreground' },
            ]}
            fields={[
              { name: 'name', label: t('catalog.field.name'), type: 'text', rules: { required: t('catalog.required') } },
              { name: 'description', label: t('catalog.field.description'), type: 'text' },
              { name: 'is_active', label: t('catalog.field.active'), type: 'switch' },
            ]}
            toValues={(b) => ({ name: b?.name ?? '', description: b?.description ?? null, is_active: b?.is_active ?? true })}
          />
        </TabsContent>

        <TabsContent value="units" className="pt-4">
          <CatalogSection<Unit, { name: string; code: string; allow_decimal: boolean; base_unit_id: string | null; conversion_factor: string | null; is_active: boolean }>
            kind="units"
            rows={units.data}
            isPending={units.isPending}
            error={units.error}
            onRetry={() => units.refetch()}
            canManage={can('units.manage')}
            columns={[
              { header: t('catalog.col.name'), cell: (u) => <span className="font-medium">{u.name}</span> },
              { header: t('catalog.col.code'), cell: (u) => <span className="font-mono text-xs">{u.code}</span> },
              { header: t('catalog.col.conversion'), cell: (u) => (u.base_unit_id ? `1 ${u.code} = ${trimDecimal(u.conversion_factor)} ${unitNames.get(u.base_unit_id) ?? ''}` : t('catalog.unit.base')) },
              { header: t('catalog.col.fractions'), cell: (u) => (u.allow_decimal ? t('catalog.unit.fractionsAllowed') : t('catalog.unit.wholeOnly')), className: 'hidden md:table-cell' },
            ]}
            fields={[
              { name: 'name', label: t('catalog.field.name'), type: 'text', rules: { required: t('catalog.required') } },
              { name: 'code', label: t('catalog.field.code'), type: 'text', rules: { required: t('catalog.required') }, hint: t('catalog.field.codeHint') },
              { name: 'allow_decimal', label: t('catalog.field.allowDecimal'), type: 'switch', hint: t('catalog.field.allowDecimalHint') },
              { name: 'base_unit_id', label: t('catalog.field.baseUnit'), type: 'select', noneLabel: t('catalog.field.baseUnitNone'), options: (units.data ?? []).filter((u) => !u.base_unit_id).map((u) => ({ value: u.id, label: `${u.name} (${u.code})` })) },
              { name: 'conversion_factor', label: t('catalog.field.factor'), type: 'text', inputMode: 'decimal', rules: { pattern: { value: FACTOR, message: t('catalog.field.factorInvalid') } }, hint: t('catalog.field.factorHint') },
              { name: 'is_active', label: t('catalog.field.active'), type: 'switch' },
            ]}
            toValues={(u) => ({ name: u?.name ?? '', code: u?.code ?? '', allow_decimal: u?.allow_decimal ?? false, base_unit_id: u?.base_unit_id ?? null, conversion_factor: u?.conversion_factor ?? null, is_active: u?.is_active ?? true })}
          />
        </TabsContent>

        <TabsContent value="taxes" className="pt-4">
          <CatalogSection<TaxRate, { name: string; rate: string; is_active: boolean }>
            kind="taxRates"
            rows={taxRates.data}
            isPending={taxRates.isPending}
            error={taxRates.error}
            onRetry={() => taxRates.refetch()}
            canManage={can('taxes.manage')}
            columns={[
              { header: t('catalog.col.name'), cell: (r) => <span className="font-medium">{r.name}</span> },
              { header: t('catalog.col.rate'), cell: (r) => `${money(r.rate, undefined, 2)} %` },
            ]}
            fields={[
              { name: 'name', label: t('catalog.field.name'), type: 'text', rules: { required: t('catalog.required') } },
              { name: 'rate', label: t('catalog.field.rate'), type: 'text', inputMode: 'decimal', rules: { required: t('catalog.required'), pattern: { value: MONEY_RATE, message: t('catalog.field.rateInvalid') } } },
              { name: 'is_active', label: t('catalog.field.active'), type: 'switch' },
            ]}
            toValues={(r) => ({ name: r?.name ?? '', rate: r?.rate ?? '', is_active: r?.is_active ?? true })}
          />
        </TabsContent>

        {can('attributes.manage') && (
          <TabsContent value="attributes" className="pt-4">
            <AttributesSection />
          </TabsContent>
        )}
      </Tabs>
    </div>
  )
}
