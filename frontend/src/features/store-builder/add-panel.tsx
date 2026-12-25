import { useMemo, useState } from 'react'
import { useDraggable } from '@dnd-kit/core'
import { CheckIcon, PlusIcon, SearchIcon } from 'lucide-react'
import { EmptyState } from '@/components/common/state-views'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useT } from '@/i18n/use-i18n'
import { cn } from '@/lib/utils'
import type { ElementsMetadata } from './api'
import { ELEMENT_HINTS, GROUP_LABELS, GROUP_ORDER } from './catalogue'
import { matchScore } from './command-model'
import { elementWords } from './command-words'
import { partTiles, type PartTile } from './app-parts-edit'
import { customHtmlDenied, useCommands, useEditorUi } from './commands'
import { allowedIn, type ElementContext } from './document-kind'
import type { Dragged } from './drop-targets'
import { ElementIcon } from './element-icon'
import { CHECKOUT_FIELD_KINDS, COMMON_FIELD_KINDS } from './inspector/checkout-model'
import { useEaseUi } from './easy/ease-context'
import { easyAddShows, easyShowAll } from './easy/ease-store'
import { coreInsertRefusal } from './store-page-core'
import { useEditor, useEditorStoreApi } from './store'
import { APP_PART_TYPE } from '@/storefront/builder/app/app-parts'
import type { StoreTemplateKey } from '@/storefront/builder/templates/types'
import { SectionTitle } from './panel-header'

/** U1: the blocks of an application page, on top of its Add panel. One that is on the page already is found from its tile. */
function PagePartTile({ tile, onInserted }: { tile: PartTile; onInserted?: () => void }) {
  const t = useT()
  const commands = useCommands()
  const store = useEditorStoreApi()
  const { id, label, placed, inside } = tile
  const dragged: Dragged = { kind: 'new', type: APP_PART_TYPE, part: id }
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: `add:part-${id}`, data: { dragged }, disabled: placed !== null })
  const { onKeyDown: _keyboardDrag, ...pointerListeners } = listeners ?? {}
  const pick = () => {
    if (placed === null) return void commands.insert(APP_PART_TYPE, undefined, undefined, id).then((ok) => ok && onInserted?.())
    store.getState().select(placed)
    commands.reveal(placed)
  }
  return (
    <li>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            ref={setNodeRef}
            type="button"
            {...(placed === null ? { ...attributes, ...pointerListeners, 'aria-roledescription': t('builderEditor.add.roleDescription') } : {})}
            aria-label={t(placed !== null ? 'appDesigns.add.find' : inside ? 'appDesigns.add.open' : 'builderEditor.add.item', { label })}
            data-testid={`add-part-${id}`}
            data-placed={placed !== null || undefined}
            onClick={pick}
            className={cn(
              'flex w-full items-center gap-2 rounded-lg border bg-background p-2.5 text-left text-xs font-medium transition-colors outline-none hover:border-builder-accent/60 hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50',
              placed === null ? 'cursor-grab active:cursor-grabbing' : 'text-muted-foreground',
              isDragging && 'opacity-50',
            )}
          >
            {placed === null ? <PlusIcon className="size-4 shrink-0" aria-hidden /> : <CheckIcon className="size-4 shrink-0" aria-hidden />}
            <span className="min-w-0 flex-1 leading-tight">{label}</span>
          </button>
        </TooltipTrigger>
        <TooltipContent side="right">{t(placed !== null ? 'appDesigns.add.placed' : inside ? 'appDesigns.add.inside' : 'appDesigns.add.missing')}</TooltipContent>
      </Tooltip>
    </li>
  )
}

type TypeMeta = ElementsMetadata['types'][number]
type FieldTile = (typeof CHECKOUT_FIELD_KINDS)[number]

