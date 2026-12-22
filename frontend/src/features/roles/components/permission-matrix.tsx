import { useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { CheckIcon, ChevronDownIcon, ChevronRightIcon, CopyIcon, GitCompareIcon, Loader2Icon, LockIcon, MinusIcon, SearchIcon } from 'lucide-react'
import { toast } from 'sonner'
import { EmptyState } from '@/components/common/state-views'
import { UnsavedGuard } from '@/components/common/unsaved-guard'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { useSaveRolePermissionsMutation, type PermissionGroup, type Role } from '@/features/roles/api'
import { CopyRoleDialog } from '@/features/roles/components/copy-role-dialog'
import { permissionDescription, permissionModule, roleName } from '@/features/roles/labels'
import { errorMessage } from '@/i18n/api-errors'
import { useI18n, type I18n } from '@/i18n/use-i18n'
import { fieldErrorMap } from '@/lib/forms'
import { cn } from '@/lib/utils'

type Props = {
  roles: Role[]
  catalog: PermissionGroup[]
  /** roles.manage: custom-role columns are editable, copy is offered. */
  canManage: boolean
}

type Permission = PermissionGroup['permissions'][number]
type Group = { module: string; label: string; all: Permission[]; shown: Permission[] }

const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && b.every((p) => a.includes(p))

/** Catalog groups with their translated label, narrowed to the permissions matching the search (module, key or description). */
function filterCatalog(i18n: I18n, catalog: PermissionGroup[], query: string): Group[] {
  const needle = query.trim().toLocaleLowerCase()
  const hit = (...texts: string[]) => texts.some((text) => text.toLocaleLowerCase().includes(needle))

  return catalog
    .map((group) => {
      const label = permissionModule(i18n, group.module)
      const shown = !needle || hit(group.module, label)
        ? group.permissions
        : group.permissions.filter((p) => hit(p.name, p.description, permissionDescription(i18n, p)))
      return { module: group.module, label, all: group.permissions, shown }
    })
    .filter((group) => group.shown.length > 0)
}

/**
 * AC2: permissions (rows, grouped by module) × roles (columns). Built-in roles are read-only; custom
 * roles are edited in place and saved together, one update per changed role, each with its own
 * outcome. Also "Copy role" and "Compare two roles".
 */
export function PermissionMatrix({ roles, catalog, canManage }: Props) {
  const i18n = useI18n()
  const { t } = i18n
  const save = useSaveRolePermissionsMutation()
  const [draft, setDraft] = useState<Record<string, string[]>>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [query, setQuery] = useState('')
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set())
  const [copying, setCopying] = useState<Role | null>(null)
  const [comparing, setComparing] = useState(false)
  const [pair, setPair] = useState<[string, string]>([roles[0]?.id ?? '', roles[1]?.id ?? ''])

  const granted = useMemo(() => new Map(roles.map((role) => [role.id, new Set(draft[role.id] ?? role.permissions)])), [roles, draft])
  const has = (role: Role, permission: string) => granted.get(role.id)?.has(permission) ?? false
  const groups = useMemo(() => filterCatalog(i18n, catalog, query), [i18n, catalog, query])
  const changed = roles.filter((role) => !role.is_system && draft[role.id] !== undefined)
  const editable = (role: Role) => canManage && !role.is_system && !save.isPending
  // UX-AP-01: unsaved ticks are asked about before the page is left.
  const leavingRef = useRef(false)

  const toggle = (role: Role, permission: string, on: boolean) =>
    setDraft((prev) => {
      const next = new Set(prev[role.id] ?? role.permissions)
      if (on) next.add(permission)
      else next.delete(permission)
      const list = [...next].sort()
      const rest = { ...prev }
      delete rest[role.id]
      return sameSet(list, role.permissions) ? rest : { ...rest, [role.id]: list }
    })

  const toggleGroup = (module: string) =>
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (!next.delete(module)) next.add(module)
      return next
    })

  const saveChanges = () =>
    save.mutate(changed.map((role) => ({ role, permissions: draft[role.id] ?? role.permissions })), {
      onSuccess: (failures) => {
        const failed = Object.keys(failures)
        const saved = changed.length - failed.length
        setDraft((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => failed.includes(id))))
        setErrors(Object.fromEntries(failed.map((id) => [id, Object.values(fieldErrorMap(failures[id]))[0] ?? errorMessage(failures[id])])))
        if (saved > 0) toast.success(t('roles.matrix.saved', { count: saved }))
        if (failed.length > 0) toast.error(t('roles.matrix.failed', { count: failed.length }))
      },
      onError: (error) => toast.error(errorMessage(error)),
    })

  const discard = () => {
    setDraft({})
    setErrors({})
  }

  // Arrow keys move between the tick boxes (skipping read-only columns); Space ticks.
  const onGridKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const cell = (event.target as HTMLElement).dataset.cell
    const step = ({ ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] } as Record<string, [number, number]>)[event.key]
    if (!cell || !step) return
    const [row = 0, col = 0] = cell.split(':').map(Number)
    for (let r = row + step[0], c = col + step[1]; ; r += step[0], c += step[1]) {
      const next = event.currentTarget.querySelector<HTMLButtonElement>(`[data-cell="${r}:${c}"]`)
      if (!next) return
      if (!next.disabled) {
        event.preventDefault()
        next.focus()
        return
      }
    }
  }

  let rowIndex = 0

  return (
    <div className="flex flex-col gap-4">
      <UnsavedGuard when={changed.length > 0} leavingRef={leavingRef} />
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full max-w-sm">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            type="search"
            aria-label={t('roles.matrix.search')}
            placeholder={t('roles.matrix.searchPlaceholder')}
            className="pl-8"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <Button variant="outline" aria-pressed={comparing} onClick={() => setComparing((on) => !on)}>
          <GitCompareIcon data-icon="inline-start" /> {comparing ? t('roles.matrix.compareClose') : t('roles.matrix.compare')}
        </Button>
      </div>

      {comparing ? (
        <CompareRoles roles={roles} groups={groups} pair={pair} onPairChange={setPair} has={has} />
      ) : groups.length === 0 ? (
        <EmptyState title={t('roles.matrix.noMatches', { query: query.trim() })} />
      ) : (
        <>
          {roles.some((role) => role.is_system) && <p className="text-sm text-muted-foreground">{t('roles.matrix.readOnlyHint')}</p>}
          <div className="max-h-[70svh] overflow-auto rounded-md border" onKeyDown={onGridKeyDown}>
            <table className="w-full border-separate border-spacing-0 text-sm" aria-label={t('roles.matrix.table')}>
              <thead>
                <tr>
                  <th scope="col" className="sticky top-0 left-0 z-30 min-w-48 border-b bg-muted px-3 py-2 text-left align-bottom font-medium sm:min-w-64">
                    {t('roles.matrix.permission')}
                  </th>
                  {roles.map((role) => (
                    <th key={role.id} scope="col" className="sticky top-0 z-20 min-w-28 border-b border-l bg-muted px-2 py-2 align-bottom font-medium">
                      <div className="flex flex-col items-center gap-1">
                        <span className="flex items-center gap-1 text-center">
                          {role.is_system && <LockIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />}
                          {roleName(i18n, role)}
                        </span>
                        {role.is_system && <span className="sr-only">{t('roles.matrix.builtIn')}</span>}
                        {canManage && (
                          <Button variant="ghost" size="icon-xs" aria-label={t('roles.matrix.copy', { name: roleName(i18n, role) })} onClick={() => setCopying(role)}>
                            <CopyIcon />
                          </Button>
                        )}
                        {errors[role.id] && <p role="alert" className="max-w-40 text-xs font-normal text-destructive">{errors[role.id]}</p>}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              {groups.map((group) => {
                const open = query.trim() !== '' || !collapsed.has(group.module)
                return (
                  <tbody key={group.module}>
                    <tr>
                      <th scope="rowgroup" className="sticky left-0 z-10 border-b bg-card px-1 py-1 text-left">
                        <Button variant="ghost" size="sm" aria-expanded={open} onClick={() => toggleGroup(group.module)} className="font-semibold">
                          {open ? <ChevronDownIcon data-icon="inline-start" /> : <ChevronRightIcon data-icon="inline-start" />}
                          {group.label}
                        </Button>
                      </th>
                      {roles.map((role) => (
                        <td key={role.id} className="border-b border-l bg-card px-2 py-1 text-center text-xs text-muted-foreground tabular-nums">
                          {group.all.filter((p) => has(role, p.name)).length}/{group.all.length}
                        </td>
                      ))}
                    </tr>
                    {open && group.shown.map((permission) => {
                      const row = rowIndex++
                      const label = permissionDescription(i18n, permission)
                      return (
                        <tr key={permission.name} className="hover:bg-muted/40">
                          <th scope="row" className="sticky left-0 z-10 border-b bg-card px-3 py-1.5 text-left font-normal">
                            <span className="block">{label}</span>
                            <span className="block font-mono text-xs text-muted-foreground">{permission.name}</span>
                          </th>
                          {roles.map((role, col) => {
                            const on = has(role, permission.name)
                            const dirty = on !== role.permissions.includes(permission.name)
                            return (
                              <td key={role.id} className={cn('border-b border-l px-2 py-1.5 text-center', dirty && 'bg-primary/10')}>
                                <Checkbox
                                  data-cell={`${row}:${col}`}
                                  checked={on}
                                  disabled={!editable(role)}
                                  onCheckedChange={(checked) => toggle(role, permission.name, checked === true)}
                                  aria-label={t('roles.matrix.cell', { role: roleName(i18n, role), permission: label })}
                                />
                              </td>
                            )
                          })}
                        </tr>
                      )
                    })}
                  </tbody>
                )
              })}
            </table>
          </div>
        </>
      )}

      {canManage && (changed.length > 0 || Object.keys(errors).length > 0) && (
        <div className="sticky bottom-0 flex flex-wrap items-center justify-end gap-3 border-t bg-background py-3">
          <p className="mr-auto text-sm text-muted-foreground" aria-live="polite">{t('roles.matrix.unsaved', { count: changed.length })}</p>
          <Button variant="outline" onClick={discard} disabled={save.isPending}>{t('roles.matrix.discard')}</Button>
          <Button onClick={saveChanges} disabled={save.isPending || changed.length === 0}>
            {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            {t('roles.matrix.save')}
          </Button>
        </div>
      )}

      <CopyRoleDialog role={copying} permissions={copying ? [...(granted.get(copying.id) ?? [])].sort() : []} onClose={() => setCopying(null)} />
    </div>
  )
}

type CompareProps = {
  roles: Role[]
  groups: Group[]
  pair: [string, string]
  onPairChange: (pair: [string, string]) => void
  has: (role: Role, permission: string) => boolean
}

/** Two roles side by side, only the permissions where they differ (unsaved matrix changes included). */
function CompareRoles({ roles, groups, pair, onPairChange, has }: CompareProps) {
  const i18n = useI18n()
  const { t } = i18n
  const first = roles.find((role) => role.id === pair[0])
  const second = roles.find((role) => role.id === pair[1])
  const differing = first && second
    ? groups.map((group) => ({ ...group, shown: group.shown.filter((p) => has(first, p.name) !== has(second, p.name)) })).filter((group) => group.shown.length > 0)
    : []

  const picker = (index: 0 | 1, label: string) => (
    <div className="flex min-w-48 flex-col gap-1.5">
      <Label htmlFor={`compare-${index}`}>{label}</Label>
      <Select value={pair[index]} onValueChange={(id) => onPairChange(index === 0 ? [id, pair[1]] : [pair[0], id])}>
        <SelectTrigger id={`compare-${index}`} aria-label={label} className="w-full">
          <SelectValue placeholder={t('roles.matrix.comparePick')} />
        </SelectTrigger>
        <SelectContent>
          {roles.map((role) => <SelectItem key={role.id} value={role.id}>{roleName(i18n, role)}</SelectItem>)}
        </SelectContent>
      </Select>
    </div>
  )

  const mark = (on: boolean) => (on
    ? <><CheckIcon className="mx-auto size-4 text-primary" aria-hidden /><span className="sr-only">{t('roles.matrix.has')}</span></>
    : <><MinusIcon className="mx-auto size-4 text-muted-foreground" aria-hidden /><span className="sr-only">{t('roles.matrix.hasNot')}</span></>)

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end gap-3">
        {picker(0, t('roles.matrix.compareFirst'))}
        {picker(1, t('roles.matrix.compareSecond'))}
      </div>
      {first && second && (
        differing.length === 0 ? (
          <EmptyState title={t('roles.matrix.noDifferences')} />
        ) : (
          <>
            <p className="text-sm text-muted-foreground">{t('roles.matrix.compareHint')}</p>
            <div className="max-h-[70svh] overflow-auto rounded-md border">
              <table
                className="w-full border-separate border-spacing-0 text-sm"
                aria-label={t('roles.matrix.compareTable', { first: roleName(i18n, first), second: roleName(i18n, second) })}
              >
                <thead>
                  <tr>
                    <th scope="col" className="sticky top-0 left-0 z-30 min-w-48 border-b bg-muted px-3 py-2 text-left font-medium sm:min-w-64">{t('roles.matrix.permission')}</th>
                    <th scope="col" className="sticky top-0 z-20 min-w-28 border-b border-l bg-muted px-2 py-2 font-medium">{roleName(i18n, first)}</th>
                    <th scope="col" className="sticky top-0 z-20 min-w-28 border-b border-l bg-muted px-2 py-2 font-medium">{roleName(i18n, second)}</th>
                  </tr>
                </thead>
                {differing.map((group) => (
                  <tbody key={group.module}>
                    <tr>
                      <th scope="rowgroup" colSpan={3} className="sticky left-0 border-b bg-card px-3 py-1.5 text-left font-semibold">{group.label}</th>
                    </tr>
                    {group.shown.map((permission) => (
                      <tr key={permission.name}>
                        <th scope="row" className="sticky left-0 z-10 border-b bg-card px-3 py-1.5 text-left font-normal">
                          <span className="block">{permissionDescription(i18n, permission)}</span>
                          <span className="block font-mono text-xs text-muted-foreground">{permission.name}</span>
                        </th>
                        <td className="border-b border-l px-2 py-1.5 text-center">{mark(has(first, permission.name))}</td>
                        <td className="border-b border-l px-2 py-1.5 text-center">{mark(has(second, permission.name))}</td>
                      </tr>
                    ))}
                  </tbody>
                ))}
              </table>
            </div>
          </>
        )
      )}
    </div>
  )
}
