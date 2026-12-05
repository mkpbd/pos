import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { ArrowLeftIcon, EyeIcon, EyeOffIcon, GlobeIcon, PencilIcon, PlusIcon, SearchIcon, Trash2Icon, UnlinkIcon } from 'lucide-react'
import { toast } from 'sonner'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { translate, useT } from '@/i18n/use-i18n'
import type { DocumentContext, Section } from '@/storefront/builder/types'
import type { GlobalUsage } from './api'
import { useCommands, useEditorUi } from './commands'
import { useBackTo, useGlobalsQuery, type GlobalSummary } from './global-api'
import { globalFits, referenceFor, replaceSectionNode, unavailableReason, usageText, type GlobalContext, type GlobalSectionRef } from './global-sections'
import { audienceProblems } from './audience/words'
import { errorMap } from './inspector/errors'
import type { BuilderNode } from './inspector/types'
import { WhoSeesThis } from './inspector/who-sees-this'
import { useEditor, useEditorStoreApi } from './store'
import { collectIds, findNode, insertSection, newId } from './tree'
import { PanelHeader, SectionTitle } from './panel-header'

/*
 * B9 global sections in the editor:
 *  - GlobalSectionsPanel, the left panel's Global tab: the store's global sections that fit this
 *    document, to insert (a reference after the selection's section, one undo step) or open;
 *  - GlobalRefPanel, the right panel while a reference is selected: what it is, where else it is
 *    used, Edit (opens the global's own document), Detach, hide and delete;
 *  - GlobalDocBar / GlobalDocPanel, in a global's own document: "Used on N pages" and the way back.
 */

function usedInNames(list: readonly GlobalUsage[], max = 3): string {
  const names = list.slice(0, max).map((u) => u.title)
  const more = list.length - names.length
  return more > 0 ? translate('builderEditor.gp.namesMore', { names: names.join(', '), count: more }) : names.join(', ')
}

function StatusBadge({ summary }: { summary: Pick<GlobalSummary, 'published' | 'has_unpublished_changes'> }) {
  const t = useT()
  if (!summary.published) return <Badge variant="warning">{t('builderEditor.gp.notPublished')}</Badge>
  if (summary.has_unpublished_changes) return <Badge variant="warning">{t('builderEditor.gp.unpublishedChanges')}</Badge>
  return <Badge variant="success">{t('builderEditor.publish.head')}</Badge>
}

