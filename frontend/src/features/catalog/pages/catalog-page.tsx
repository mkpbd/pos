import { useMemo, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router'
import { FolderPlusIcon, PencilIcon, PlusIcon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { PageHeader } from '@/components/common/page-header'
import { InDesignOrder, PageItem, PagePart } from '@/components/common/page-part'
import { isOpenForDesign } from '@/components/common/page-window-designs'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useCan } from '@/features/auth/use-auth'
import {
  flattenCategoryTree,
  matchesSearch,
  parentChoices,
  useCatalogList,
  useCatalogUsageQuery,
  useDeleteCatalogRecord,
  useSaveCatalogRecord,
  type Brand,
  type CatalogKind,
  type CatalogUse,
  type Category,
  type TaxRate,
  type Unit,
} from '@/features/catalog/api'
import { AttributesSection } from '@/features/catalog/components/attributes-section'
import { CatalogRecordDialog, type FieldConfig } from '@/features/catalog/components/catalog-record-dialog'
import { CatalogSearch } from '@/features/catalog/components/catalog-search'
import { errorMessage } from '@/i18n/api-errors'
import { useI18n, useT } from '@/i18n/use-i18n'
import { ApiError } from '@/lib/api/client'
import { decimalPattern, trimDecimal } from '@/lib/money'

type Column<T> = { id: string; header: string; cell: (row: T) => ReactNode; className?: string }

type SectionProps<T extends { id: string; name: string; is_active: boolean }, V extends Record<string, unknown>> = {
  /** Also names the texts: `catalog.<kind>.new`, `.create`, `.loading`, `.empty`, `.inUse`. */
  kind: CatalogKind
  /** U5b: its window for one record, which can have a design of its own (./catalog-windows.design.ts). */
  window: string
  rows: T[] | undefined
  isPending: boolean
  error: unknown
  onRetry: () => void
  canManage: boolean
  columns: Column<T>[]
  /** Audit PC-03: built for the record being edited (null: a new one), so pickers only offer what the server accepts. */
  fields: (row: T | null) => FieldConfig<V>[]
  toValues: (row: T | null) => V
  /** Audit PC-05: the texts the search box looks in. */
  searchTexts: (row: T) => (string | null | undefined)[]
  /** Products using each record, by id (undefined while loading): shown, and checked before a delete. */
  usage: Record<string, CatalogUse> | undefined
  /** The products list filtered to the record, where its count leads. */
  usageLink?: (row: T) => string
  /** What else keeps a record from being deleted (sub-categories, units counted in it). */
  blockedBy?: (row: T) => string | null
  /** A row button that opens a new record prefilled from the row (a sub-category). */
  rowAction?: { label: (row: T) => string; icon: ReactNode; values: (row: T) => V }
}

function CatalogSection<T extends { id: string; name: string; is_active: boolean }, V extends Record<string, unknown>>({ kind, window: record, rows, isPending, error, onRetry, canManage, columns, fields, toValues, searchTexts, usage, usageLink, blockedBy, rowAction }: SectionProps<T, V>) {
  const t = useT()
  const save = useSaveCatalogRecord(kind)
  const remove = useDeleteCatalogRecord(kind)
  const [editing, setEditing] = useState<T | null | undefined>(undefined)
  const [deleting, setDeleting] = useState<T | null>(null)
  const [search, setSearch] = useState('')
  // Form defaults are captured when the dialog opens, so re-renders never reset what the user typed.
  const [defaults, setDefaults] = useState<V>(() => toValues(null))
  const openEditor = (row: T | null) => {
    setDefaults(toValues(row))
    setEditing(row)
  }
  const openNew = (values: V) => {
    setDefaults(values)
    setEditing(null)
  }
  const usageOf = (row: T): CatalogUse => usage?.[row.id] ?? { products: 0, archived: 0 }
  /** Why a record cannot be deleted, known before anyone confirms; null when it can (or while the counts load). */
  const blocked = (row: T): string | null => {
    const use = usageOf(row)
    const total = use.products + use.archived
    if (usage && total > 0) {
      return [t('catalog.blocked.products', { count: total }), use.archived ? t('catalog.blocked.archivedToo', { count: use.archived }) : ''].filter(Boolean).join(' ')
    }
    return blockedBy?.(row) ?? null
  }
  const turnOff = (row: T) =>
    save.mutate({ id: row.id, input: { is_active: false } as never }, {
      onSuccess: () => toast.success(t('catalog.deactivated', { name: row.name })),
      onError: (err) => toast.error(errorMessage(err)),
      onSettled: () => setDeleting(null),
    })
  const reason = deleting ? blocked(deleting) : null
  const shown = (rows ?? []).filter((row) => matchesSearch(search, ...searchTexts(row)))

  /** PC-05: a record still in use cannot go; offer to switch it off instead. */
  const refused = (row: T, e: unknown) => {
    if (!(e instanceof ApiError && e.code === 'IN_USE')) return toast.error(errorMessage(e))
    toast.error(t(`catalog.${kind}.inUse`), row.is_active ? {
      action: {
        label: t('catalog.deactivate'),
        onClick: () => save.mutate({ id: row.id, input: { is_active: false } as never }, {
          onSuccess: () => toast.success(t('catalog.deactivated', { name: row.name })),
          onError: (err) => toast.error(errorMessage(err)),
        }),
      },
    } : undefined)
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        {canManage && (
          <PageItem id="create">
            {(words) => (
              <Button variant="outline" onClick={() => openEditor(null)}>
                <PlusIcon data-icon="inline-start" /> {words(t(`catalog.${kind}.new`))}
              </Button>
            )}
          </PageItem>
        )}
        {!!rows?.length && <PageItem id="search">{(words) => <CatalogSearch words={words} value={search} onChange={setSearch} />}</PageItem>}
      </div>

      {isPending ? (
        <LoadingState rows={4} label={t(`catalog.${kind}.loading`)} />
      ) : error ? (
        <ErrorState error={error} onRetry={onRetry} />
      ) : !rows?.length ? (
        // UX-PC-06: the first record is made from where the list says there is none.
        <EmptyState title={t(`catalog.${kind}.empty`)} action={canManage ? <Button variant="outline" onClick={() => openEditor(null)}><PlusIcon data-icon="inline-start" /> {t(`catalog.${kind}.new`)}</Button> : undefined} />
      ) : !shown.length ? (
        <EmptyState title={t('catalog.noMatch', { search: search.trim() })} action={<Button variant="outline" onClick={() => setSearch('')}>{t('catalog.clearSearch')}</Button>} />
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                {columns.map((c) => <TableHead key={c.header} column={c.id} className={c.className}>{c.header}</TableHead>)}
                <TableHead column="products" className="text-right">{t('catalog.col.products')}</TableHead>
                <TableHead column="status" className="hidden sm:table-cell">{t('catalog.status')}</TableHead>
                {canManage && <TableHead column="actions" className="w-24"><span className="sr-only">{t('catalog.actions')}</span></TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {shown.map((row) => (
                <TableRow key={row.id}>
                  {columns.map((c, i) => (
                    <TableCell key={c.header} column={c.id} className={c.className}>
                      {c.cell(row)}
                      {/* Phones have no Status column: a record turned off says so next to its name. */}
                      {i === 0 && !row.is_active && <Badge variant="outline" className="ml-2 sm:hidden">{t('catalog.inactive')}</Badge>}
                    </TableCell>
                  ))}
                  <TableCell column="products" className="text-right tabular-nums whitespace-nowrap">
                    {!usage ? (
                      <span className="text-muted-foreground">…</span>
                    ) : usageOf(row).products > 0 && usageLink ? (
                      <Link to={usageLink(row)} className="font-medium text-primary underline-offset-4 hover:underline" title={t('catalog.usage.show', { name: row.name })} aria-label={`${usageOf(row).products} — ${t('catalog.usage.show', { name: row.name })}`}>{usageOf(row).products}</Link>
                    ) : (
                      <span className={usageOf(row).products ? undefined : 'text-muted-foreground'}>{usageOf(row).products}</span>
                    )}
                    {!!usage && usageOf(row).archived > 0 && <span className="ml-1 text-xs text-muted-foreground">{t('catalog.usage.archived', { count: usageOf(row).archived })}</span>}
                  </TableCell>
                  <TableCell column="status" className="hidden sm:table-cell"><Badge variant={row.is_active ? 'success' : 'outline'}>{row.is_active ? t('catalog.active') : t('catalog.inactive')}</Badge></TableCell>
                  {canManage && (
                    <TableCell column="actions" className="text-right whitespace-nowrap">
                      {rowAction && <Button variant="ghost" size="icon-sm" aria-label={rowAction.label(row)} title={rowAction.label(row)} onClick={() => openNew(rowAction.values(row))}>{rowAction.icon}</Button>}
                      <Button variant="ghost" size="icon-sm" aria-label={t('catalog.edit', { name: row.name })} title={t('catalog.edit', { name: row.name })} onClick={() => openEditor(row)}><PencilIcon /></Button>
                      <Button variant="ghost" size="icon-sm" aria-label={t('catalog.delete', { name: row.name })} title={t('catalog.delete', { name: row.name })} onClick={() => setDeleting(row)}><Trash2Icon /></Button>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <CatalogRecordDialog<V>
        window={record}
        open={editing !== undefined}
        onOpenChange={(open) => !open && setEditing(undefined)}
        title={editing ? t('catalog.edit', { name: editing.name }) : t(`catalog.${kind}.new`)}
        fields={fields(editing ?? null)}
        defaultValues={defaults}
        submitLabel={editing ? t('catalog.saveChanges') : t(`catalog.${kind}.create`)}
        isPending={save.isPending}
        onSubmit={(values) =>
          save.mutateAsync({ id: editing?.id, input: values as never }).then((saved) => toast.success(t('catalog.saved', { name: (saved as { name: string }).name })))
        }
      />

      {/* A record still in use is explained before anyone confirms, with Turn off instead; the server still refuses (IN_USE) if that changed meanwhile. */}
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && !save.isPending && setDeleting(null)}
        title={reason ? t('catalog.blockedTitle', { name: deleting?.name ?? '' }) : t('catalog.deleteTitle', { name: deleting?.name ?? '' })}
        description={reason ? `${reason} ${t(deleting?.is_active ? 'catalog.blocked.turnOff' : 'catalog.blocked.alreadyOff')}` : usage ? t('catalog.deleteFree') : t(`catalog.${kind}.inUse`)}
        confirmLabel={reason ? (deleting?.is_active ? t('catalog.deactivate') : t('common.close')) : t('catalog.deleteConfirm')}
        destructive={!reason}
        pending={remove.isPending || save.isPending}
        onConfirm={() => {
          const row = deleting
          if (!row) return
          if (reason) {
            if (row.is_active) turnOff(row)
            else setDeleting(null)
            return
          }
          remove.mutate(row.id, {
            onSuccess: () => toast.success(t('catalog.deleted', { name: row.name })),
            onError: (e) => refused(row, e),
            onSettled: () => setDeleting(null),
          })
        }}
      />
    </div>
  )
}

const MONEY_RATE = decimalPattern(4)
const FACTOR = decimalPattern(6)
const TABS = ['categories', 'brands', 'units', 'taxes', 'attributes'] as const
type Tab = (typeof TABS)[number]
/** U5b: the window for one record on each tab (features/app-designs/windows.ts). */
const WINDOWS: Record<Tab, string> = { categories: 'window.catalog.category', brands: 'window.catalog.brand', units: 'window.catalog.unit', taxes: 'window.catalog.tax', attributes: 'window.catalog.attribute' }

export function CatalogPage() {
  const can = useCan()
  const { t, money } = useI18n()
  const categories = useCatalogList('categories')
  const brands = useCatalogList('brands')
  const units = useCatalogList('units')
  const taxRates = useCatalogList('taxRates')
  const usage = useCatalogUsageQuery().data
  // PC-07: the open tab lives in the address (?tab=units), so reload, Back and links keep it.
  const [params, setParams] = useSearchParams()
  // U5b: on the page builder's canvas of one of its windows, the tab that window is on.
  const asked = TABS.find((tab) => isOpenForDesign(WINDOWS[tab])) ?? TABS.find((tab) => tab === params.get('tab'))
  const tab: Tab = asked && (asked !== 'attributes' || can('attributes.manage')) ? asked : 'categories'
  const openTab = (next: string) =>
    setParams((current) => {
      const copy = new URLSearchParams(current)
      if (next === 'categories') copy.delete('tab')
      else copy.set('tab', next)
      return copy
    }, { replace: true })

  const tree = useMemo(() => flattenCategoryTree(categories.data ?? []), [categories.data])
  const unitNames = new Map((units.data ?? []).map((u) => [u.id, u.code]))
  /** PC-06: the rate as stored, without padding or cutting decimals (7.125 → "7.125", 15.0000 → "15"). */
  const rate = (value: string) => {
    const trimmed = trimDecimal(value) || '0'
    return money(trimmed, undefined, trimmed.split('.')[1]?.length ?? 0)
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('catalog.title')} description={t('catalog.description')} />
      <Tabs value={tab} onValueChange={openTab}>
        <PagePart id="tabs">
          <TabsList className="max-w-full justify-start overflow-x-auto">
            <InDesignOrder>
              <PageItem id="categories">{(words) => <TabsTrigger value="categories">{words(t('catalog.tab.categories'))}</TabsTrigger>}</PageItem>
              <PageItem id="brands">{(words) => <TabsTrigger value="brands">{words(t('catalog.tab.brands'))}</TabsTrigger>}</PageItem>
              <PageItem id="units">{(words) => <TabsTrigger value="units">{words(t('catalog.tab.units'))}</TabsTrigger>}</PageItem>
              <PageItem id="taxes">{(words) => <TabsTrigger value="taxes">{words(t('catalog.tab.taxes'))}</TabsTrigger>}</PageItem>
              {can('attributes.manage') && <PageItem id="attributes">{(words) => <TabsTrigger value="attributes">{words(t('catalog.tab.attributes'))}</TabsTrigger>}</PageItem>}
            </InDesignOrder>
          </TabsList>
        </PagePart>

        <TabsContent value="categories" className="pt-4">
          <PagePart id="categories">
            <CatalogSection<Category & { depth: number; path: string }, { name: string; parent_id: string | null; description: string | null; is_active: boolean }>
              kind="categories"
              window="window.catalog.category"
              rows={tree}
              isPending={categories.isPending}
              error={categories.error}
              onRetry={() => categories.refetch()}
              canManage={can('categories.manage')}
              searchTexts={(c) => [c.path, c.description]}
              usage={usage?.categories}
              usageLink={(c) => `/products?category=${c.id}`}
              blockedBy={(c) => (tree.some((other) => other.parent_id === c.id) ? t('catalog.blocked.subcategories') : null)}
              rowAction={{
                label: (c) => t('catalog.categories.addSub', { name: c.name }),
                icon: <FolderPlusIcon />,
                values: (c) => ({ name: '', parent_id: c.id, description: null, is_active: true }),
              }}
              columns={[
                { id: 'name', header: t('catalog.col.name'), cell: (c) => <span style={{ paddingLeft: `${c.depth * 1.25}rem` }} className="font-medium">{c.depth > 0 && '└ '}{c.name}</span> },
                // An empty column only takes room: shown once some category has a description.
                ...(tree.some((c) => c.description) ? [{ id: 'description', header: t('catalog.col.description'), cell: (c: Category) => c.description ?? '—', className: 'hidden md:table-cell text-muted-foreground' }] : []),
              ]}
              fields={(row) => [
                { name: 'name', label: t('catalog.field.name'), type: 'text', rules: { required: t('catalog.required') } },
                { name: 'parent_id', label: t('catalog.field.parent'), type: 'select', noneLabel: t('catalog.field.topLevel'), hint: t('catalog.field.parentHint'), options: parentChoices(tree, row).map((c) => ({ value: c.id, label: c.path })) },
                { name: 'description', label: t('catalog.field.description'), type: 'text' },
                { name: 'is_active', label: t('catalog.field.active'), type: 'switch' },
              ]}
              toValues={(c) => ({ name: c?.name ?? '', parent_id: c?.parent_id ?? null, description: c?.description ?? null, is_active: c?.is_active ?? true })}
            />
          </PagePart>
        </TabsContent>

        <TabsContent value="brands" className="pt-4">
          <PagePart id="brands">
            <CatalogSection<Brand, { name: string; description: string | null; is_active: boolean }>
              kind="brands"
              window="window.catalog.brand"
              rows={brands.data}
              isPending={brands.isPending}
              error={brands.error}
              onRetry={() => brands.refetch()}
              canManage={can('brands.manage')}
              searchTexts={(b) => [b.name, b.description]}
              usage={usage?.brands}
              usageLink={(b) => `/products?brand=${b.id}`}
              columns={[
                { id: 'name', header: t('catalog.col.name'), cell: (b) => <span className="font-medium">{b.name}</span> },
                ...((brands.data ?? []).some((b) => b.description) ? [{ id: 'description', header: t('catalog.col.description'), cell: (b: Brand) => b.description ?? '—', className: 'hidden md:table-cell text-muted-foreground' }] : []),
              ]}
              fields={() => [
                { name: 'name', label: t('catalog.field.name'), type: 'text', rules: { required: t('catalog.required') } },
                { name: 'description', label: t('catalog.field.description'), type: 'text' },
                { name: 'is_active', label: t('catalog.field.active'), type: 'switch' },
              ]}
              toValues={(b) => ({ name: b?.name ?? '', description: b?.description ?? null, is_active: b?.is_active ?? true })}
            />
          </PagePart>
        </TabsContent>

        <TabsContent value="units" className="pt-4">
          <PagePart id="units">
            <CatalogSection<Unit, { name: string; code: string; allow_decimal: boolean; base_unit_id: string | null; conversion_factor: string | null; is_active: boolean }>
              kind="units"
              window="window.catalog.unit"
              rows={units.data}
              isPending={units.isPending}
              error={units.error}
              onRetry={() => units.refetch()}
              canManage={can('units.manage')}
              searchTexts={(u) => [u.name, u.code]}
              usage={usage?.units}
              blockedBy={(u) => ((units.data ?? []).some((other) => other.base_unit_id === u.id) ? t('catalog.blocked.derivedUnits') : null)}
              columns={[
                { id: 'name', header: t('catalog.col.name'), cell: (u) => <span className="font-medium">{u.name}</span> },
                { id: 'code', header: t('catalog.col.code'), cell: (u) => <span className="font-mono text-xs">{u.code}</span> },
                { id: 'conversion', header: t('catalog.col.conversion'), cell: (u) => (u.base_unit_id ? `1 ${u.code} = ${trimDecimal(u.conversion_factor)} ${unitNames.get(u.base_unit_id) ?? ''}` : t('catalog.unit.base')) },
                { id: 'fractions', header: t('catalog.col.fractions'), cell: (u) => (u.allow_decimal ? t('catalog.unit.fractionsAllowed') : t('catalog.unit.wholeOnly')), className: 'hidden md:table-cell' },
              ]}
              fields={(row) => {
                // PC-03: never itself; a unit others derive from stays a base unit.
                const hasDerived = !!row && (units.data ?? []).some((u) => u.base_unit_id === row.id)
                return [
                  { name: 'name', label: t('catalog.field.name'), type: 'text', rules: { required: t('catalog.required') } },
                  { name: 'code', label: t('catalog.field.code'), type: 'text', rules: { required: t('catalog.required') }, hint: t('catalog.field.codeHint') },
                  { name: 'allow_decimal', label: t('catalog.field.allowDecimal'), type: 'switch', hint: t('catalog.field.allowDecimalHint') },
                  {
                    name: 'base_unit_id',
                    label: t('catalog.field.baseUnit'),
                    type: 'select',
                    noneLabel: t('catalog.field.baseUnitNone'),
                    disabled: hasDerived,
                    hint: hasDerived ? t('catalog.field.baseUnitLocked') : undefined,
                    options: (units.data ?? []).filter((u) => !u.base_unit_id && u.id !== row?.id).map((u) => ({ value: u.id, label: `${u.name} (${u.code})` })),
                  },
                  { name: 'conversion_factor', label: t('catalog.field.factor'), type: 'text', inputMode: 'decimal', rules: { pattern: { value: FACTOR, message: t('catalog.field.factorInvalid') } }, hint: t('catalog.field.factorHint') },
                  { name: 'is_active', label: t('catalog.field.active'), type: 'switch' },
                ]
              }}
              toValues={(u) => ({ name: u?.name ?? '', code: u?.code ?? '', allow_decimal: u?.allow_decimal ?? false, base_unit_id: u?.base_unit_id ?? null, conversion_factor: u?.conversion_factor ?? null, is_active: u?.is_active ?? true })}
            />
          </PagePart>
        </TabsContent>

        <TabsContent value="taxes" className="pt-4">
          <PagePart id="taxes">
            <CatalogSection<TaxRate, { name: string; rate: string; is_active: boolean }>
              kind="taxRates"
              window="window.catalog.tax"
              rows={taxRates.data}
              isPending={taxRates.isPending}
              error={taxRates.error}
              onRetry={() => taxRates.refetch()}
              canManage={can('taxes.manage')}
              searchTexts={(r) => [r.name, r.rate]}
              usage={usage?.tax_rates}
              columns={[
                { id: 'name', header: t('catalog.col.name'), cell: (r) => <span className="font-medium">{r.name}</span> },
                { id: 'rate', header: t('catalog.col.rate'), cell: (r) => `${rate(r.rate)} %` },
              ]}
              fields={() => [
                { name: 'name', label: t('catalog.field.name'), type: 'text', rules: { required: t('catalog.required') } },
                { name: 'rate', label: t('catalog.field.rate'), type: 'text', inputMode: 'decimal', rules: { required: t('catalog.required'), pattern: { value: MONEY_RATE, message: t('catalog.field.rateInvalid') } } },
                { name: 'is_active', label: t('catalog.field.active'), type: 'switch' },
              ]}
              toValues={(r) => ({ name: r?.name ?? '', rate: r?.rate ?? '', is_active: r?.is_active ?? true })}
            />
          </PagePart>
        </TabsContent>

        {can('attributes.manage') && (
          <TabsContent value="attributes" className="pt-4">
            <PagePart id="attributes"><AttributesSection usage={usage?.attributes} /></PagePart>
          </TabsContent>
        )}
      </Tabs>
    </div>
  )
}
