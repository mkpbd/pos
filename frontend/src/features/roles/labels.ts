import { enumLabel } from '@/i18n/labels'
import type { I18n } from '@/i18n/use-i18n'

type Texts = Pick<I18n, 't' | 'locale'>

/**
 * BN3a: built-in roles and the permission catalog come from the server in English. English shows
 * the server's text; Bangla translates by system key / permission key / module, falling back to
 * the server's text for anything the dictionary does not know (custom roles are user data).
 */
export function roleName({ t, locale }: Texts, role: { name: string; system_key: string | null }): string {
  return locale === 'en' || !role.system_key ? role.name : enumLabel(t, 'roles.system', `${role.system_key}.name`, role.name)
}

export function roleDescription({ t, locale }: Texts, role: { description: string | null; system_key: string | null }): string | null {
  if (locale === 'en' || !role.system_key || role.description === null) return role.description
  return enumLabel(t, 'roles.system', `${role.system_key}.description`, role.description)
}

export function permissionDescription({ t, locale }: Texts, permission: { name: string; description: string }): string {
  return locale === 'en' ? permission.description : enumLabel(t, 'permissions', permission.name, permission.description)
}

export function permissionModule({ t, locale }: Texts, module: string): string {
  return locale === 'en' ? module : enumLabel(t, 'permissions.module', module, module)
}
