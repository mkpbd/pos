import { useId, useMemo, useState } from 'react'
import { Loader2Icon, PencilIcon, PlusIcon, RulerIcon, Trash2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { FormField } from '@/components/common/form-field'
import { PageItem, PagePart } from '@/components/common/page-part'
import { EmptyState, ErrorState, LoadingState } from '@/components/common/state-views'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { useCan } from '@/features/auth/use-auth'
import { MediaField } from '@/features/media/components/media-picker'
import { useWebCategoriesQuery, type WebCategoryRow } from '@/features/online-catalog/api'
import { SizeGuideTable } from '@/features/storefront/components/size-guide-table'
import { StorefrontHeader } from '@/features/storefront/components/storefront-header'
import {
  draftFromTemplate,
  GUIDE_TEMPLATES,
  SIZE_GUIDE_LIMITS as L,
  sizeGuideErrors,
  toDraft,
  toSizeGuideInput,
  useDeleteSizeGuideMutation,
  useSaveSizeGuideMutation,
  useSizeGuideQuery,
  useSizeGuidesQuery,
  validateDraft,
  WINDOW_SIZES,
  type GuideDraft,
  type SizeGuideSummary,
  type WindowSize,
} from '@/features/storefront/size-guides'
import { BanglaTranslations } from '@/features/translations/components/bangla-translations'
import { errorMessage } from '@/i18n/api-errors'
import { useI18n, useT } from '@/i18n/use-i18n'

type Editing = { kind: 'new' } | { kind: 'edit'; id: string } | null

function CategoryPicker({ categories, value, onChange, takenBy, errors, disabled }: {
  categories: WebCategoryRow[]
  value: string[]
  onChange: (ids: string[]) => void
  /** Category id → name of another guide already using it. */
  takenBy: Map<string, string>
  errors: Record<string, string>
  disabled?: boolean
}) {
  const ids = useId()
  const t = useT()
  const categoryErrors = Object.entries(errors).filter(([k]) => k.startsWith('category_ids'))
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-sm font-medium">{t('storeAdmin.sizeGuides.categoriesLegend')}</legend>
      <p className="text-xs text-muted-foreground">{t('storeAdmin.sizeGuides.categoriesHint')}</p>
      {categories.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('storeAdmin.sizeGuides.noCategories')}</p>
      ) : (
        <ul className="flex max-h-56 flex-col gap-1 overflow-y-auto rounded-md border p-2">
          {categories.map((c) => {
            const other = takenBy.get(c.id)
            const checked = value.includes(c.id)
            return (
              <li key={c.id} style={{ paddingLeft: `${c.depth * 1.25}rem` }} className="flex items-center gap-2">
                <Checkbox
                  id={`${ids}-${c.id}`}
                  checked={checked}
                  disabled={disabled || (!!other && !checked)}
                  onCheckedChange={(on) => onChange(on === true ? [...value, c.id] : value.filter((id) => id !== c.id))}
                />
                <Label htmlFor={`${ids}-${c.id}`} className="font-normal">
                  {c.name}
                  {other && !checked && <span className="text-xs text-muted-foreground">{t('storeAdmin.sizeGuides.usedBy', { name: other })}</span>}
                </Label>
              </li>
            )
          })}
        </ul>
      )}
      {categoryErrors.map(([key, message]) => <p key={key} className="text-sm text-destructive">{message}</p>)}
    </fieldset>
  )
}

/** SG2: how big this guide opens on the product page; "as the theme" is stored as null. */
function WindowSizePicker({ value, onChange, error, disabled }: { value: WindowSize | null; onChange: (value: WindowSize | null) => void; error?: string; disabled?: boolean }) {
  const t = useT()
  const id = useId()
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{t('storeAdmin.sizeGuides.window')}</Label>
      <Select value={value ?? 'theme'} onValueChange={(next) => onChange(next === 'theme' ? null : (next as WindowSize))} disabled={disabled}>
        <SelectTrigger id={id} className="w-full" aria-describedby={`${id}-hint`}><SelectValue /></SelectTrigger>
        <SelectContent>
          {(['theme', ...WINDOW_SIZES] as const).map((size) => <SelectItem key={size} value={size}>{t(`storeAdmin.sizeGuides.window.${size}`)}</SelectItem>)}
        </SelectContent>
      </Select>
      <p id={`${id}-hint`} className="text-sm text-muted-foreground">{t('storeAdmin.sizeGuides.windowHint')}</p>
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  )
}