/** `field`: CB4: an own checkout input of this kind (a tile of its own per kind). */
function CatalogueItem({ meta, field, disabledReason, onInserted }: { meta: TypeMeta; field?: FieldTile; disabledReason?: string; onInserted?: () => void }) {
  const commands = useCommands()
  const t = useT()
  const dragged: Dragged = { kind: 'new', type: meta.type, ...(field && { fieldKind: field.kind }) }
  const key = field ? `${meta.type}-${field.kind}` : meta.type
  const label = field?.label ?? meta.label
  const FieldIcon = field?.icon
  const disabled = disabledReason !== undefined
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: `add:${key}`, data: { dragged }, disabled })
  // Keyboard users add with Enter / Space (a click); dragging is for the pointer.
  const { onKeyDown: _keyboardDrag, ...pointerListeners } = listeners ?? {}
  const hint = disabledReason ?? field?.hint ?? ELEMENT_HINTS[meta.type] ?? label
  return (
    <li>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            ref={setNodeRef}
            type="button"
            {...attributes}
            {...pointerListeners}
            aria-roledescription={t('builderEditor.add.roleDescription')}
            aria-label={t('builderEditor.add.item', { label })}
            aria-disabled={disabled || undefined}
            data-testid={`add-${key}`}
            onClick={() => void commands.insert(meta.type, undefined, field?.kind).then((ok) => ok && onInserted?.())}
            className={cn(
              'flex w-full cursor-grab flex-col items-center gap-1.5 rounded-lg border bg-background p-2.5 text-center text-xs font-medium transition-colors outline-none hover:border-builder-accent/60 hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50 active:cursor-grabbing',
              isDragging && 'opacity-50',
              disabled && 'cursor-not-allowed opacity-50 hover:border-border hover:bg-background',
            )}
          >
            {FieldIcon ? <FieldIcon className="size-5 text-muted-foreground" aria-hidden /> : <ElementIcon type={meta.type} className="size-5 text-muted-foreground" />}
            <span className="leading-tight">{label}</span>
          </button>
        </TooltipTrigger>
        <TooltipContent side="right">{hint}</TooltipContent>
      </Tooltip>
    </li>
  )
}

/**
 * The element catalogue: grouped, searchable; drag onto the canvas or click to insert. B4: only
 * the types the document may hold (`allowed_in` of its context); custom HTML is greyed out for
 * people without `storefront.custom_html`.
 * B14: a store page design shows its own main part only (the product list on shop, category,
 * brand and search; the blog post; the order details; the page-not-found message), greyed out
 * once it is on the page.
 * B24c: Easy mode shows the everyday elements (easyAddShows) with "Show all elements" for the rest
 * (for the session) — not in headers, footers and popups, whose lists are short already; a search
 * always looks through every element. `onInserted`: a click added one.
 */