/** The Global tab of the left panel. */
export function GlobalSectionsPanel({ context, enabled }: { context: DocumentContext; enabled: boolean }) {
  const t = useT()
  const store = useEditorStoreApi()
  const commands = useCommands()
  const query = useGlobalsQuery(enabled)
  const [search, setSearch] = useState('')
  const usable = useMemo(() => (query.data ?? []).filter((g) => globalFits(g.context, context)), [query.data, context])
  const shown = useMemo(() => {
    const words = search.trim().toLowerCase()
    return words ? usable.filter((g) => g.title.toLowerCase().includes(words)) : usable
  }, [usable, search])

  const insert = (global: GlobalSummary) => {
    const state = store.getState()
    const info = findNode(state.content, state.selection)
    const index = info ? state.content.sections.findIndex((s) => s.id === info.sectionId) + 1 : state.content.sections.length
    const id = newId('s', collectIds(state.content))
    const ref = referenceFor({ id, hidden: false, schedule: null }, global.id)
    const ok = state.apply((content) => insertSection(content, ref as unknown as Section, index), { select: id })
    if (!ok) {
      toast.error(translate('builderEditor.gp.noRoom'))
      return
    }
    commands.reveal(id)
    if (!global.published) toast.warning(translate('builderEditor.gp.notPublishedWarn', { title: global.title }))
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 px-3 pt-2 pb-3">
      <p className="text-xs text-muted-foreground">
        {t('builderEditor.gp.intro')} <span className="font-medium">{t('builderEditor.gp.makeGlobal')}</span>
        {t('builderEditor.gp.end')}
      </p>
      <div className="relative">
        <SearchIcon className="pointer-events-none absolute top-1/2 left-2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t('builderEditor.gp.search')} aria-label={t('builderEditor.gp.search')} className="pl-8" />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {query.isPending ? (
          <LoadingState rows={3} label={t('builderEditor.gp.loading')} />
        ) : query.error ? (
          <ErrorState title={t('builderEditor.gp.loadError')} error={query.error} onRetry={() => void query.refetch()} />
        ) : shown.length === 0 ? (
          <EmptyState title={usable.length === 0 ? t('builderEditor.gp.none') : t('builderEditor.gp.noMatch')} />
        ) : (
          <ul className="flex flex-col gap-2" aria-label={t('builderEditor.gp.list')}>
            {shown.map((global) => (
              <li key={global.id} data-testid={`global-${global.id}`} className="flex flex-col gap-1.5 rounded-lg border bg-background p-2">
                <p className="flex items-center gap-1.5 text-sm font-medium">
                  <GlobeIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                  <span className="min-w-0 truncate">{global.title}</span>
                </p>
                <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                  <span>{usageText(global.usage_count)}</span>
                  <StatusBadge summary={global} />
                </p>
                <div className="flex items-center gap-1">
                  <Button type="button" size="sm" variant="outline" className="flex-1" aria-label={t('builderEditor.gp.insertLabel', { title: global.title })} onClick={() => insert(global)}>
                    <PlusIcon aria-hidden /> {t('builderEditor.gp.insert')}
                  </Button>
                  {commands.openGlobal && (
                    <Button type="button" size="icon-sm" variant="ghost" aria-label={t('builderEditor.gp.editLabel', { title: global.title })} title={t('builderEditor.gp.editTitle')} onClick={() => commands.openGlobal?.(global.id)}>
                      <PencilIcon />
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

/** The right panel while a global section reference is selected. */
export function GlobalRefPanel({ node }: { node: GlobalSectionRef }) {
  const t = useT()
  const commands = useCommands()
  const { globals, context = 'page' } = useEditorUi()
  const documentId = useEditor((s) => s.document.id)
  const list = useGlobalsQuery()
  const entry = globals?.get(node.ref)
  const summary = list.data?.find((g) => g.id === node.ref)
  const title = entry?.title || summary?.title || t('builderEditor.type.global')
  const others = (summary?.used_in ?? []).filter((u) => u.id !== documentId)
  const reason = unavailableReason(entry, context)
  const hidden = node.hidden === true
  // B13: who sees this reference (the client's checks and the server's problems for it).
  const store = useEditorStoreApi()
  const serverProblems = useEditor((s) => s.errors[node.id])
  const audienceErrors = useMemo(() => errorMap(node as unknown as BuilderNode, audienceProblems(node.audience), serverProblems ?? []), [node, serverProblems])

  return (
    <aside aria-label={t('builderEditor.gp.inspector')} className="flex min-h-0 flex-col" data-testid="global-ref-panel">
      <PanelHeader icon={<GlobeIcon />} title={t('builderEditor.type.global')} />
      <div className="flex min-h-0 flex-col gap-4 overflow-y-auto px-3 py-3">
        <div className="flex flex-col gap-1">
          <p className="text-sm font-medium break-words">{title}</p>
          {summary && (
            <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
              <span>{usageText(summary.usage_count)}</span>
              <StatusBadge summary={summary} />
            </p>
          )}
        </div>
        {reason ? (
          <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm">
            {reason}
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">
            {t('builderEditor.gp.editedOnce')}
            {others.length > 0 && ` ${t('builderEditor.gp.alsoOn', { names: usedInNames(others) })}`}
          </p>
        )}
        <div className="flex flex-col gap-2">
          {!reason && commands.openGlobal && (
            <Button type="button" onClick={() => commands.openGlobal?.(node.ref)}>
              <PencilIcon aria-hidden /> {t('builderEditor.clip.editGlobal')}
            </Button>
          )}
          {!reason && commands.requestDetach && (
            <Button type="button" variant="outline" onClick={() => commands.requestDetach?.(node.id)}>
              <UnlinkIcon aria-hidden /> {t('builderEditor.gp.detach')}
            </Button>
          )}
          <Button type="button" variant="outline" aria-pressed={hidden} onClick={() => commands.toggleHidden(node.id)}>
            {hidden ? <EyeIcon aria-hidden /> : <EyeOffIcon aria-hidden />} {hidden ? t('builderEditor.gp.showOnPage') : t('builderEditor.gp.hideOnPage')}
          </Button>
          <Button type="button" variant="ghost" className="text-destructive" onClick={() => commands.requestDelete(node.id)}>
            <Trash2Icon aria-hidden /> {t('builderEditor.gp.removeFromPage')}
          </Button>
        </div>
        {!reason && <p className="text-xs text-muted-foreground">{t('builderEditor.gp.detachNote')}</p>}
        <WhoSeesThis
          nodeId={node.id}
          noun={t('builderEditor.gp.whoNoun')}
          audience={node.audience}
          errors={audienceErrors}
          onChange={(audience, opts) => {
            const next: GlobalSectionRef = { ...node }
            if (audience) next.audience = audience
            else delete next.audience
            store.getState().apply((content) => replaceSectionNode(content, node.id, next), { coalesceKey: opts?.coalesceKey })
          }}
        />
      </div>
    </aside>
  )
}

/** The strip above the canvas of a global's own document. */
export function GlobalDocBar() {
  const t = useT()
  const usage = useEditor((s) => s.document.usage)
  const context = useEditor((s) => s.document.context)
  const back = useBackTo()
  const count = usage?.usage_count ?? 0
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-info/10 px-4 py-2 text-sm text-foreground" data-testid="global-usage-banner">
      <GlobeIcon className="size-4 shrink-0 text-info-soft-foreground" aria-hidden />
      <p role="note" className="min-w-0 flex-1">
        <span className="font-medium">{usageText(count)}</span>
        {count > 0 && usage ? t('builderEditor.gp.barNames', { names: usedInNames(usage.used_in) }) : t('builderEditor.gp.end')}{' '}
        {t(context === 'header' || context === 'footer' ? `builderEditor.gp.barPublish.${context}` : 'builderEditor.gp.barPublish.page')}
      </p>
      {back && (
        <Button variant="outline" size="sm" asChild>
          <Link to={`/storefront/builder/${back.id}`}>
            <ArrowLeftIcon aria-hidden /> {t('builderEditor.gp.backTo', { title: back.title })}
          </Link>
        </Button>
      )}
    </div>
  )
}


/** The right panel of a global's own document while nothing is selected. */
export function GlobalDocPanel({ onOpenSiteStyles }: { onOpenSiteStyles: () => void }) {
  const t = useT()
  const document = useEditor((s) => s.document)
  const usage = document.usage
  const context = (document.context ?? 'page') as GlobalContext
  return (
    <aside aria-label={t('builderEditor.gp.inspector')} className="flex min-h-0 flex-col">
      <PanelHeader icon={<GlobeIcon />} title={t('builderEditor.type.global')} />
      <div className="flex min-h-0 flex-col gap-4 overflow-y-auto px-3 py-3">
        <p className="text-sm text-muted-foreground">{t('builderEditor.gp.docIntro')}</p>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
          <dt className="text-muted-foreground">{t('builderEditor.makeGlobal.name')}</dt>
          <dd className="min-w-0 break-words">{document.title}</dd>
          <dt className="text-muted-foreground">{t('builderEditor.gp.usableOn')}</dt>
          <dd>{t(`builderEditor.gp.context.${context}`)}</dd>
          <dt className="text-muted-foreground">{t('builderEditor.gp.lastPublished')}</dt>
          <dd>{document.published ? t('builderEditor.gp.version', { number: String(document.published.number) }) : t('builderEditor.gp.notYet')}</dd>
        </dl>
        <div className="flex flex-col gap-1.5">
          <SectionTitle>{usageText(usage?.usage_count ?? 0)}</SectionTitle>
          {usage && usage.used_in.length > 0 ? (
            <ul className="flex flex-col gap-1 text-sm">
              {usage.used_in.map((u) => (
                <li key={u.id}>
                  <Link to={`/storefront/builder/${u.id}`} className="underline underline-offset-2">
                    {u.title}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-muted-foreground">{t(`builderEditor.gp.addIt.${context}`)}</p>
          )}
        </div>
        <p className="text-sm text-muted-foreground">{t('builderEditor.gp.autosave')}</p>
        <Button type="button" variant="outline" size="sm" className="self-start" onClick={onOpenSiteStyles}>
          {t('builderEditor.cmd.styles')}
        </Button>
      </div>
    </aside>
  )
}
