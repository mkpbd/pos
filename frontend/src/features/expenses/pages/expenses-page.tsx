import { useRef, useState } from 'react'
import { Link } from 'react-router'
import { AlertTriangleIcon, BanIcon, Loader2Icon, PencilIcon, PlusIcon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { FormField } from '@/components/common/form-field'
import { ExportMenu } from '@/components/common/export-menu'
import { PageHeader } from '@/components/common/page-header'
import { InDesignOrder, PageItem, PageItems, PagePart } from '@/components/common/page-part'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { useAuth, useCan } from '@/features/auth/use-auth'
import {
  useCreateExpenseMutation,
  useDeleteExpenseCategoryMutation,
  useExpenseCategoriesQuery,
  expensesListQuery,
  useExpensesQuery,
  useSaveExpenseCategoryMutation,
  useVoidExpenseMutation,
  type EntryType,
  type Expense,
  type ExpenseCategory,
} from '@/features/expenses/api'
import { isRetryable } from '@/features/returns/api'
import { errorMessage } from '@/i18n/api-errors'
import { methodLabel } from '@/i18n/labels'
import { useI18n } from '@/i18n/use-i18n'
import { ApiError } from '@/lib/api/client'
import { rich } from '@/lib/i18n/rich'
import { fieldErrorMap } from '@/lib/forms'
import { isZeroDecimal, MONEY_PATTERN } from '@/lib/money'
import { MONEY_METHODS, type MoneyMethod } from '@/lib/payment-methods'
import { useDebouncedValue } from '@/lib/use-debounced-value'
import { pageFrom, useUrlFilters } from '@/lib/use-url-filters'
import { useSessionStore } from '@/stores/session-store'

const ALL = 'all'
const todayIso = () => new Date().toLocaleDateString('en-CA')
const monthStartIso = () => `${todayIso().slice(0, 8)}01`

type Draft = { categoryId: string; amount: string; method: MoneyMethod; occurredOn: string; party: string; reference: string; notes: string }
const emptyDraft = (): Draft => ({ categoryId: '', amount: '', method: 'cash', occurredOn: todayIso(), party: '', reference: '', notes: '' })

/** Mounted inside DialogContent, so each opening starts with an empty entry. */
function EntryForm({ type, onOpenChange, create }: { type: EntryType; onOpenChange: (open: boolean) => void; create: ReturnType<typeof useCreateExpenseMutation> }) {
  const me = useAuth()
  const branchId = useSessionStore((s) => s.activeBranchId)
  const branch = me.branches.find((b) => b.id === branchId)
  const categories = useExpenseCategoriesQuery(type)
  const [draft, setDraft] = useState<Draft>(emptyDraft)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [needsSession, setNeedsSession] = useState(false)
  const pending = useRef<{ fingerprint: string; key: string } | null>(null)
  const set = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }))
  const { t, money } = useI18n()
  // UX-PE-01: a missing category is added here, without leaving the entry (a new shop has none).
  const saveCategory = useSaveExpenseCategoryMutation()
  const active = (categories.data ?? []).filter((c) => c.is_active)
  const noCategories = categories.isSuccess && active.length === 0
  const [adding, setAdding] = useState(false)
  const [newCategory, setNewCategory] = useState('')
  const [categoryError, setCategoryError] = useState<string | null>(null)
  const addCategory = () => {
    const name = newCategory.trim()
    if (!name || saveCategory.isPending) return
    setCategoryError(null)
    saveCategory.mutate({ input: { type, name, is_active: true } }, {
      onSuccess: (c) => {
        set({ categoryId: c.id })
        setErrors((prev) => {
          const next = { ...prev }
          delete next.expense_category_id
          return next
        })
        setNewCategory('')
        setAdding(false)
        toast.success(t('expenses.categories.saved', { name: c.name }))
      },
      onError: (err) => setCategoryError(fieldErrorMap(err).name ?? errorMessage(err)),
    })
  }

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!branchId) return
    const local: Record<string, string> = {}
    if (!draft.categoryId) local.expense_category_id = t('expenses.form.chooseCategory')
    if (!MONEY_PATTERN.test(draft.amount.trim()) || isZeroDecimal(draft.amount)) local.amount = t('expenses.form.amountInvalid')
    if (Object.keys(local).length > 0) return setErrors(local)

    const input = {
      type,
      branch_id: branchId,
      expense_category_id: draft.categoryId,
      amount: draft.amount.trim(),
      method: draft.method,
      occurred_on: draft.occurredOn,
      reference: draft.reference.trim() || null,
      party: draft.party.trim() || null,
      notes: draft.notes.trim() || null,
    }
    const fingerprint = JSON.stringify(input)
    if (pending.current?.fingerprint !== fingerprint) pending.current = { fingerprint, key: crypto.randomUUID() }

    create.mutate({ input, idempotencyKey: pending.current.key }, {
      onSuccess: (x) => {
        pending.current = null
        toast.success(t('expenses.form.recorded', { number: x.number, amount: money(x.amount, x.currency) }))
        onOpenChange(false)
      },
      onError: (err) => {
        if (!isRetryable(err)) pending.current = null
        setNeedsSession(err instanceof ApiError && err.code === 'CASH_SESSION_REQUIRED')
        setErrors(fieldErrorMap(err))
      },
    })
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t(`expenses.new.${type}`)}</DialogTitle>
        <DialogDescription>{branch ? t('expenses.form.bookedTo', { branch: branch.name }) : t('expenses.form.chooseBranch')} {type === 'expense' ? t('expenses.form.cashOut') : t('expenses.form.cashIn')}</DialogDescription>
      </DialogHeader>
      <p className="-mb-2 text-sm text-muted-foreground">{t('common.requiredNote')}</p>
      <form id="expense-form" onSubmit={submit} noValidate className="grid gap-4 sm:grid-cols-2">
        <FormField label={t('expenses.form.category')} error={errors.expense_category_id} className="sm:col-span-2" required>
          <Select value={draft.categoryId} onValueChange={(v) => set({ categoryId: v })}>
            <SelectTrigger className="w-full" aria-label={t('expenses.form.category')} aria-required><SelectValue placeholder={categories.isPending ? t('expenses.form.loading') : t('expenses.form.categoryPlaceholder')} /></SelectTrigger>
            <SelectContent>{active.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
          </Select>
        </FormField>
        <div className="-mt-2 flex flex-col gap-1.5 sm:col-span-2">
          {noCategories && <p className="text-sm text-muted-foreground">{t(`expenses.form.noCategories.${type}`)}</p>}
          {adding || noCategories ? (
            <div className="flex items-start gap-2">
              <div className="flex flex-1 flex-col gap-1">
                <Input
                  aria-label={t('expenses.form.newCategoryName')}
                  placeholder={t('expenses.categories.emptyHint')}
                  maxLength={100}
                  autoFocus={adding}
                  value={newCategory}
                  aria-invalid={categoryError ? true : undefined}
                  onChange={(e) => { setNewCategory(e.target.value); setCategoryError(null) }}
                  // Enter adds the category; it must not record the entry.
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addCategory() } }}
                />
                {categoryError && <p role="alert" className="text-xs text-destructive">{categoryError}</p>}
              </div>
              <Button type="button" variant="outline" disabled={!newCategory.trim() || saveCategory.isPending} onClick={addCategory}>
                {saveCategory.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
                {t('expenses.form.addCategory')}
              </Button>
            </div>
          ) : (
            <Button type="button" variant="link" size="sm" className="self-start px-0" onClick={() => setAdding(true)}>
              <PlusIcon data-icon="inline-start" /> {t('expenses.form.newCategory')}
            </Button>
          )}
        </div>
        <FormField label={t('expenses.form.amount')} error={errors.amount} required>
          <Input inputMode="decimal" className="font-mono" value={draft.amount} onChange={(e) => set({ amount: e.target.value })} />
        </FormField>
        <FormField label={t('expenses.form.method')} error={errors.method}>
          <Select value={draft.method} onValueChange={(v) => set({ method: v as MoneyMethod })}>
            <SelectTrigger className="w-full" aria-label={t('expenses.form.methodLabel')}><SelectValue /></SelectTrigger>
            <SelectContent>{(Object.keys(MONEY_METHODS) as MoneyMethod[]).map((m) => <SelectItem key={m} value={m}>{methodLabel(t, m)}</SelectItem>)}</SelectContent>
          </Select>
        </FormField>
        <FormField label={t('expenses.form.date')} error={errors.occurred_on}>
          <Input type="date" max={todayIso()} value={draft.occurredOn} onChange={(e) => set({ occurredOn: e.target.value || todayIso() })} />
        </FormField>
        <FormField label={t(`expenses.party.${type}`)} error={errors.party}>
          <Input maxLength={150} value={draft.party} onChange={(e) => set({ party: e.target.value })} />
        </FormField>
        <FormField label={t('expenses.form.reference')} error={errors.reference} className="sm:col-span-2">
          <Input maxLength={100} value={draft.reference} onChange={(e) => set({ reference: e.target.value })} placeholder={t('expenses.form.referencePlaceholder')} />
        </FormField>
        <FormField label={t('expenses.form.notes')} error={errors.notes} className="sm:col-span-2">
          <Textarea rows={2} maxLength={1000} value={draft.notes} onChange={(e) => set({ notes: e.target.value })} />
        </FormField>
      </form>
      {errors.form && (
        <div role="alert" className="flex gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm">
          <AlertTriangleIcon className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
          <span>
            {errors.form}
            {needsSession && <> {rich(t('expenses.form.openSession'), { registers: <Link to="/cash-registers" className="underline">{t('expenses.form.cashRegisters')}</Link> })}</>}
          </span>
        </div>
      )}
      <DialogFooter>
        <Button variant="outline" onClick={() => onOpenChange(false)} disabled={create.isPending}>{t('common.cancel')}</Button>
        <Button type="submit" form="expense-form" disabled={create.isPending || !branchId}>
          {create.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
          {t(`expenses.record.${type}`)}
        </Button>
      </DialogFooter>
    </>
  )
}

