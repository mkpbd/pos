import { useState } from 'react'
import { XIcon } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { BranchSummary } from '@/features/auth/types'
import { usePermissionCatalogQuery, type Role } from '@/features/roles/api'
import { permissionDescription, permissionModule, roleName } from '@/features/roles/labels'
import type { OverrideEffect } from '@/features/users/api'
import { useI18n } from '@/i18n/use-i18n'

/** Most matches shown at once in the permission finder. */
const MAX_MATCHES = 30

type BranchRolesProps = {
  /** The branches the user is a member of (a branch role needs membership). */
  branches: BranchSummary[]
  roles: Role[]
  value: Record<string, string[]>
  onChange: (value: Record<string, string[]>) => void
  disabled: boolean
}

/** AC1: roles that apply only while the user works in one branch. */
export function BranchRolesSection({ branches, roles, value, onChange, disabled }: BranchRolesProps) {
  const i18n = useI18n()
  const { t } = i18n

  const toggle = (branchId: string, roleId: string) => {
    const current = value[branchId] ?? []
    const next = current.includes(roleId) ? current.filter((id) => id !== roleId) : [...current, roleId]
    onChange({ ...value, [branchId]: next })
  }

  return (
    <fieldset className="flex flex-col gap-2 sm:col-span-2" disabled={disabled}>
      <legend className="mb-1 text-sm font-medium">
        {t('users.form.branchRoles')} {disabled && <span className="font-normal text-muted-foreground">{t('users.form.ownAccess')}</span>}
      </legend>
      <p className="text-xs text-muted-foreground">{t('users.form.branchRolesHint')}</p>
      {branches.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('users.form.branchRolesEmpty')}</p>
      ) : (
        branches.map((branch) => (
          <div key={branch.id} role="group" aria-label={t('users.form.branchRolesGroup', { branch: branch.name })} className="flex flex-col gap-1.5 rounded-md border p-2">
            <span className="text-sm font-medium">
              {branch.name} <span className="font-normal text-muted-foreground">({branch.code})</span>
            </span>
            <div className="flex flex-wrap gap-1.5">
              {roles.map((role) => {
                const on = (value[branch.id] ?? []).includes(role.id)
                return (
                  <Button key={role.id} type="button" size="sm" variant={on ? 'default' : 'outline'} aria-pressed={on} onClick={() => toggle(branch.id, role.id)}>
                    {roleName(i18n, role)}
                  </Button>
                )
              })}
            </div>
          </div>
        ))
      )}
    </fieldset>
  )
}

type OverridesProps = {
  value: Record<string, OverrideEffect>
  onChange: (value: Record<string, OverrideEffect>) => void
  disabled: boolean
}

/** AC1: org-wide extra (grant) or blocked (deny) permissions for one user; a block beats every role. */
export function PermissionOverridesSection({ value, onChange, disabled }: OverridesProps) {
  const i18n = useI18n()
  const { t } = i18n
  const catalog = usePermissionCatalogQuery()
  const [search, setSearch] = useState('')
  const term = search.trim().toLowerCase()

  const descriptions = new Map(
    (catalog.data ?? []).flatMap((group) => group.permissions.map((p) => [p.name, permissionDescription(i18n, p)] as const)),
  )
  let shown = 0
  const matches = term === ''
    ? []
    : (catalog.data ?? [])
        .map((group) => ({
          module: group.module,
          permissions: group.permissions.filter((p) => {
            if (shown >= MAX_MATCHES) return false
            const hit = p.name.toLowerCase().includes(term) || permissionDescription(i18n, p).toLowerCase().includes(term)
            if (hit) shown++
            return hit
          }),
        }))
        .filter((group) => group.permissions.length > 0)

  const set = (permission: string, effect: OverrideEffect) => onChange({ ...value, [permission]: effect })
  const remove = (permission: string) => {
    const next = { ...value }
    delete next[permission]
    onChange(next)
  }
  const entries = Object.entries(value).sort(([a], [b]) => a.localeCompare(b))

  return (
    <fieldset className="flex flex-col gap-2 sm:col-span-2" disabled={disabled}>
      <legend className="mb-1 text-sm font-medium">
        {t('users.form.overrides')} {disabled && <span className="font-normal text-muted-foreground">{t('users.form.ownAccess')}</span>}
      </legend>
      <p className="text-xs text-muted-foreground">{t('users.form.overridesHint')}</p>

      {entries.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('users.form.noOverrides')}</p>
      ) : (
        <ul className="flex flex-wrap gap-1.5" aria-label={t('users.form.overrides')}>
          {entries.map(([permission, effect]) => (
            <li key={permission}>
              <Badge variant={effect === 'deny' ? 'destructive' : 'success'} className="h-auto py-1" title={descriptions.get(permission)}>
                {effect === 'deny' ? t('users.form.blocked') : t('users.form.allowed')}: {permission}
                {!disabled && (
                  <button type="button" className="rounded-sm opacity-70 hover:opacity-100" aria-label={t('users.form.removeOverride', { permission })} onClick={() => remove(permission)}>
                    <XIcon aria-hidden />
                  </button>
                )}
              </Badge>
            </li>
          ))}
        </ul>
      )}

      {!disabled && (
        <div className="flex flex-col gap-2">
          <Label htmlFor="override-search" className="text-xs font-normal">{t('users.form.overrideSearch')}</Label>
          <Input id="override-search" type="search" value={search} onChange={(e) => setSearch(e.target.value)} autoComplete="off" />
          {catalog.isError && <p className="text-sm text-destructive">{t('users.form.catalogFailed')}</p>}
          {term !== '' && catalog.data && matches.length === 0 && (
            <p className="text-sm text-muted-foreground">{t('users.form.overrideNoMatch', { search: search.trim() })}</p>
          )}
          {matches.map((group) => (
            <div key={group.module} className="flex flex-col gap-1">
              <span className="text-xs font-semibold text-muted-foreground">{permissionModule(i18n, group.module)}</span>
              {group.permissions.map((p) => (
                <div key={p.name} className="flex flex-wrap items-center gap-2 rounded-md border p-2">
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="font-mono text-xs">{p.name}</span>
                    <span className="text-xs text-muted-foreground">{permissionDescription(i18n, p)}</span>
                  </span>
                  <Button type="button" size="sm" variant={value[p.name] === 'grant' ? 'default' : 'outline'} aria-label={t('users.form.allowNamed', { permission: p.name })} aria-pressed={value[p.name] === 'grant'} onClick={() => set(p.name, 'grant')}>
                    {t('users.form.allow')}
                  </Button>
                  <Button type="button" size="sm" variant={value[p.name] === 'deny' ? 'destructive' : 'outline'} aria-label={t('users.form.blockNamed', { permission: p.name })} aria-pressed={value[p.name] === 'deny'} onClick={() => set(p.name, 'deny')}>
                    {t('users.form.block')}
                  </Button>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </fieldset>
  )
}