function GuideEditor({ id, initial, guides, onClose }: { id?: string; initial: GuideDraft; guides: SizeGuideSummary[]; onClose: () => void }) {
  const t = useT()
  const can = useCan()
  const save = useSaveSizeGuideMutation()
  const categories = useWebCategoriesQuery()
  const [draft, setDraft] = useState(initial)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const disabled = !can('online_catalog.manage')
  const takenBy = useMemo(() => {
    const map = new Map<string, string>()
    for (const g of guides) if (g.id !== id) for (const c of g.category_ids) map.set(c, g.name)
    return map
  }, [guides, id])
  const set = <K extends keyof GuideDraft>(key: K, value: GuideDraft[K]) => setDraft((d) => ({ ...d, [key]: value }))
  const bnErrors = Object.fromEntries(Object.entries(errors).filter(([k]) => /^translations\.bn\.(title|intro|note)$/.test(k)).map(([k, v]) => [k.slice('translations.bn.'.length), v]))
  const formErrors = Object.entries(errors).filter(([k]) => k === 'form')

  const submit = () => {
    const client = validateDraft(draft)
    setErrors(client)
    if (Object.keys(client).length) {
      toast.error(t('common.form.fixFields'))
      return
    }
    save.mutate(
      { id, input: toSizeGuideInput(draft) },
      {
        onSuccess: (saved) => {
          toast.success(t('storeAdmin.sizeGuides.saved', { name: saved.name }))
          onClose()
        },
        onError: (error) => {
          const mapped = sizeGuideErrors(error)
          // Name the category in "category_ids.2" messages.
          for (const key of Object.keys(mapped)) {
            const m = /^category_ids\.(\d+)$/.exec(key)
            const category = m ? categories.data?.find((c) => c.id === draft.category_ids[Number(m[1])]) : undefined
            if (category) mapped[key] = `${category.name}: ${mapped[key]}`
          }
          setErrors(mapped)
          if (!mapped.form) toast.error(t('common.form.fixFields'))
        },
      },
    )
  }

  return (
    <form
      noValidate
      aria-label={t('storeAdmin.sizeGuides.form')}
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault()
        if (!save.isPending) submit()
      }}
    >
      <fieldset disabled={disabled} className="flex min-w-0 flex-col gap-5">
        {/* UX-OS-03: the fields the guide cannot be saved without are marked. */}
        {!disabled && <p className="-mb-2 text-sm text-muted-foreground">{t('common.requiredNote')}</p>}
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label={t('storeAdmin.sizeGuides.name')} error={errors.name} hint={t('storeAdmin.sizeGuides.nameHint')} required>
            <Input maxLength={L.name} value={draft.name} onChange={(e) => set('name', e.target.value)} autoFocus={!id} />
          </FormField>
          <FormField label={t('storeAdmin.form.title')} error={errors.title} hint={t('storeAdmin.sizeGuides.titleHint')} required>
            <Input maxLength={L.title} value={draft.title} onChange={(e) => set('title', e.target.value)} />
          </FormField>
          <WindowSizePicker value={draft.window_size} onChange={(v) => set('window_size', v)} error={errors.window_size} disabled={disabled} />
          <FormField label={t('storeAdmin.sizeGuides.intro')} error={errors.intro} hint={t('storeAdmin.sizeGuides.introHint')} className="sm:col-span-2">
            <Textarea rows={2} maxLength={L.text} value={draft.intro} onChange={(e) => set('intro', e.target.value)} />
          </FormField>
        </div>
        <section className="flex flex-col gap-2" aria-label={t('storeAdmin.sizeGuides.measurements')}>
          <h3 className="text-sm font-semibold">{t('storeAdmin.sizeGuides.measurements')}</h3>
          <SizeGuideTable draft={draft} onChange={setDraft} mode="en" errors={errors} disabled={disabled} />
        </section>
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto]">
          <FormField label={t('storeAdmin.sizeGuides.note')} error={errors.note} hint={t('storeAdmin.sizeGuides.noteHint')}>
            <Textarea rows={2} maxLength={L.text} value={draft.note} onChange={(e) => set('note', e.target.value)} />
          </FormField>
          <div className="flex flex-col gap-1.5">
            <Label>{t('storeAdmin.form.pictureOptional')}</Label>
            <MediaField value={draft.image_media_id} onChange={(v) => set('image_media_id', v)} title={t('storeAdmin.sizeGuides.picture')} disabled={disabled} />
            {errors.image_media_id && <p className="text-sm text-destructive">{errors.image_media_id}</p>}
          </div>
        </div>
        {categories.isPending ? (
          <LoadingState rows={2} label={t('storeAdmin.sizeGuides.loadingCategories')} />
        ) : categories.error ? (
          <ErrorState error={categories.error} onRetry={() => categories.refetch()} />
        ) : (
          <CategoryPicker categories={categories.data} value={draft.category_ids} onChange={(v) => set('category_ids', v)} takenBy={takenBy} errors={errors} disabled={disabled} />
        )}
        <BanglaTranslations
          fields={[
            { name: 'title', label: t('storeAdmin.form.title'), base: draft.title, max: L.title },
            { name: 'intro', label: t('storeAdmin.sizeGuides.intro'), base: draft.intro, kind: 'textarea', max: L.text },
            { name: 'note', label: t('storeAdmin.sizeGuides.note'), base: draft.note, kind: 'textarea', max: L.text },
          ]}
          value={{ title: draft.bn.title, intro: draft.bn.intro, note: draft.bn.note }}
          onChange={(v) => setDraft((d) => ({ ...d, bn: { ...d.bn, title: v.title ?? '', intro: v.intro ?? '', note: v.note ?? '' } }))}
          errors={bnErrors}
          disabled={disabled}
        />
        <details className="rounded-md border" open={Object.keys(errors).some((k) => k.startsWith('translations.bn.columns') || k.startsWith('translations.bn.cells')) || undefined}>
          <summary className="cursor-pointer p-3 text-sm font-semibold">
            {t('storeAdmin.sizeGuides.tableBnStart')}<span lang="bn">বাংলা</span>{t('storeAdmin.sizeGuides.tableBnEnd')}
          </summary>
          <div className="flex flex-col gap-2 border-t p-3">
            <p className="text-sm text-muted-foreground">{t('storeAdmin.sizeGuides.tableBnHint')}</p>
            <SizeGuideTable draft={draft} onChange={setDraft} mode="bn" errors={errors} disabled={disabled} />
          </div>
        </details>
      </fieldset>
      {formErrors.map(([key, message]) => <p key={key} role="alert" className="text-sm text-destructive">{message}</p>)}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>{disabled ? t('common.close') : t('common.cancel')}</Button>
        {!disabled && (
          <Button type="submit" disabled={save.isPending}>
            {save.isPending && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            {t('storeAdmin.sizeGuides.save')}
          </Button>
        )}
      </DialogFooter>
    </form>
  )
}

