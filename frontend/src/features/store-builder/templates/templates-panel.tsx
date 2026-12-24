import { useContext, useMemo, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { useDraggable } from '@dnd-kit/core'
import { BookmarkPlusIcon, CheckIcon, CopyIcon, DownloadIcon, EllipsisIcon, EyeIcon, Loader2Icon, PencilIcon, PlusIcon, RefreshCwIcon, SearchIcon, Trash2Icon, UploadIcon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cn } from '@/lib/utils'
import type { DocumentContext, Section } from '@/storefront/builder/types'
import { Segmented } from '../controls/primitives'
import type { Dragged } from '../drop-targets'
import { SectionTitle } from '../panel-header'
import { EditorStoreContext } from '../store'
import { findNode } from '../tree'
import {
  exportTemplates,
  isTemplatePreset,
  useDeleteTemplateMutation,
  useDuplicateTemplateMutation,
  useImportTemplatesMutation,
  useReplaceTemplateMutation,
  useTemplatesQuery,
  type BuilderTemplate,
  type TemplateImportReport,
} from './api'
import { categoryLabel, filterTemplates, PRESET_LABELS, SAVED_CATEGORY, templateCategories, templateName, templateText, usableIn, type TemplateFilter } from './model'
import { useT } from '@/i18n/use-i18n'
import { errorMessage } from '@/i18n/api-errors'
import { TemplateThumbnail } from './template-thumbnail'
import { EditTemplateDialog, SaveTemplateDialog } from './save-template-dialog'
import type { TemplateInserter } from './use-insert-template'

/*
 * The Templates tab of the editor (B5): ready-made sections and pages for this kind of document
 * (`allowed_in`), filtered by All / this theme's look / Mine, by category and by words. Insert
 * adds a template after the selection (or at the end); its picture can also be dragged onto the
 * canvas like an element.
 *
 * B23c: Mine is a library — a compact row per own template with a ⋯ menu (edit details, replace
 * with the selected section or this page, duplicate, download as a file, delete), and above them
 * "Save this page", "Import" (a templates file from another store) and "Download all".
 */

/** Contexts whose whole page can be kept as a page template. */
const PAGE_CONTEXTS: readonly DocumentContext[] = ['page', 'cms']

type MineActions = {
  onEdit: (template: BuilderTemplate) => void
  onReplace: (template: BuilderTemplate) => void
  onDuplicate: (template: BuilderTemplate) => void
  onExport: (template: BuilderTemplate) => void
  onDelete: (template: BuilderTemplate) => void
}

function MineMenu({ template, actions }: { template: BuilderTemplate; actions: MineActions }) {
  const t = useT()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" size="icon-sm" variant="ghost" aria-label={t('builderChecks.templates.moreAria', { name: template.name })}>
          <EllipsisIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-max max-w-72">
        <DropdownMenuItem onSelect={() => actions.onEdit(template)}>
          <PencilIcon /> {t('builderChecks.templates.edit')}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => actions.onReplace(template)}>
          <RefreshCwIcon /> {template.scope === 'page' ? t('builderChecks.templates.replacePage') : t('builderChecks.templates.replaceSection')}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => actions.onDuplicate(template)}>
          <CopyIcon /> {t('builderChecks.templates.duplicate')}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => actions.onExport(template)}>
          <DownloadIcon /> {t('builderChecks.templates.export')}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onSelect={() => actions.onDelete(template)}>
          <Trash2Icon /> {t('builderChecks.templates.delete')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function useTemplateDrag(template: BuilderTemplate, name: string, disabled: boolean) {
  const dragged: Dragged = { kind: 'template', id: template.id, type: 'section', name }
  const { listeners, setNodeRef, isDragging } = useDraggable({ id: `template:${template.id}`, data: { dragged }, disabled })
  // Pointer drags only; keyboard users use the Insert button.
  const { onKeyDown: _keyboardDrag, ...pointerListeners } = listeners ?? {}
  return { setNodeRef, isDragging, pointerListeners }
}

/** B24c: "Preview" — the template drawn on the canvas before it is inserted. */
function PreviewButton({ name, shown, disabled, onPreview, compact = false }: { name: string; shown: boolean; disabled: boolean; onPreview: () => void; compact?: boolean }) {
  const t = useT()
  return (
    <Button type="button" size={compact ? 'icon-sm' : 'sm'} variant={shown ? 'secondary' : 'ghost'} disabled={disabled} aria-pressed={shown} aria-label={t('builderChecks.templates.previewAria', { name })} title={t('builderChecks.templates.preview')} onClick={onPreview}>
      <EyeIcon aria-hidden />
      {!compact && t('builderChecks.templates.preview')}
    </Button>
  )
}

type CardProps = { template: BuilderTemplate; pending: boolean; disabled: boolean; onInsert: () => void; preview?: { shown: boolean; onPreview: () => void }; onReplace?: { label: string; run: () => void } }

function TemplateCard({ template, pending, disabled, onInsert, preview, onReplace, actions }: CardProps & { actions?: ReactNode }) {
  const t = useT()
  const name = templateName(template)
  const description = templateText(template)
  const { setNodeRef, isDragging, pointerListeners } = useTemplateDrag(template, name, disabled)
  return (
    <li data-testid={`template-${template.id}`} className={cn('flex flex-col gap-2 rounded-lg border bg-background p-2', isDragging && 'opacity-50')}>
      <div ref={setNodeRef} {...pointerListeners} title={t('builderChecks.templates.dragHint')} className={cn('touch-none', disabled ? 'cursor-not-allowed' : 'cursor-grab active:cursor-grabbing')}>
        <TemplateThumbnail template={template} name={name} />
      </div>
      <div className="flex min-w-0 flex-col gap-0.5 px-0.5">
        <p className="flex items-center gap-1.5 text-sm font-medium">
          <span className="truncate">{name}</span>
          {template.scope === 'page' && <Badge variant="soft" className="shrink-0">{t('builderChecks.templates.wholePage')}</Badge>}
        </p>
        {description && (
          <p className="truncate text-xs text-muted-foreground" title={description}>
            {description}
          </p>
        )}
      </div>
      <div className="flex items-center gap-1">
        {/* A header or footer template: "Use" replaces the whole part; Insert (icon) adds its sections. */}
        {onReplace && (
          <Button type="button" size="sm" className="flex-1" disabled={disabled} onClick={onReplace.run}>
            {pending ? <Loader2Icon className="animate-spin" aria-hidden /> : <CheckIcon aria-hidden />}
            {pending ? t('builderChecks.templates.adding') : onReplace.label}
          </Button>
        )}
        <Button
          type="button"
          size={onReplace ? 'icon-sm' : 'sm'}
          variant="outline"
          className={cn(!onReplace && 'flex-1')}
          disabled={disabled}
          aria-label={t('builderChecks.templates.insertAria', { name })}
          title={onReplace ? t('builderChecks.templates.insertBelow') : undefined}
          onClick={onInsert}
        >
          {pending && !onReplace ? <Loader2Icon className="animate-spin" aria-hidden /> : <PlusIcon aria-hidden />}
          {!onReplace && (pending ? t('builderChecks.templates.adding') : t('builderChecks.templates.insert'))}
        </Button>
        {preview && <PreviewButton name={name} shown={preview.shown} disabled={disabled} onPreview={preview.onPreview} />}
        {actions}
      </div>
    </li>
  )
}

/** B23c: an own template in the Mine library — name, kind and category, Insert and the ⋯ menu. */
function MineRow({ template, pending, disabled, onInsert, preview, actions }: CardProps & { actions: ReactNode }) {
  const t = useT()
  const name = template.name
  const { setNodeRef, isDragging, pointerListeners } = useTemplateDrag(template, name, disabled)
  return (
    <li data-testid={`template-${template.id}`} className={cn('flex items-center gap-1 rounded-lg border bg-background py-1.5 pr-1 pl-2.5', isDragging && 'opacity-50')}>
      <div ref={setNodeRef} {...pointerListeners} title={t('builderChecks.templates.dragHint')} className={cn('flex min-w-0 flex-1 touch-none flex-col gap-0.5', disabled ? 'cursor-not-allowed' : 'cursor-grab active:cursor-grabbing')}>
        <p className="truncate text-sm font-medium">{name}</p>
        <p className="flex min-w-0 items-center gap-1">
          {template.scope === 'page' && <Badge variant="soft" className="shrink-0">{t('builderChecks.templates.wholePage')}</Badge>}
          {template.category && template.category !== SAVED_CATEGORY && <Badge variant="outline" className="shrink-0">{categoryLabel(template.category)}</Badge>}
          {template.description && (
            <span className="truncate text-xs text-muted-foreground" title={template.description}>
              {template.description}
            </span>
          )}
        </p>
      </div>
      <Button type="button" size="icon-sm" variant="outline" disabled={disabled} aria-label={t('builderChecks.templates.insertAria', { name })} title={t('builderChecks.templates.insert')} onClick={onInsert}>
        {pending ? <Loader2Icon className="animate-spin" aria-hidden /> : <PlusIcon aria-hidden />}
      </Button>
      {preview && <PreviewButton name={name} shown={preview.shown} disabled={disabled} onPreview={preview.onPreview} compact />}
      {actions}
    </li>
  )
}

/** The import report as one line: how many came in, and whether anything was left out. */
function importMessage(t: ReturnType<typeof useT>, report: TemplateImportReport): string {
  const count = report.templates.length
  if (count === 0) return t('builderChecks.templates.importNone')
  const partly = report.missing.length > 0 || report.dropped_elements.length > 0 || report.skipped.length > 0
  return `${t('builderChecks.templates.imported', { count })}${partly ? ` ${t('builderChecks.templates.importedPartly')}` : ''}`
}

/** The category picker's "all" (a Select item can't have an empty value). */
const ALL_CATEGORIES = '__all__'

export function TemplatesPanel({ context, currentPreset, inserter, enabled = true }: { context: DocumentContext; currentPreset: string | null | undefined; inserter: TemplateInserter; enabled?: boolean }) {
  const query = useTemplatesQuery(context, enabled)
  const remove = useDeleteTemplateMutation()
  const replace = useReplaceTemplateMutation()
  const duplicate = useDuplicateTemplateMutation()
  const importFile = useImportTemplatesMutation()
  // The editor's draft (for replace / save this page); absent when the panel is shown on its own.
  const store = useContext(EditorStoreContext)
  const fileInput = useRef<HTMLInputElement>(null)
  const [filter, setFilter] = useState<TemplateFilter>('all')
  const [category, setCategory] = useState<string>('')
  const [search, setSearch] = useState('')
  const [deleting, setDeleting] = useState<BuilderTemplate | null>(null)
  const [editing, setEditing] = useState<BuilderTemplate | null>(null)
  const [replacing, setReplacing] = useState<{ template: BuilderTemplate; content: { section: Section } | { sections: Section[] } } | null>(null)
  const [savingPage, setSavingPage] = useState<Section[] | null>(null)
  const [exporting, setExporting] = useState(false)
  const t = useT()

  const usable = useMemo(() => usableIn(query.data ?? [], context), [query.data, context])
  const preset = isTemplatePreset(currentPreset) ? currentPreset : null
  const hasLook = preset !== null && usable.some((t) => t.preset === preset)
  const effectiveFilter: TemplateFilter = filter === 'look' && !hasLook ? 'all' : filter
  const scoped = useMemo(() => filterTemplates(usable, { filter: effectiveFilter, preset, category: null, search: '' }), [usable, effectiveFilter, preset])
  const categories = useMemo(() => templateCategories(scoped), [scoped])
  const effectiveCategory = category && categories.includes(category) ? category : null
  const shown = useMemo(() => filterTemplates(scoped, { filter: 'all', preset: null, category: effectiveCategory, search }), [scoped, effectiveCategory, search])
  const sections = shown.filter((t) => t.scope === 'section')
  const pages = shown.filter((t) => t.scope === 'page')
  const mineView = effectiveFilter === 'mine'
  const mineIds = useMemo(() => usable.filter((t) => t.source === 'mine').map((t) => t.id), [usable])

  const download = (ids: string[]) => {
    if (ids.length === 0 || exporting) return
    setExporting(true)
    exportTemplates(ids)
      .then((filename) => toast.success(t('builderChecks.templates.exported', { filename })))
      .catch((error: unknown) => toast.error(errorMessage(error)))
      .finally(() => setExporting(false))
  }

  const actions: MineActions = {
    onEdit: setEditing,
    onReplace: (template) => {
      const content = store?.getState().content
      if (!store || !content) {
        toast.error(t('builderChecks.templates.selectSectionFirst'))
        return
      }
      if (template.scope === 'page') {
        if (content.sections.length > 0) setReplacing({ template, content: { sections: content.sections as Section[] } })
        return
      }
      const info = findNode(content, store.getState().selection)
      const section = info ? content.sections.find((s) => s.id === info.sectionId) : undefined
      if (!section || section.type !== 'section') {
        toast.error(t('builderChecks.templates.selectSectionFirst'))
        return
      }
      setReplacing({ template, content: { section: section as Section } })
    },
    onDuplicate: (template) =>
      duplicate.mutate(template.id, {
        onSuccess: (copy) => toast.success(t('builderChecks.templates.duplicated', { name: copy?.name ?? template.name })),
        onError: (error) => toast.error(errorMessage(error)),
      }),
    onExport: (template) => download([template.id]),
    onDelete: setDeleting,
  }

  const insertTemplate = (template: BuilderTemplate) => void inserter.insert({ id: template.id, name: templateName(template) })
  const list = (items: BuilderTemplate[]) => (
    <ul className={cn('flex flex-col', mineView ? 'gap-1.5' : 'gap-3')}>
      {items.map((template) => {
        const menu = template.source === 'mine' ? <MineMenu template={template} actions={actions} /> : undefined
        const shown = inserter.preview?.template.id === template.id
        const showPreview = inserter.showPreview
        const props: CardProps = {
          template,
          pending: inserter.pendingId === template.id,
          disabled: inserter.pendingId !== null,
          onInsert: () => insertTemplate(template),
          // The header and footer: one click makes the template the whole part.
          ...(inserter.replace && (context === 'header' || context === 'footer') && template.scope === 'section'
            ? { onReplace: { label: t(context === 'header' ? 'builderChecks.templates.useHeader' : 'builderChecks.templates.useFooter'), run: () => void inserter.replace?.({ id: template.id, name: templateName(template) }) } }
            : {}),
          // B24c: a second press ends the preview.
          ...(showPreview ? { preview: { shown, onPreview: () => (shown ? inserter.cancelPreview?.() : void showPreview({ id: template.id, name: templateName(template) })) } } : {}),
        }
        return mineView ? <MineRow key={template.id} {...props} actions={menu} /> : <TemplateCard key={template.id} {...props} actions={menu} />
      })}
    </ul>
  )

  let body
  if (query.isPending) body = <LoadingState rows={3} label={t('builderChecks.templates.loading')} />
  else if (query.error) body = <ErrorState title={t('builderChecks.templates.loadError')} error={query.error} onRetry={() => void query.refetch()} />
  else if (shown.length === 0) {
    body = search.trim() ? (
      <EmptyState title={t('builderChecks.templates.noMatch', { search: search.trim() })} />
    ) : mineView ? (
      <EmptyState title={t('builderChecks.templates.noMineTitle')} description={t('builderChecks.templates.noMine')} />
    ) : (
      <EmptyState title={t('builderChecks.templates.none')} />
    )
  } else {
    body = (
      <>
        {sections.length > 0 && (
          <section aria-label={t('builderChecks.templates.sectionsAria')} className="mb-4">
            {pages.length > 0 && <SectionTitle className="mb-2">{t('builderChecks.templates.sections')}</SectionTitle>}
            {list(sections)}
          </section>
        )}
        {pages.length > 0 && (
          <section aria-label={t('builderChecks.templates.pagesAria')} className="mb-4">
            <SectionTitle className="mb-2">{t('builderChecks.templates.pages')}</SectionTitle>
            {list(pages)}
          </section>
        )}
      </>
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="templates-panel">
      <div className="flex flex-col gap-2 px-3 pt-3 pb-2">
        <Segmented<TemplateFilter>
          hideLabel
          label={t('builderChecks.templates.showAria')}
          value={effectiveFilter}
          onChange={setFilter}
          options={[
            { value: 'all', label: t('builderChecks.templates.all') },
            ...(hasLook ? [{ value: 'look' as const, label: t('builderChecks.templates.look', { name: PRESET_LABELS[preset] }) }] : []),
            { value: 'mine', label: t('builderChecks.templates.mine') },
          ]}
        />
        <div className="relative">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t('builderChecks.templates.search')} aria-label={t('builderChecks.templates.search')} className="h-8 pl-8" />
        </div>
        {categories.length > 1 && (
          <Select value={effectiveCategory ?? ALL_CATEGORIES} onValueChange={(value) => setCategory(value === ALL_CATEGORIES ? '' : value)}>
            <SelectTrigger aria-label={t('builderChecks.templates.category')} className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_CATEGORIES}>{t('builderChecks.templates.allCategories')}</SelectItem>
              {categories.map((c) => (
                <SelectItem key={c} value={c}>
                  {categoryLabel(c)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        {mineView && (
          <div role="group" aria-label={t('builderChecks.templates.mineActions')} className="flex flex-wrap items-center gap-1.5">
            {store && PAGE_CONTEXTS.includes(context) && (
              <Button type="button" size="sm" variant="outline" onClick={() => {
                const current = store.getState().content.sections as Section[]
                if (current.length === 0) toast.error(t('builderChecks.templates.pageEmpty'))
                else setSavingPage(current)
              }}>
                <BookmarkPlusIcon aria-hidden /> {t('builderChecks.templates.savePage')}
              </Button>
            )}
            <Button type="button" size="sm" variant="outline" disabled={importFile.isPending} onClick={() => fileInput.current?.click()}>
              {importFile.isPending ? <Loader2Icon className="animate-spin" aria-hidden /> : <UploadIcon aria-hidden />} {t('builderChecks.templates.import')}
            </Button>
            <input
              ref={fileInput}
              type="file"
              accept="application/json,.json"
              className="sr-only"
              tabIndex={-1}
              aria-label={t('builderChecks.templates.importAria')}
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (!file) return
                importFile.mutate(file, {
                  onSuccess: (report) => (report.templates.length > 0 ? toast.success(importMessage(t, report)) : toast.error(importMessage(t, report))),
                  onError: (error) => toast.error(errorMessage(error)),
                })
              }}
            />
            {mineIds.length > 0 && (
              <Button type="button" size="sm" variant="ghost" disabled={exporting} onClick={() => download(mineIds)}>
                <DownloadIcon aria-hidden /> {t('builderChecks.templates.exportAll')}
              </Button>
            )}
          </div>
        )}
      </div>
      <p className="px-3 pb-2 text-xs text-muted-foreground">{t('builderChecks.templates.help')}</p>
      {effectiveCategory === 'festival' && (
        <p className="px-3 pb-2 text-xs text-muted-foreground" data-testid="festival-templates-hint">
          {t('builderChecks.templates.festivalHint')}{' '}
          <Link to="/storefront/festivals" className="underline underline-offset-2">
            {t('builderChecks.templates.festivalLink')}
          </Link>{' '}
          {t('builderChecks.templates.festivalHintEnd')}
        </p>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-4">{body}</div>
      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={t('builderChecks.templates.confirmTitle', { name: deleting?.name ?? '' })}
        description={t('builderChecks.templates.confirmText')}
        confirmLabel={t('builderChecks.templates.confirm')}
        pending={remove.isPending}
        onConfirm={() => {
          if (!deleting) return
          const name = deleting.name
          remove.mutate(deleting.id, {
            onSuccess: () => toast.success(t('builderChecks.templates.deleted', { name })),
            onError: (error) => toast.error(errorMessage(error)),
          })
          setDeleting(null)
        }}
      />
      <ConfirmDialog
        open={replacing !== null}
        onOpenChange={(open) => !open && setReplacing(null)}
        title={t('builderChecks.templates.replaceTitle', { name: replacing?.template.name ?? '' })}
        description={replacing && 'sections' in replacing.content ? t('builderChecks.templates.replacePageText') : t('builderChecks.templates.replaceText')}
        confirmLabel={t('builderChecks.templates.replaceConfirm')}
        pending={replace.isPending}
        onConfirm={() => {
          if (!replacing) return
          const { template, content } = replacing
          replace.mutate(
            { id: template.id, content: { context, ...content } },
            {
              onSuccess: () => toast.success(t('builderChecks.templates.replaced', { name: template.name })),
              onError: (error) => toast.error(errorMessage(error)),
            },
          )
          setReplacing(null)
        }}
      />
      {editing && <EditTemplateDialog key={editing.id} template={editing} categories={templateCategories(query.data ?? [])} onClose={() => setEditing(null)} />}
      <SaveTemplateDialog section={null} sections={savingPage} context={context} onClose={() => setSavingPage(null)} />
    </div>
  )
}
