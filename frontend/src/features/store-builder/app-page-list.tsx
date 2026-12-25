import { useState } from 'react'
import { Loader2Icon } from 'lucide-react'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { useAppDesignsQuery } from '@/features/app-designs/api'
import { canOpenDesign, groupRows, useDesignRows } from '@/features/app-designs/design-rows'
import { useDesignPage } from '@/features/app-designs/use-design-page'
import { useAuth } from '@/features/auth/use-auth'
import { useT } from '@/i18n/use-i18n'
import { matchScore } from './command-model'

/**
 * U4: the admin pages that can be designed, behind the button at the title of the one that is
 * open. Choosing one opens its design; a page without one gets its first design, made from the
 * page as it is today (as on "Page designs"). The editor saves what was changed here on the way.
 */
export function AppPageList({ current, onDone }: { /** The key of the open document, `app:<page id>`. */ current: string; onDone: () => void }) {
  const t = useT()
  const { data, error, refetch } = useAppDesignsQuery()
  const rows = useDesignRows(data)
  const design = useDesignPage()
  const organization = useAuth().organization?.id ?? ''
  const [search, setSearch] = useState('')

  if (!data) return <div className="p-3">{error ? <ErrorState error={error} onRetry={() => void refetch()} /> : <LoadingState rows={6} label={t('appDesigns.list.loading')} />}</div>

  const open = current.replace(/^app:/, '')
  const found = rows.filter(({ entry, page, name }) => matchScore(search, `${name} ${entry.title} ${t(page.group)} ${page.route}`, false) > 0)
  const choose = (page: string) => (page === open ? onDone() : design.mutate(page, { onSuccess: onDone }))

  return (
    <Command label={t('appDesigns.list.label')} shouldFilter={false} defaultValue={open} loop>
      <CommandInput autoFocus placeholder={t('appDesigns.list.search')} value={search} onValueChange={setSearch} />
      <CommandList className="max-h-[min(28rem,60vh)]" label={t('appDesigns.list.label')}>
        <CommandEmpty>{t('appDesigns.list.noMatch')}</CommandEmpty>
        {groupRows(found).map(([group, list]) => (
          <CommandGroup key={group} heading={t(group)}>
            {list.map((row) => {
              const { entry, name } = row
              const possible = canOpenDesign(row, organization)
              return (
                <CommandItem key={entry.page} value={entry.page} disabled={!possible || design.isPending} data-checked={entry.page === open} aria-current={entry.page === open ? 'page' : undefined} onSelect={() => choose(entry.page)}>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate">{name}</span>
                    {!possible && <span className="text-xs text-muted-foreground">{t('appDesigns.pick.needsRecord')}</span>}
                  </span>
                  {design.isPending && design.variables === entry.page ? (
                    <Loader2Icon className="animate-spin" aria-hidden />
                  ) : (
                    entry.document && <span className="shrink-0 text-xs text-muted-foreground">{t(entry.document.published ? 'appDesigns.pick.published' : 'appDesigns.pick.draft')}</span>
                  )}
                </CommandItem>
              )
            })}
          </CommandGroup>
        ))}
      </CommandList>
    </Command>
  )
}