function EditGuide({ id, guides, onClose }: { id: string; guides: SizeGuideSummary[]; onClose: () => void }) {
  const t = useT()
  const query = useSizeGuideQuery(id)
  if (query.isPending) return <LoadingState rows={4} label={t('storeAdmin.sizeGuides.loadingOne')} />
  if (query.error) return <ErrorState error={query.error} onRetry={() => query.refetch()} />
  return <GuideEditor key={query.data.id} id={id} initial={toDraft(query.data)} guides={guides} onClose={onClose} />
}

function NewGuide({ guides, onClose }: { guides: SizeGuideSummary[]; onClose: () => void }) {
  const t = useT()
  const [draft, setDraft] = useState<GuideDraft | null>(null)
  if (draft) return <GuideEditor initial={draft} guides={guides} onClose={onClose} />
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">{t('storeAdmin.sizeGuides.templateHint')}</p>
      <ul className="grid gap-2 sm:grid-cols-2">
        {GUIDE_TEMPLATES.map((template) => (
          <li key={template.key}>
            <button
              type="button"
              onClick={() => setDraft(draftFromTemplate(template))}
              className="flex w-full flex-col items-start gap-1 rounded-md border p-3 text-left outline-none hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50"
            >
              <span className="font-medium">{template.label}</span>
              <span className="text-xs text-muted-foreground">{template.columns.join(' · ')}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** Online store → Size guides (P1a §4). */
export function SizeGuidesPage() {
  const i18n = useI18n()
  const t = i18n.t
  const can = useCan()
  const canManage = can('online_catalog.manage')
  const guides = useSizeGuidesQuery()
  const categories = useWebCategoriesQuery()
  const remove = useDeleteSizeGuideMutation()
  const [editing, setEditing] = useState<Editing>(null)
  const [deleting, setDeleting] = useState<SizeGuideSummary | null>(null)
  const categoryName = useMemo(() => new Map((categories.data ?? []).map((c) => [c.id, c.name])), [categories.data])
  const list = guides.data ?? []

  return (
    <div className="flex flex-col gap-6">
      <StorefrontHeader />
      <PagePart id="table">
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
            <div className="flex flex-col gap-1.5">
              <PageItem id="heading">{(words) => <CardTitle>{words(t('storeAdmin.sizeGuides.title'))}</CardTitle>}</PageItem>
              <PageItem id="note">{(words) => <CardDescription>{words(t('storeAdmin.sizeGuides.description'))}</CardDescription>}</PageItem>
            </div>
            {canManage && (
              <PageItem id="create">
                {(words) => (
                  <Button onClick={() => setEditing({ kind: 'new' })}>
                    <PlusIcon data-icon="inline-start" /> {words(t('storeAdmin.sizeGuides.new'))}
                  </Button>
                )}
              </PageItem>
            )}
          </CardHeader>
          <CardContent>
            {guides.isPending ? (
              <LoadingState rows={3} label={t('storeAdmin.sizeGuides.loading')} />
            ) : guides.error ? (
              <ErrorState error={guides.error} onRetry={() => guides.refetch()} />
            ) : list.length === 0 ? (
              <EmptyState
                title={t('storeAdmin.sizeGuides.empty')}
                description={t('storeAdmin.sizeGuides.emptyHint')}
                action={canManage ? <Button onClick={() => setEditing({ kind: 'new' })}><RulerIcon data-icon="inline-start" /> {t('storeAdmin.sizeGuides.create')}</Button> : undefined}
              />
            ) : (
              <div className="overflow-x-auto rounded-md border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead column="name">{t('storeAdmin.sizeGuides.colName')}</TableHead>
                      <TableHead column="title" className="hidden sm:table-cell">{t('storeAdmin.sizeGuides.colTitle')}</TableHead>
                      <TableHead column="categories">{t('storeAdmin.sizeGuides.colCategories')}</TableHead>
                      <TableHead column="window" className="hidden md:table-cell">{t('storeAdmin.sizeGuides.window')}</TableHead>
                      <TableHead column="products" className="hidden text-right md:table-cell">{t('storeAdmin.sizeGuides.colProducts')}</TableHead>
                      <TableHead column="updated" className="hidden md:table-cell">{t('storeAdmin.sizeGuides.colUpdated')}</TableHead>
                      <TableHead column="actions" className="w-20"><span className="sr-only">{t('storeAdmin.sizeGuides.colActions')}</span></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {list.map((g) => (
                      <TableRow key={g.id}>
                        <TableCell column="name" className="font-medium">{g.name}</TableCell>
                        <TableCell column="title" className="hidden sm:table-cell">{g.title}</TableCell>
                        <TableCell column="categories">
                          {g.category_ids.length === 0 ? (
                            <span className="text-sm text-muted-foreground">{t('storeAdmin.sizeGuides.none')}</span>
                          ) : (
                            <span className="flex flex-wrap gap-1">{g.category_ids.map((id) => <Badge key={id} variant="outline">{categoryName.get(id) ?? '…'}</Badge>)}</span>
                          )}
                        </TableCell>
                        <TableCell column="window" className="hidden md:table-cell">{t(`storeAdmin.sizeGuides.window.${g.window_size ?? 'theme'}`)}</TableCell>
                        <TableCell column="products" className="hidden text-right tabular-nums md:table-cell">{g.products_count}</TableCell>
                        <TableCell column="updated" className="hidden text-sm text-muted-foreground md:table-cell">{i18n.date(g.updated_at, { dateStyle: 'medium' })}</TableCell>
                        <TableCell column="actions" className="text-right whitespace-nowrap">
                          <Button variant="ghost" size="icon-sm" aria-label={t(canManage ? 'storeAdmin.sizeGuides.editLabel' : 'storeAdmin.sizeGuides.viewLabel', { name: g.name })} onClick={() => setEditing({ kind: 'edit', id: g.id })}><PencilIcon /></Button>
                          {canManage && <Button variant="ghost" size="icon-sm" aria-label={t('storeAdmin.sizeGuides.deleteLabel', { name: g.name })} onClick={() => setDeleting(g)}><Trash2Icon /></Button>}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>
      </PagePart>

      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        {/* UX-OS-02: a stray click outside keeps what was typed; Cancel, × and Esc still close. */}
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-4xl" onInteractOutside={(e) => e.preventDefault()}>
          <DialogHeader>
            <DialogTitle>{editing?.kind === 'new' ? t('storeAdmin.sizeGuides.new') : t('storeAdmin.sizeGuides.form')}</DialogTitle>
            <DialogDescription>{t('storeAdmin.sizeGuides.dialogDescription')}</DialogDescription>
          </DialogHeader>
          {editing?.kind === 'new' && <NewGuide guides={list} onClose={() => setEditing(null)} />}
          {editing?.kind === 'edit' && <EditGuide id={editing.id} guides={list} onClose={() => setEditing(null)} />}
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={deleting !== null}
        onOpenChange={(open) => !open && setDeleting(null)}
        title={t('storeAdmin.sizeGuides.deleteTitle', { name: deleting?.name ?? t('storeAdmin.sizeGuides.guideLower') })}
        description={t('storeAdmin.sizeGuides.deleteDescription')}
        confirmLabel={t('storeAdmin.action.deleteShort')}
        pending={remove.isPending}
        onConfirm={() =>
          deleting &&
          remove.mutate(deleting.id, {
            onSuccess: () => {
              toast.success(t('storeAdmin.sizeGuides.deleted', { name: deleting.name }))
              setDeleting(null)
            },
            onError: (e) => toast.error(errorMessage(e)),
          })
        }
      />
    </div>
  )
}
