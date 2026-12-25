import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { pageFrom, useListState, useUrlFilters } from '@/lib/use-url-filters'
import { PencilIcon, PlusIcon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { ExportMenu } from '@/components/common/export-menu'
import { PageItem, PageItems, PagePart } from '@/components/common/page-part'
import { PaginationBar } from '@/components/common/pagination-bar'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useCan } from '@/features/auth/use-auth'
import { EmployeeFormDialog } from '@/features/hr/components/employee-form'
import { BranchSelect, HrPage } from '@/features/hr/components/hr-shell'
import { STATUS_VARIANT } from '@/features/hr/helpers'
import { useMoney } from '@/features/hr/payroll-helpers'
import {
  EMPLOYEE_STATUSES,
  employeesListQuery,
  useDeleteOrgUnitMutation,
  useEmployeesQuery,
  useOrgUnitsQuery,
  useSaveOrgUnitMutation,
  type EmployeeStatus,
  type OrgUnit,
  type OrgUnitKind,
} from '@/features/hr/api'
import { errorMessage } from '@/i18n/api-errors'
import { fieldErrorMap } from '@/lib/forms'
import { useDebouncedValue } from '@/lib/use-debounced-value'
import { useI18n, useT } from '@/i18n/use-i18n'

const ALL = '__all'


