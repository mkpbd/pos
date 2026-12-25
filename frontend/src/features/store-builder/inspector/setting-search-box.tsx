import { useEffect, useId, useMemo, useState, type KeyboardEvent, type RefObject } from 'react'
import { SearchIcon, XIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useCloseLabel } from '@/components/ui/close-label'
import type { AdminMessageKey } from '@/i18n/types'
import { useT } from '@/i18n/use-i18n'
import { cn } from '@/lib/utils'
import { useEaseUi } from '../easy/ease-context'
import { findSettings, settingsIn, type Setting, type SettingTab } from './setting-search'

const TAB_KEY: Record<SettingTab, AdminMessageKey> = {
  content: 'builderInspector.tab.content',
  style: 'builderInspector.tab.style',
  advanced: 'builderInspector.tab.advanced',
}

/** The settings in the panel, read again while its forms load. */
function useSettings(root: RefObject<HTMLElement | null>): Setting[] {
  const [settings, setSettings] = useState<Setting[]>([])
  useEffect(() => {
    const el = root.current
    if (!el) return
    let frame = 0
    const read = () => setSettings(settingsIn(el))
    frame = requestAnimationFrame(read)
    const observer = new MutationObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(read)
    })
    observer.observe(el, { childList: true, subtree: true })
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [root])
  return settings
}

/**
 * U3 "Find a setting": a field over the selected item's settings in every tab. ARIA combobox +
 * listbox like the command box: the focus stays in the field, arrows move, Enter goes there, Esc closes.
 * `root` holds the tabs (all of them rendered while this is open).
 */
export function SettingSearchBox({ root, onPick, onClose }: { root: RefObject<HTMLElement | null>; onPick: (setting: Setting) => void; onClose: () => void }) {
  const t = useT()
  const { easy } = useEaseUi()
  const close = useCloseLabel()
  const id = useId()
  const settings = useSettings(root)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const results = useMemo(() => findSettings(settings, query), [settings, query])
  const current = Math.min(active, Math.max(0, results.length - 1))
  const optionId = (index: number) => `${id}-option-${index}`
  const asked = query.trim() !== ''

  const move = (index: number) => {
    if (results.length === 0) return
    const next = (index + results.length) % results.length
    setActive(next)
    requestAnimationFrame(() => document.getElementById(optionId(next))?.scrollIntoView({ block: 'nearest' }))
  }
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      // Only the search closes: the item stays selected.
      event.preventDefault()
      event.stopPropagation()
      onClose()
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      move(current + (event.key === 'ArrowDown' ? 1 : -1))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      if (results[current]) onPick(results[current])
    }
  }

  return (
    <div className="flex flex-col gap-2 p-3" data-testid="setting-search">
      <div className="flex h-8 items-center gap-2 rounded-lg border border-input pl-2 shadow-xs focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50 dark:bg-input/30">
        <SearchIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <input
          role="combobox"
          aria-expanded={results.length > 0}
          aria-controls={`${id}-list`}
          aria-autocomplete="list"
          aria-activedescendant={results.length > 0 ? optionId(current) : undefined}
          aria-label={t('builderInspector.find.label')}
          placeholder={t('builderInspector.find.placeholder')}
          autoFocus
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setActive(0)
          }}
          onKeyDown={onKeyDown}
          className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
        />
        <Button type="button" variant="ghost" size="icon-xs" className="mr-1" aria-label={close} title={close} onClick={onClose}>
          <XIcon />
        </Button>
      </div>
      <div id={`${id}-list`} role="listbox" aria-label={t('builderInspector.find.results')} className="flex flex-col">
        {results.map((setting, index) => (
          <div
            key={setting.key}
            id={optionId(index)}
            role="option"
            aria-selected={index === current}
            onMouseMove={() => index !== current && setActive(index)}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onPick(setting)}
            className={cn('flex cursor-pointer flex-col rounded-md px-2 py-1.5 text-sm', index === current && 'bg-accent text-accent-foreground')}
          >
            <span className="truncate">{setting.label}</span>
            <span className="truncate text-xs text-muted-foreground">{setting.group === null || setting.isGroup ? t(TAB_KEY[setting.tab]) : `${t(TAB_KEY[setting.tab])} › ${setting.group}`}</span>
          </div>
        ))}
      </div>
      <p role="status" className={cn('text-sm text-muted-foreground', results.length > 0 && 'sr-only')}>
        {!asked ? t('builderInspector.find.hint') : results.length > 0 ? t('builderInspector.find.count', { count: results.length }) : t('builderInspector.find.none', { query: query.trim() })}
      </p>
      {asked && results.length === 0 && easy && <p className="text-sm text-muted-foreground">{t('builderInspector.find.easy')}</p>}
    </div>
  )
}
