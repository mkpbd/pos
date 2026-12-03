import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { Controller, useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { ArchiveIcon, ArchiveRestoreIcon, FileTextIcon, Loader2Icon, PencilIcon, PlusIcon, SearchIcon } from 'lucide-react'
import { toast } from 'sonner'
import { z } from 'zod'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { FormField } from '@/components/common/form-field'
import { ExportMenu } from '@/components/common/export-menu'
import { PageHeader } from '@/components/common/page-header'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { ImportButton } from '@/features/imports/components/import-button'
import { useSupplierBalancesQuery } from '@/features/purchasing/api'
import { SupplierStatementSheet } from '@/features/purchasing/pages/payment-pages'
import { supplierListQuery, useArchiveSupplierMutation, useSaveSupplierMutation, useSuppliersQuery, type Supplier } from '@/features/suppliers/api'
import { errorMessage } from '@/i18n/api-errors'
import { useI18n } from '@/i18n/use-i18n'
import { handleFormError } from '@/lib/forms'
import { useDebouncedValue } from '@/lib/use-debounced-value'

const schema = z.object({
  code: z.string().trim().max(30).regex(/^[A-Za-z0-9\-_.]*$/, 'suppliers.validation.code'),
  name: z.string().trim().min(1, 'suppliers.validation.required').max(255),
  contact_person: z.string().trim().max(255),
  email: z.union([z.email('suppliers.validation.email'), z.literal('')]),
  phone: z.string().trim().max(32),
  address: z.string().trim().max(1000),
  tax_number: z.string().trim().max(64),
  payment_terms_days: z.string().regex(/^\d{1,3}$/, 'suppliers.validation.terms'),
  opening_balance: z.string().trim().regex(/^-?\d{1,16}(\.\d{1,2})?$/, 'suppliers.validation.amount'),
  notes: z.string().max(5000),
  is_active: z.boolean(),
})
type Values = z.infer<typeof schema>
const FIELDS = ['code', 'name', 'contact_person', 'email', 'phone', 'address', 'tax_number', 'payment_terms_days', 'opening_balance', 'notes'] as const

const toValues = (s: Supplier | null): Values => ({
  code: s?.code ?? '', name: s?.name ?? '', contact_person: s?.contact_person ?? '', email: s?.email ?? '', phone: s?.phone ?? '',
  address: s?.address ?? '', tax_number: s?.tax_number ?? '', payment_terms_days: String(s?.payment_terms_days ?? 0),
  opening_balance: s?.opening_balance ?? '0', notes: s?.notes ?? '', is_active: s?.is_active ?? true,
})

function SupplierDialog({ supplier, open, onOpenChange }: { supplier: Supplier | null; open: boolean; onOpenChange: (open: boolean) => void }) {
  const { t } = useI18n()
  const save = useSaveSupplierMutation()
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: toValues(supplier) })
  const { errors } = form.formState

  useEffect(() => {
    if (open) form.reset(toValues(supplier))
  }, [open, supplier, form])

  const onSubmit = form.handleSubmit((v) => {
    const blank = (x: string) => x.trim() || null
    save.mutate(
      {
        id: supplier?.id,
        input: {
          code: supplier ? v.code.trim() || supplier.code : blank(v.code), name: v.name, contact_person: blank(v.contact_person), email: blank(v.email),
          phone: blank(v.phone), address: blank(v.address), tax_number: blank(v.tax_number), notes: blank(v.notes),
          payment_terms_days: Number(v.payment_terms_days), opening_balance: v.opening_balance, is_active: v.is_active,
        },
      },
      {
        onSuccess: (s) => {
          toast.success(t('suppliers.saved', { name: s.name, code: s.code }))
          onOpenChange(false)
        },
        onError: (e) => handleFormError(e, form.setError, FIELDS),
      },
    )
  })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{supplier ? t('suppliers.form.edit', { name: supplier.name }) : t('suppliers.form.new')}</DialogTitle>
          <DialogDescription>{t('suppliers.form.description')}</DialogDescription>
        </DialogHeader>
        <form id="supplier-form" onSubmit={onSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
          <FormField label={t('suppliers.form.name')} error={errors.name?.message}><Input {...form.register('name')} /></FormField>
          <FormField label={t('suppliers.form.code')} error={errors.code?.message}><Input className="uppercase" placeholder={t('suppliers.form.codePlaceholder')} {...form.register('code')} /></FormField>
          <FormField label={t('suppliers.form.contact')} error={errors.contact_person?.message}><Input {...form.register('contact_person')} /></FormField>
          <FormField label={t('suppliers.form.phone')} error={errors.phone?.message}><Input type="tel" {...form.register('phone')} /></FormField>
          <FormField label={t('suppliers.form.email')} error={errors.email?.message}><Input type="email" {...form.register('email')} /></FormField>
          <FormField label={t('suppliers.form.bin')} error={errors.tax_number?.message}><Input {...form.register('tax_number')} /></FormField>
          <FormField label={t('suppliers.form.terms')} error={errors.payment_terms_days?.message}><Input inputMode="numeric" {...form.register('payment_terms_days')} /></FormField>
          <FormField label={t('suppliers.form.opening')} error={errors.opening_balance?.message} hint={t('suppliers.form.openingHint')}>
            <Input inputMode="decimal" {...form.register('opening_balance')} />
          </FormField>
          <FormField label={t('suppliers.form.address')} error={errors.address?.message} className="sm:col-span-2"><Textarea rows={2} {...form.register('address')} /></FormField>
          <FormField label={t('suppliers.form.notes')} error={errors.notes?.message} className="sm:col-span-2"><Textarea rows={2} {...form.register('notes')} /></FormField>
          <Controller control={form.control} name="is_active" render={({ field }) => (
            <div className="flex items-center gap-2 sm:col-span-2">
              <Switch id="supplier-active" checked={field.value} onCheckedChange={field.onChange} />
              <Label htmlFor="supplier-active">{t('suppliers.form.active')}</Label>
            </div>
          )} />
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>{t('common.cancel')}</Button>
          <Button type="submit" form="supplier-form" disabled={save.isPending}>
            {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            {supplier ? t('suppliers.form.saveChanges') : t('suppliers.form.create')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function SuppliersPage() {
  const me = useAuth()
  const can = useCan()
  const { t, money } = useI18n()
  const canManage = can('suppliers.manage')
  const canViewAccounts = can('purchases.view')
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [archived, setArchived] = useState(false)
  const [editing, setEditing] = useState<Supplier | null | undefined>(undefined)
  const [archiving, setArchiving] = useState<Supplier | null>(null)
  const [statementFor, setStatementFor] = useState<string | null>(null)
  const debouncedSearch = useDebouncedValue(search)
  const archive = useArchiveSupplierMutation()
  const filters = { search: debouncedSearch || undefined, archived }
  const { data, error, isPending, refetch } = useSuppliersQuery({ page, ...filters })
  const balances = useSupplierBalancesQuery(data?.items.map((s) => s.id) ?? [], canViewAccounts)
  const currency = me.organization?.base_currency
  const showActions = canManage || canViewAccounts

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={t('suppliers.title')}
        description={t('suppliers.description')}
        actions={
          <>
            <ExportMenu list="suppliers" title={t('suppliers.export')} query={supplierListQuery(filters)} disabled={!data?.items.length} />
            <ImportButton type="suppliers" label={t('suppliers.import')} />
            {canManage && <Button onClick={() => setEditing(null)}><PlusIcon data-icon="inline-start" /> {t('suppliers.new')}</Button>}
          </>
        }
      />
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative w-full max-w-sm">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input aria-label={t('suppliers.search')} placeholder={t('suppliers.searchPlaceholder')} className="pl-8" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1) }} />
        </div>
        <div className="flex items-center gap-2">
          <Switch id="suppliers-archived" checked={archived} onCheckedChange={(v) => { setArchived(v); setPage(1) }} />
          <Label htmlFor="suppliers-archived" className="font-normal">{t('suppliers.archived')}</Label>
        </div>
      </div>

      {isPending ? (
        <LoadingState rows={5} label={t('suppliers.loading')} />
      ) : error ? (
        <ErrorState error={error} onRetry={() => refetch()} />
      ) : data.items.length === 0 ? (
        <EmptyState title={t('suppliers.empty')} />
      ) : (
        <>
          <div className="overflow-x-auto rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t('suppliers.col.code')}</TableHead>
                  <TableHead>{t('suppliers.col.name')}</TableHead>
                  <TableHead className="hidden md:table-cell">{t('suppliers.col.contact')}</TableHead>
                  <TableHead className="hidden sm:table-cell">{t('suppliers.col.terms')}</TableHead>
                  <TableHead className="hidden text-right lg:table-cell">{canViewAccounts ? t('suppliers.col.balanceOwed') : t('suppliers.col.openingBalance')}</TableHead>
                  <TableHead>{t('suppliers.col.status')}</TableHead>
                  {showActions && <TableHead className="w-32"><span className="sr-only">{t('suppliers.col.actions')}</span></TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((s) => (
                  <TableRow key={s.id}>
                    <TableCell className="font-mono text-xs">{s.code}</TableCell>
                    <TableCell className="font-medium"><Link to={`/suppliers/${s.id}`} className="underline-offset-4 hover:underline">{s.name}</Link></TableCell>
                    <TableCell className="hidden text-sm text-muted-foreground md:table-cell">{[s.contact_person, s.phone].filter(Boolean).join(' · ') || '—'}</TableCell>
                    <TableCell className="hidden sm:table-cell">{s.payment_terms_days ? t('suppliers.terms.days', { days: String(s.payment_terms_days) }) : t('suppliers.terms.cash')}</TableCell>
                    <TableCell className="hidden text-right font-mono text-sm lg:table-cell">
                      {canViewAccounts ? (balances.data?.[s.id] !== undefined ? money(balances.data[s.id], currency) : '…') : money(s.opening_balance, currency)}
                    </TableCell>
                    <TableCell>{s.archived_at ? <Badge variant="outline">{t('suppliers.status.archived')}</Badge> : <Badge variant={s.is_active ? 'success' : 'outline'}>{s.is_active ? t('suppliers.status.active') : t('suppliers.status.inactive')}</Badge>}</TableCell>
                    {showActions && (
                      <TableCell className="text-right">
                        {canViewAccounts && (
                          <Button variant="ghost" size="icon-sm" aria-label={t('suppliers.action.statement', { name: s.name })} onClick={() => setStatementFor(s.id)}><FileTextIcon /></Button>
                        )}
                        {!canManage ? null : s.archived_at ? (
                          <Button variant="ghost" size="icon-sm" aria-label={t('suppliers.action.restore', { name: s.name })} onClick={() => archive.mutate({ id: s.id, restore: true }, { onSuccess: () => toast.success(t('suppliers.restored', { name: s.name })), onError: (e) => toast.error(errorMessage(e)) })}>
                            <ArchiveRestoreIcon />
                          </Button>
                        ) : (
                          <>
                            <Button variant="ghost" size="icon-sm" aria-label={t('suppliers.action.edit', { name: s.name })} onClick={() => setEditing(s)}><PencilIcon /></Button>
                            <Button variant="ghost" size="icon-sm" aria-label={t('suppliers.action.archive', { name: s.name })} onClick={() => setArchiving(s)}><ArchiveIcon /></Button>
                          </>
                        )}
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <PaginationBar pagination={data.pagination} onPageChange={setPage} />
        </>
      )}

      {canManage && <SupplierDialog supplier={editing ?? null} open={editing !== undefined} onOpenChange={(o) => !o && setEditing(undefined)} />}
      <ConfirmDialog
        open={archiving !== null}
        onOpenChange={(o) => !o && setArchiving(null)}
        title={t('suppliers.archiveTitle', { name: archiving?.name ?? '' })}
        description={t('suppliers.archiveDescription')}
        confirmLabel={t('suppliers.archiveConfirm')}
        pending={archive.isPending}
        onConfirm={() => archiving && archive.mutate({ id: archiving.id }, { onSuccess: () => toast.success(t('suppliers.archivedToast', { name: archiving.name })), onError: (e) => toast.error(errorMessage(e)), onSettled: () => setArchiving(null) })}
      />
      {canViewAccounts && <SupplierStatementSheet supplierId={statementFor} onOpenChange={(o) => !o && setStatementFor(null)} />}
    </div>
  )
}