/** Departments or designations: add, rename, delete (unused only). */
function UnitsDialog({ kind, onClose }: { kind: OrgUnitKind | null; onClose: () => void }) {
  const t = useT()
  const units = useOrgUnitsQuery(kind ?? 'departments', kind !== null)
  const save = useSaveOrgUnitMutation(kind ?? 'departments')
  const remove = useDeleteOrgUnitMutation(kind ?? 'departments')
  const [editing, setEditing] = useState<OrgUnit | null>(null)
  const [name, setName] = useState('')
  const [error, setError] = useState<string | undefined>()

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    save.mutate({ id: editing?.id, name: name.trim() }, {
      onSuccess: (unit) => { toast.success(t('hr.units.saved', { name: unit.name })); setName(''); setEditing(null); setError(undefined) },
      onError: (err) => setError(Object.values(fieldErrorMap(err))[0]),
    })
  }

  return (
    <Dialog open={kind !== null} onOpenChange={(o) => { if (!o) { setEditing(null); setName(''); setError(undefined); onClose() } }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{kind && t(`hr.units.${kind}`)}</DialogTitle>
          <DialogDescription>{t('hr.units.description')}</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="flex gap-2">
          <Input aria-label={editing ? t('hr.units.renameTo', { name: editing.name }) : t('hr.units.newName')} maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
          <Button type="submit" disabled={!name.trim() || save.isPending}>{editing ? t('common.save') : t('common.add')}</Button>
          {editing && <Button type="button" variant="outline" onClick={() => { setEditing(null); setName('') }}>{t('common.cancel')}</Button>}
        </form>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {units.isPending ? (
          <LoadingState rows={2} />
        ) : (units.data ?? []).length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('hr.units.empty')}</p>
        ) : (
          <ul className="divide-y rounded-md border text-sm">
            {units.data?.map((u) => (
              <li key={u.id} className="flex items-center gap-2 px-3 py-1.5">
                <span className="flex-1">{u.name}</span>
                <span className="text-xs text-muted-foreground">{t('hr.units.employees', { count: u.employees ?? 0 })}</span>
                <Button variant="ghost" size="icon-sm" aria-label={t('hr.units.rename', { name: u.name })} onClick={() => { setEditing(u); setName(u.name) }}><PencilIcon /></Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={t('hr.units.delete', { name: u.name })}
                  disabled={remove.isPending}
                  onClick={() => remove.mutate(u.id, { onSuccess: () => toast.success(t('hr.units.deleted', { name: u.name })), onError: (err) => toast.error(errorMessage(err)) })}
                >
                  <Trash2Icon />
                </Button>
              </li>
            ))}
          </ul>
        )}
        <DialogFooter><Button variant="outline" onClick={onClose}>{t('common.close')}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export function EmployeesPage() {
  const t = useT()
  const { date } = useI18n()
  const can = useCan()
  const navigate = useNavigate()
  const canManage = can('hr.manage')
  const showSalary = can('payroll.view')
  const money = useMoney()
  // HR-02: the filters live in the URL, so Back from an employee shows the same list.
  const [url, setUrl] = useUrlFilters({ branch: '', department: ALL, designation: ALL, status: 'active', q: '', page: '1' })
  const { branch: branchId, department: departmentId, designation: designationId, q: search } = url
  const status: EmployeeStatus | typeof ALL = url.status === ALL || (EMPLOYEE_STATUSES as readonly string[]).includes(url.status) ? url.status as EmployeeStatus | typeof ALL : 'active'
  const page = pageFrom(url.page)
  const listState = useListState()
  const [creating, setCreating] = useState(false)
  const [units, setUnits] = useState<OrgUnitKind | null>(null)
  const term = useDebouncedValue(search.trim())
  const departments = useOrgUnitsQuery('departments')
  const designations = useOrgUnitsQuery('designations')
  const filters = {
    branch_id: branchId || undefined,
    department_id: departmentId === ALL ? undefined : departmentId,
    designation_id: designationId === ALL ? undefined : designationId,
    status: status === ALL ? undefined : status,
    search: term || undefined,
  }
  const { data, error, isPending, refetch } = useEmployeesQuery({ page, ...filters })
  const filter = (key: 'branch' | 'department' | 'designation' | 'status' | 'q') => (value: string) => setUrl({ [key]: value, page: '1' })
  // UX-HR-05: an empty list under narrowed filters says so and offers the way back to the default view.
  const filtered = branchId !== '' || departmentId !== ALL || designationId !== ALL || status !== 'active' || search.trim() !== ''
  const clearFilters = () => setUrl({ branch: '', department: ALL, designation: ALL, status: 'active', q: '', page: '1' })

  return (
    <HrPage
      title={t('hr.employees.title')}
      description={t('hr.employees.description')}
      actions={
        <>
          <PageItem id="export"><ExportMenu list="employees" query={employeesListQuery(filters)} disabled={!data?.items.length} /></PageItem>
          {canManage && <PageItem id="departments">{(words) => <Button variant="outline" onClick={() => setUnits('departments')}>{words(t('hr.units.departments'))}</Button>}</PageItem>}
          {canManage && <PageItem id="designations">{(words) => <Button variant="outline" onClick={() => setUnits('designations')}>{words(t('hr.units.designations'))}</Button>}</PageItem>}
          {canManage && <PageItem id="create">{(words) => <Button onClick={() => setCreating(true)}><PlusIcon data-icon="inline-start" /> {words(t('hr.employees.new'))}</Button>}</PageItem>}
        </>
      }
    >
      <PagePart id="filters">
        <PageItems className="flex flex-wrap items-end gap-3">
          <PageItem id="branch"><BranchSelect all value={branchId} onChange={filter('branch')} label={t('hr.filter.branch')} /></PageItem>
          <PageItem id="department">
            <Select value={departmentId} onValueChange={filter('department')}>
              <SelectTrigger className="w-44" aria-label={t('hr.filter.department')}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>{t('hr.filter.allDepartments')}</SelectItem>
                {(departments.data ?? []).map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </PageItem>
          <PageItem id="designation">
            <Select value={designationId} onValueChange={filter('designation')}>
              <SelectTrigger className="w-44" aria-label={t('hr.filter.designation')}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>{t('hr.filter.allDesignations')}</SelectItem>
                {(designations.data ?? []).map((d) => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </PageItem>
          <PageItem id="status">
            <Select value={status} onValueChange={filter('status')}>
              <SelectTrigger className="w-40" aria-label={t('hr.filter.status')}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>{t('hr.filter.allStatuses')}</SelectItem>
                {EMPLOYEE_STATUSES.map((s) => <SelectItem key={s} value={s}>{t(`hr.employeeStatus.${s}`)}</SelectItem>)}
              </SelectContent>
            </Select>
          </PageItem>
          <PageItem id="search">
            {(words) => <Input aria-label={words(t('hr.employees.search'))} placeholder={words(t('hr.employees.searchPlaceholder'))} className="max-w-xs" value={search} onChange={(e) => filter('q')(e.target.value)} />}
          </PageItem>
        </PageItems>
      </PagePart>

      <PagePart id="table">
        {isPending ? (
          <LoadingState rows={5} label={t('hr.employees.loading')} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => refetch()} />
        ) : data.items.length === 0 ? (
          filtered
            ? <EmptyState title={t('purchasing.filter.noMatch')} action={<Button variant="outline" onClick={clearFilters}>{t('purchasing.filter.clear')}</Button>} />
            : <EmptyState title={t('hr.employees.empty')} />
        ) : (
          <>
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead column="employee">{t('hr.col.employee')}</TableHead>
                    <TableHead column="branch" className="hidden md:table-cell">{t('hr.col.branch')}</TableHead>
                    <TableHead column="designation" className="hidden sm:table-cell">{t('hr.col.designation')}</TableHead>
                    <TableHead column="phone" className="hidden lg:table-cell">{t('hr.col.phone')}</TableHead>
                    <TableHead column="joined" className="hidden lg:table-cell">{t('hr.col.joined')}</TableHead>
                    {showSalary && <TableHead column="gross_salary" className="hidden text-right md:table-cell">{t('hr.col.grossSalary')}</TableHead>}
                    <TableHead column="status">{t('hr.col.status')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.items.map((e) => (
                    <TableRow key={e.id}>
                      <TableCell column="employee">
                        <Link to={`/hr/employees/${e.id}`} state={listState} className="font-medium hover:underline">{e.name}</Link>
                        <div className="font-mono text-xs text-muted-foreground">{e.code}{e.department?.name ? ` · ${e.department.name}` : ''}</div>
                      </TableCell>
                      <TableCell column="branch" className="hidden text-sm md:table-cell">{e.branch.name}</TableCell>
                      <TableCell column="designation" className="hidden text-sm sm:table-cell">{e.designation?.name ?? '—'}</TableCell>
                      <TableCell column="phone" className="hidden font-mono text-sm lg:table-cell">{e.phone}</TableCell>
                      <TableCell column="joined" className="hidden text-sm lg:table-cell">{date(e.joined_on)}</TableCell>
                      {showSalary && <TableCell column="gross_salary" className="hidden text-right font-mono md:table-cell">{e.gross_salary ? money(e.gross_salary) : '—'}</TableCell>}
                      <TableCell column="status"><Badge variant={STATUS_VARIANT[e.status]}>{t(`hr.employeeStatus.${e.status}`)}</Badge></TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            <PagePart id="pagination"><PaginationBar pagination={data.pagination} onPageChange={(p) => setUrl({ page: String(p) })} /></PagePart>
          </>
        )}
      </PagePart>

      {canManage && <EmployeeFormDialog open={creating} onClose={(saved) => { setCreating(false); if (saved) navigate(`/hr/employees/${saved.id}`) }} />}
      {canManage && <UnitsDialog kind={units} onClose={() => setUnits(null)} />}
    </HrPage>
  )
}
