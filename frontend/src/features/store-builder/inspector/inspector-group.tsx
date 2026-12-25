import { createContext, useContext, useId, useState, type ReactNode } from 'react'
import { ChevronRightIcon } from 'lucide-react'
import type { AdminMessageKey } from '@/i18n/types'
import { useT } from '@/i18n/use-i18n'
import { cn } from '@/lib/utils'
import { HelpTip } from '../controls/control-label'
import { useEaseUi } from '../easy/ease-context'
import { SectionTitle } from '../panel-header'
import { hasErrorIn, rememberedGroups } from './group-memory'

/*
 * B23b: the inspector's one collapsible group (the Style tab's groups, the Common style groups of a
 * multi-selection and the Content tab's groups). Open / closed is remembered per group id for the
 * session (group-memory.ts: kept across selections, not across a reload).
 */

/** U3: every group shows its fields, whatever is remembered (while a setting is looked for; see setting-search.ts). */
export const AllGroupsOpen = createContext(false)

export function InspectorGroup({ id, title, defaultOpen = false, setHere = false, tip, actions, invalid = false, testId, formGroup = false, words, children }: {
  /** Remembered per id (e.g. `style:spacing`, `content:items`). */
  id: string
  title: string
  defaultOpen?: boolean
  /** A value inside is set for the device being styled (a dot after the title). */
  setHere?: boolean
  tip?: string
  /** U3: buttons at the end of the title row (the Style tab's reset). */
  actions?: ReactNode
  /** A field inside has a problem: the group opens (once per change). */
  invalid?: boolean
  testId?: string
  /** A Content tab group (the page check's "Fix it" opens these to find a field). */
  formGroup?: boolean
  /** U3: other words this group is found by ("margin" for Spacing). */
  words?: string
  children: ReactNode
}) {
  const t = useT()
  const panelId = useId()
  const all = useContext(AllGroupsOpen)
  const [open, setOpen] = useState(() => rememberedGroups.get(id) ?? (defaultOpen || invalid))
  const [seenInvalid, setSeenInvalid] = useState(invalid)
  if (invalid !== seenInvalid) {
    setSeenInvalid(invalid)
    if (invalid && !open) setOpen(true)
  }
  const toggle = () => {
    rememberedGroups.set(id, !open)
    setOpen(!open)
  }
  return (
    <section className="border-b last:border-b-0" data-testid={testId} data-form-group={formGroup || undefined} data-setting-group={title} data-setting-words={words} aria-label={title}>
      <SectionTitle className="flex h-9 items-center gap-1">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={open ? panelId : undefined}
          onClick={toggle}
          className="-mx-1 flex h-8 min-w-0 flex-1 items-center gap-1.5 rounded-md px-1 text-left uppercase outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <ChevronRightIcon className={cn('size-4 shrink-0 transition-transform motion-reduce:transition-none', open && 'rotate-90')} aria-hidden />
          <span className="truncate">{title}</span>
          {setHere && <span role="img" className="size-1.5 shrink-0 rounded-full bg-primary" aria-label={t('builderInspector.style.hasValues')} />}
          {invalid && <span role="img" className="size-1.5 shrink-0 rounded-full bg-destructive" aria-label={t('builderInspector.tab.hasProblems')} />}
        </button>
        {actions}
        {tip && <HelpTip label={title} text={tip} />}
      </SectionTitle>
      {(open || all) && (
        <div id={panelId} className="flex flex-col gap-4 pb-4">
          {children}
        </div>
      )}
    </section>
  )
}

export type FormPart = 'content' | 'items' | 'link' | 'effects' | 'advanced'

const FORM_PARTS: Record<FormPart, { title: AdminMessageKey; open: boolean }> = {
  content: { title: 'builderInspector.formGroup.content', open: true },
  items: { title: 'builderInspector.formGroup.items', open: true },
  link: { title: 'builderInspector.formGroup.link', open: true },
  effects: { title: 'builderInspector.formGroup.effects', open: true },
  advanced: { title: 'builderInspector.formGroup.advanced', open: true },
}

/** B24c: the Content tab groups that start closed in Easy mode (an explicit choice made in the session still wins). */
const EASY_CLOSED: ReadonlySet<FormPart> = new Set(['advanced', 'effects'])

/**
 * A Content tab group: Content / Items / Link / Effects / More settings, open until closed (then
 * remembered); the Bangla box is its own collapsible, closed by default. `errorKeys`: the props
 * inside, so a problem in a closed group opens it. B24c: in Easy mode Effects and More settings start closed.
 */
export function FormGroup({ part, errors, errorKeys = [], children }: { part: FormPart; errors?: Record<string, string>; errorKeys?: readonly string[]; children: ReactNode }) {
  const t = useT()
  const { easy } = useEaseUi()
  const spec = FORM_PARTS[part]
  return (
    <InspectorGroup id={`content:${part}`} title={t(spec.title)} defaultOpen={spec.open && !(easy && EASY_CLOSED.has(part))} invalid={errors ? hasErrorIn(errors, errorKeys) : false} testId={`form-group-${part}`} formGroup>
      {children}
    </InspectorGroup>
  )
}

/** The Content tab's groups stacked flush (they bring their own rules); anything else (the Bangla box) keeps a gap. */
export function FormGroups({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('flex flex-col [&>:not([data-form-group])]:mt-3', className)}>{children}</div>
}
