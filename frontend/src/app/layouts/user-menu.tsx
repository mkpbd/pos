import { lazy, Suspense, useState } from 'react'
import { useNavigate } from 'react-router'
import { LanguagesIcon, LogOutIcon, UserCogIcon } from 'lucide-react'
import { toast } from 'sonner'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useLogoutMutation } from '@/features/auth/api'
import { ClockMenuItems } from '@/features/hr/components/clock'
import { useAuth, useCan } from '@/features/auth/use-auth'
import { useLocaleMutation } from '@/features/profile/api'
import { useI18n } from '@/i18n/use-i18n'
import { errorMessage } from '@/i18n/api-errors'
import { parseLocale } from '@/lib/i18n/locales'

// U1: loaded only for those who may design pages, when they open the menu.
const DesignThisPage = lazy(() => import('@/features/app-designs/design-this-page'))

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('')
}

export function UserMenu() {
  const me = useAuth()
  const can = useCan()
  const navigate = useNavigate()
  const logout = useLogoutMutation()
  const { t, locale } = useI18n()
  const changeLocale = useLocaleMutation()
  const [open, setOpen] = useState(false)

  // BN1: the quick switch saves the language on the user (same as Profile → Language).
  const switchLocale = (value: string) => {
    const next = parseLocale(value)
    if (!next || next === locale) return
    changeLocale.mutate(next, { onError: (error) => toast.error(`${t('shell.language.saveFailed')} ${errorMessage(error)}`) })
  }

  const signOut = () =>
    logout.mutate(undefined, {
      onSettled: () => navigate('/login', { replace: true }),
      onError: () => toast.error(t('shell.user.signOutFailed')),
    })

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={t('shell.user.menu')} className="rounded-full">
          <Avatar className="size-8">
            <AvatarFallback>{initials(me.user.name)}</AvatarFallback>
          </Avatar>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="flex flex-col gap-0.5">
          <span className="truncate">{me.user.name}</span>
          <span className="truncate text-xs font-normal text-muted-foreground">{me.user.email}</span>
          {me.organization && <span className="truncate text-xs font-normal text-muted-foreground">{me.organization.name}</span>}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {/* HR1: clock in / out for a user linked to an employee. */}
        <ClockMenuItems open={open} />
        <DropdownMenuLabel className="flex items-center gap-2 text-xs font-normal text-muted-foreground">
          <LanguagesIcon className="size-3.5" aria-hidden /> {t('shell.user.language')}
        </DropdownMenuLabel>
        <DropdownMenuRadioGroup value={locale} onValueChange={switchLocale}>
          <DropdownMenuRadioItem value="en">{t('shell.language.en')}</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="bn">{t('shell.language.bn')}</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        {me.app_designs && can('app_design.manage') && (
          <Suspense fallback={null}>
            <DesignThisPage />
          </Suspense>
        )}
        <DropdownMenuItem onSelect={() => navigate('/profile')}>
          <UserCogIcon /> {t('shell.user.profile')}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={signOut} disabled={logout.isPending}>
          <LogOutIcon /> {t('shell.user.signOut')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