function EntryDialog({ type, open, onOpenChange }: { type: EntryType; open: boolean; onOpenChange: (open: boolean) => void }) {
  const create = useCreateExpenseMutation()
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!create.isPending) onOpenChange(o) }}>
      {/* UX-PE-02: a stray click outside must not throw away a typed entry; Cancel, × and Esc still close. */}
      <DialogContent className="sm:max-w-lg" onInteractOutside={(e) => e.preventDefault()}>
        <EntryForm type={type} onOpenChange={onOpenChange} create={create} />
      </DialogContent>
    </Dialog>
  )
}

function EntriesTab({ type, canManage }: { type: EntryType; canManage: boolean }) {
  const me = useAuth()
  const currency = me.organization?.base_currency
  const { t, money, locale, date } = useI18n()
  // PE-02: filters live in the URL, keyed by the tab's type so expense and income stay apart.
  const [params, setFilters] = useUrlFilters({ from: monthStartIso(), to: todayIso(), category: ALL, voided: '', search: '', page: '1' }, `${type}.`)
  const { from, to, search } = params
  const categoryId = params.category
  const voided = params.voided === '1'
  const page = pageFrom(params.page)
  const setPage = (next: number) => setFilters({ page: String(next) })
  const [creating, setCreating] = useState(false)
  const [voiding, setVoiding] = useState<Expense | null>(null)
  const [voidReason, setVoidReason] = useState('')
  const term = useDebouncedValue(search.trim())
  const categories = useExpenseCategoriesQuery(type)
  const voidEntry = useVoidExpenseMutation()
  const filters = { type, from, to, voided, expense_category_id: categoryId === ALL ? undefined : categoryId, search: term || undefined }
  const { data, error, isPending, refetch } = useExpensesQuery({ page, ...filters })
  // UX-PE-03: an empty list because of a filter (not the dates) offers a way back; the dates stay.
  const filtered = search.trim() !== '' || categoryId !== ALL || voided
  const clearFilters = () => setFilters({ category: ALL, voided: '', search: '', page: '1' })

  return (
    <div className="flex flex-col gap-4">
      <PagePart id="filters">
        <PageItems className="flex flex-wrap items-end gap-3">
          <PageItem id="from">
            {(words) => (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${type}-from`}>{words(t('expenses.filter.from'))}</Label>
                <Input id={`${type}-from`} type="date" className="w-40" value={from} max={to} onChange={(e) => setFilters({ from: e.target.value || from, page: '1' })} />
              </div>
            )}
          </PageItem>
          <PageItem id="to">
            {(words) => (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${type}-to`}>{words(t('expenses.filter.to'))}</Label>
                <Input id={`${type}-to`} type="date" className="w-40" value={to} min={from} max={todayIso()} onChange={(e) => setFilters({ to: e.target.value || to, page: '1' })} />
              </div>
            )}
          </PageItem>
          <PageItem id="category">
            <Select value={categoryId} onValueChange={(v) => setFilters({ category: v, page: '1' })}>
              <SelectTrigger className="w-48" aria-label={t('expenses.filter.category')}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>{t('expenses.filter.allCategories')}</SelectItem>
                {(categories.data ?? []).map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </PageItem>
          <PageItem id="search">
            {(words) => (
              <Input aria-label={words(t(`expenses.search.${type}`))} placeholder={words(t('expenses.filter.searchPlaceholder'))} className="max-w-xs" value={search} onChange={(e) => setFilters({ search: e.target.value, page: '1' })} />
            )}
          </PageItem>
          <PageItem id="voided">
            {(words) => (
              <div className="flex items-center gap-2 pb-2">
                <Switch id={`${type}-voided`} checked={voided} onCheckedChange={(v) => setFilters({ voided: v ? '1' : '', page: '1' })} />
                <Label htmlFor={`${type}-voided`} className="font-normal">{words(t('expenses.filter.voided'))}</Label>
              </div>
            )}
          </PageItem>
          <PageItems className="ml-auto flex flex-wrap items-center gap-2">
            <PageItem id="export"><ExportMenu list="expenses" title={t('expenses.export')} query={expensesListQuery(filters)} disabled={!data?.items.length} /></PageItem>
            {canManage && <PageItem id="create"><Button onClick={() => setCreating(true)}><PlusIcon data-icon="inline-start" /> {t(`expenses.new.${type}`)}</Button></PageItem>}
          </PageItems>
        </PageItems>
      </PagePart>

      {data && data.total !== null && (
        <PagePart id="summary">
          <PageItems className="flex flex-col gap-2">
            <PageItem id="total">
              <Card size="sm" className="self-start">
                <CardContent>
                  <CardTitle className="mb-2">{voided ? t(`expenses.voidedTotal.${type}`) : t(`expenses.total.${type}`)}</CardTitle>
                  <div className="font-mono text-xl font-bold text-primary" data-testid={`${type}-total`}>{money(data.total, currency)}</div>
                </CardContent>
              </Card>
            </PageItem>
            {data.byCategory.length > 0 && (
              <PageItem id="by_category">
                <div className="flex flex-wrap gap-2 text-sm" aria-label={t('expenses.byCategory')}>
                  {data.byCategory.map((c) => <Badge key={c.id} variant="outline" className="font-normal">{c.name}: <span className="font-mono">{money(c.total)}</span> ({c.entries})</Badge>)}
                </div>
              </PageItem>
            )}
          </PageItems>
        </PagePart>
      )}

      <PagePart id="table">
        {isPending ? (
          <LoadingState rows={5} label={t(`expenses.loading.${type}`)} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : data.items.length === 0 ? (
          filtered
            ? <EmptyState title={t('purchasing.filter.noMatch')} action={<Button variant="outline" onClick={clearFilters}>{t('purchasing.filter.clear')}</Button>} />
            : <EmptyState title={t(`expenses.empty.${type}`)} />
        ) : (
          <>
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead column="number">{t('expenses.col.number')}</TableHead>
                    <TableHead column="date">{t('expenses.col.date')}</TableHead>
                    <TableHead column="category">{t('expenses.col.category')}</TableHead>
                    <TableHead column="party" className="hidden md:table-cell">{t(`expenses.partyColumn.${type}`)}</TableHead>
                    <TableHead column="method" className="hidden sm:table-cell">{t('expenses.col.method')}</TableHead>
                    <TableHead column="amount" className="text-right">{t('expenses.col.amount')}</TableHead>
                    {canManage && !voided && <TableHead column="actions"><span className="sr-only">{t('expenses.col.actions')}</span></TableHead>}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((x) => (
                    <TableRow key={x.id}>
                      <TableCell column="number" className="font-mono text-sm">{x.number}</TableCell>
                      {/* UX-PE-04: a date without a time, read as UTC so it never moves to the day before. */}
                      <TableCell column="date" className="text-sm whitespace-nowrap">{date(x.occurred_on, { timeZone: 'UTC' })}</TableCell>
                      <TableCell column="category" className="text-sm">
                        {x.category.name}
                        {x.notes && <div className="text-xs text-muted-foreground">{x.notes}</div>}
                        {x.voided_at && <div className="text-xs text-destructive">{t('expenses.voidedBy', { name: x.voided_by?.name ?? '—', reason: x.void_reason ?? '' })}</div>}
                      </TableCell>
                      <TableCell column="party" className="hidden text-sm md:table-cell">{x.party ?? '—'}</TableCell>
                      <TableCell column="method" className="hidden text-sm sm:table-cell">{locale === 'en' ? x.method_label : methodLabel(t, x.method)}{x.reference && <div className="text-xs text-muted-foreground">{x.reference}</div>}</TableCell>
                      <TableCell column="amount" className="text-right font-mono">{money(x.amount, x.currency)}</TableCell>
                      {canManage && !voided && (
                        <TableCell column="actions" className="text-right">
                          <Button variant="ghost" size="icon-sm" aria-label={t('expenses.void', { number: x.number })} onClick={() => { setVoidReason(''); setVoiding(x) }}><BanIcon /></Button>
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <PagePart id="pagination"><PaginationBar pagination={data.pagination} onPageChange={setPage} /></PagePart>
          </>
        )}
      </PagePart>

      {canManage && <EntryDialog type={type} open={creating} onOpenChange={setCreating} />}
      <Dialog open={voiding !== null} onOpenChange={(o) => { if (!o && !voidEntry.isPending) setVoiding(null) }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t('expenses.void.title', { number: voiding?.number ?? '' })}</DialogTitle>
            <DialogDescription>{t(voiding?.method === 'cash' ? 'expenses.void.descriptionCash' : 'expenses.void.description', { amount: voiding ? money(voiding.amount, voiding.currency) : '' })}</DialogDescription>
          </DialogHeader>
          <form
            id="void-expense-form"
            className="flex flex-col gap-1.5"
            onSubmit={(e) => {
              e.preventDefault()
              if (!voiding || !voidReason.trim()) return
              voidEntry.mutate({ id: voiding.id, reason: voidReason.trim() }, {
                onSuccess: (x) => { toast.success(t('expenses.void.done', { number: x.number })); setVoiding(null) },
                onError: (err) => toast.error(err instanceof ApiError ? errorMessage(err) : t('expenses.void.failed')),
              })
            }}
          >
            <Label htmlFor="void-reason">{t('expenses.void.reason')}</Label>
            <Input id="void-reason" autoFocus maxLength={255} value={voidReason} onChange={(e) => setVoidReason(e.target.value)} placeholder={t('expenses.void.placeholder')} />
          </form>
          <DialogFooter>
            <Button variant="outline" onClick={() => setVoiding(null)}>{t('expenses.void.keep')}</Button>
            <Button type="submit" form="void-expense-form" variant="destructive" disabled={!voidReason.trim() || voidEntry.isPending}>{t('expenses.void.submit')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function CategoriesTab({ canManage }: { canManage: boolean }) {
  const { t } = useI18n()
  const categories = useExpenseCategoriesQuery()
  const save = useSaveExpenseCategoryMutation()
  const remove = useDeleteExpenseCategoryMutation()
  const [editing, setEditing] = useState<ExpenseCategory | null | undefined>(undefined)
  const [deleting, setDeleting] = useState<ExpenseCategory | null>(null)
  const [type, setType] = useState<EntryType>('expense')
  const [name, setName] = useState('')
  const [active, setActive] = useState(true)
  const [errors, setErrors] = useState<Record<string, string>>({})

  const open = (c: ExpenseCategory | null) => {
    setType(c?.type ?? 'expense')
    setName(c?.name ?? '')
    setActive(c?.is_active ?? true)
    setErrors({})
    setEditing(c)
  }

  return (
    <div className="flex flex-col gap-4">
      {canManage && <PageItem id="create">{(words) => <Button variant="outline" className="self-start" onClick={() => open(null)}><PlusIcon data-icon="inline-start" /> {words(t('expenses.categories.new'))}</Button>}</PageItem>}
      {categories.isPending ? (
        <LoadingState rows={3} label={t('expenses.categories.loading')} />
      ) : categories.error ? (
        <ErrorState error={categories.error} onRetry={() => categories.refetch()} />
      ) : categories.data.length === 0 ? (
        <EmptyState title={t('expenses.categories.empty')} description={t('expenses.categories.emptyHint')} />
      ) : (
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead column="category">{t('expenses.categories.col.category')}</TableHead>
                <TableHead column="type">{t('expenses.categories.col.type')}</TableHead>
                <TableHead column="status">{t('expenses.categories.col.status')}</TableHead>
                {canManage && <TableHead column="actions"><span className="sr-only">{t('expenses.col.actions')}</span></TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {categories.data.map((c) => (
                <TableRow key={c.id}>
                  <TableCell column="category" className="font-medium">{c.name}</TableCell>
                  <TableCell column="type" className="text-sm">{t(`expenses.type.${c.type}`)}</TableCell>
                  <TableCell column="status"><Badge variant={c.is_active ? 'success' : 'outline'}>{c.is_active ? t('expenses.categories.active') : t('expenses.categories.inactive')}</Badge></TableCell>
                  {canManage && (
                    <TableCell column="actions" className="text-right">
                      <Button variant="ghost" size="icon-sm" aria-label={t('expenses.categories.edit', { name: c.name })} onClick={() => open(c)}><PencilIcon /></Button>
                      <Button variant="ghost" size="icon-sm" aria-label={t('expenses.categories.delete', { name: c.name })} onClick={() => setDeleting(c)}><Trash2Icon /></Button>
                    </TableCell>
                  )}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <Dialog open={editing !== undefined} onOpenChange={(o) => { if (!o && !save.isPending) setEditing(undefined) }}>
        <DialogContent>
          <DialogHeader><DialogTitle>{editing ? t('expenses.categories.edit', { name: editing.name }) : t('expenses.categories.new')}</DialogTitle></DialogHeader>
          <form
            id="expense-category-form"
            noValidate
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              const input = editing ? { name: name.trim(), is_active: active } : { type, name: name.trim(), is_active: active }
              save.mutate({ id: editing?.id, input }, {
                onSuccess: (c) => { toast.success(t('expenses.categories.saved', { name: c.name })); setEditing(undefined) },
                onError: (err) => setErrors(fieldErrorMap(err)),
              })
            }}
          >
            {!editing && (
              <FormField label={t('expenses.categories.type')} error={errors.type}>
                <Select value={type} onValueChange={(v) => setType(v as EntryType)}>
                  <SelectTrigger className="w-full" aria-label={t('expenses.categories.type')}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="expense">{t('expenses.categoryType.expense')}</SelectItem>
                    <SelectItem value="income">{t('expenses.categoryType.income')}</SelectItem>
                  </SelectContent>
                </Select>
              </FormField>
            )}
            <FormField label={t('expenses.categories.name')} error={errors.name}>
              <Input autoFocus maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
            </FormField>
            <div className="flex items-center gap-2">
              <Switch id="expense-category-active" checked={active} onCheckedChange={setActive} />
              <Label htmlFor="expense-category-active" className="font-normal">{t('expenses.categories.active')}</Label>
            </div>
            {errors.form && <p role="alert" className="text-sm text-destructive">{errors.form}</p>}
          </form>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(undefined)} disabled={save.isPending}>{t('common.cancel')}</Button>
            <Button type="submit" form="expense-category-form" disabled={save.isPending || !name.trim()}>{t('common.save')}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(o) => !o && setDeleting(null)}
        title={t('expenses.categories.deleteTitle', { name: deleting?.name ?? '' })}
        description={t('expenses.categories.deleteDescription')}
        confirmLabel={t('expenses.categories.deleteConfirm')}
        destructive
        pending={remove.isPending}
        onConfirm={() => deleting && remove.mutate(deleting.id, { onSuccess: () => toast.success(t('expenses.categories.deleted', { name: deleting.name })), onError: (e) => toast.error(errorMessage(e)), onSettled: () => setDeleting(null) })}
      />
    </div>
  )
}

export function ExpensesPage() {
  const can = useCan()
  const { t } = useI18n()
  const canManage = can('expenses.manage')
  // PE-02: the open tab is in the URL too, so a reload shows the tab its filters belong to.
  const [view, setView] = useUrlFilters({ tab: 'expense' })

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('expenses.title')} description={t('expenses.description')} />
      <Tabs value={view.tab} onValueChange={(tab) => setView({ tab })}>
        <PagePart id="tabs">
          <TabsList>
            <InDesignOrder>
              <PageItem id="expense">{(words) => <TabsTrigger value="expense">{words(t('expenses.tab.expense'))}</TabsTrigger>}</PageItem>
              <PageItem id="income">{(words) => <TabsTrigger value="income">{words(t('expenses.tab.income'))}</TabsTrigger>}</PageItem>
              <PageItem id="categories">{(words) => <TabsTrigger value="categories">{words(t('expenses.tab.categories'))}</TabsTrigger>}</PageItem>
            </InDesignOrder>
          </TabsList>
        </PagePart>
        <TabsContent value="expense" className="pt-4"><EntriesTab type="expense" canManage={canManage} /></TabsContent>
        <TabsContent value="income" className="pt-4"><EntriesTab type="income" canManage={canManage} /></TabsContent>
        <TabsContent value="categories" className="pt-4"><PagePart id="categories"><CategoriesTab canManage={canManage} /></PagePart></TabsContent>
      </Tabs>
    </div>
  )
}