export function AddPanel({ registry, context = 'page', template = null, canCustomHtml = true, onInserted }: { registry: ElementsMetadata; context?: ElementContext; template?: StoreTemplateKey | null; canCustomHtml?: boolean; onInserted?: () => void }) {
  const t = useT()
  const { appPage } = useEditorUi()
  const [query, setQuery] = useState('')
  const content = useEditor((s) => s.content)
  const { easy } = useEaseUi()
  const [showAll, setShowAll] = useState(easyShowAll.on)
  const searching = query.trim() !== ''
  // Headers, footers and popups have short catalogues of their own already.
  const short = easy && !showAll && !searching && context !== 'header' && context !== 'footer' && context !== 'popup'
  const { groups, more, fieldMeta, fields } = useMemo(() => {
    const q = query.trim()
    // R17 (G25): the same words as the command box (Bangla names, everyday words), each query word somewhere in them.
    const found = (meta: (typeof registry.types)[number]) => matchScore(q, `${meta.label} ${ELEMENT_HINTS[meta.type] ?? ''} ${elementWords(meta.type)}`, false) > 0
    // CB4: the checkout's own input: a tile per kind, in a group of its own on top.
    const fieldMeta = registry.types.find((meta) => meta.type === 'checkout_field' && allowedIn(meta, context, template))
    const fields = !fieldMeta ? [] : !q || found(fieldMeta) ? COMMON_FIELD_KINDS : CHECKOUT_FIELD_KINDS.filter((field) => matchScore(q, `${field.label} ${field.hint}`, false) > 0)
    const matches = registry.types.filter((meta) => meta !== fieldMeta && meta.type !== APP_PART_TYPE && allowedIn(meta, context, template) && (!q || found(meta)))
    const shown = short ? matches.filter(easyAddShows) : matches
    // A group the editor doesn't know goes under Content rather than disappearing.
    const groupOf = (meta: TypeMeta) => ((GROUP_ORDER as string[]).includes(meta.group) ? meta.group : 'content')
    return {
      groups: GROUP_ORDER.map((group) => ({ group, items: shown.filter((meta) => groupOf(meta) === group) })).filter((entry) => entry.items.length > 0),
      more: matches.length - shown.length,
      fieldMeta,
      fields,
    }
  }, [query, registry.types, context, template, short])
  const pageParts = useMemo(() => {
    if (!appPage) return []
    const q = query.trim()
    return partTiles(content, appPage).filter((tile) => !q || matchScore(q, tile.label, false) > 0)
  }, [appPage, content, query])
  const toggleAll = (on: boolean) => {
    easyShowAll.on = on
    setShowAll(on)
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="relative px-3 pt-3 pb-2">
        <SearchIcon className="pointer-events-none absolute top-[calc(50%+2px)] left-5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
        <Input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('builderEditor.add.search')} aria-label={t('builderEditor.add.search')} className="h-8 pl-8" />
      </div>
      <p className="px-3 pb-2 text-xs text-muted-foreground">{t('builderEditor.add.help')}</p>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-4">
        {groups.length === 0 && fields.length === 0 && pageParts.length === 0 && <EmptyState title={t('builderEditor.add.noMatch', { query })} />}
        {pageParts.length > 0 && (
          <section aria-labelledby="add-group-page-parts" className="mb-4">
            <SectionTitle id="add-group-page-parts" className="mb-2">
              {t('appDesigns.add.parts')}
            </SectionTitle>
            <ul className="flex flex-col gap-2">
              {pageParts.map((tile) => (
                <PagePartTile key={tile.id} tile={tile} onInserted={onInserted} />
              ))}
            </ul>
          </section>
        )}
        {fieldMeta && fields.length > 0 && (
          <section aria-labelledby="add-group-fields" className="mb-4">
            <SectionTitle id="add-group-fields" className="mb-2">
              {t('builderEditor.add.inputFields')}
            </SectionTitle>
            <ul className="grid grid-cols-2 gap-2">
              {fields.map((field) => (
                <CatalogueItem key={field.kind} meta={fieldMeta} field={field} onInserted={onInserted} disabledReason={coreInsertRefusal(content, fieldMeta.type, template) ?? undefined} />
              ))}
            </ul>
          </section>
        )}
        {groups.map(({ group, items }) => (
          <section key={group} aria-labelledby={`add-group-${group}`} className="mb-4">
            <SectionTitle id={`add-group-${group}`} className="mb-2">
              {GROUP_LABELS[group]}
            </SectionTitle>
            <ul className="grid grid-cols-2 gap-2">
              {items.map((meta) => (
                <CatalogueItem key={meta.type} meta={meta} onInserted={onInserted} disabledReason={meta.type === 'custom_html' && !canCustomHtml ? customHtmlDenied() : (coreInsertRefusal(content, meta.type, template) ?? undefined)} />
              ))}
            </ul>
          </section>
        ))}
        {short && more > 0 && (
          <Button type="button" variant="link" size="sm" className="h-auto px-0" onClick={() => toggleAll(true)} data-testid="add-show-all">
            {t('builderEditor.add.showAll', { count: more })}
          </Button>
        )}
        {easy && showAll && !searching && (
          <Button type="button" variant="link" size="sm" className="h-auto px-0" onClick={() => toggleAll(false)} data-testid="add-show-fewer">
            {t('builderEditor.add.showFewer')}
          </Button>
        )}
      </div>
    </div>
  )
}
