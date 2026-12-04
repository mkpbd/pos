import { useId, useState } from 'react'
import { toast } from 'sonner'
import { CheckIcon, Loader2Icon, SparklesIcon } from 'lucide-react'
import { EmptyState } from '@/components/common/state-views'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useCan } from '@/features/auth/use-auth'
import { ProductSearchAdder } from '@/features/online-catalog/components/ordered-picker'
import { useApplyCategoriesMutation, useSuggestCategoriesMutation, type CategorySuggestion } from './api'
import { AI_HELP_PERMISSIONS, describeAiHelpError, MAX_CATEGORY_PRODUCTS, skipReasonText } from './model'
import { AiHelpErrorAlert, ChosenList, ConfidenceBadge, type ChosenItem } from './parts'
import { useT } from '@/i18n/use-i18n'

type RowState = 'open' | 'applied' | 'skipped'

/*
 * Categories tab (contract §3): the AI suggests a category for products without one (or chosen
 * ones) from the shop's own category tree. Nothing changes until staff apply a suggestion; applying
 * is also a product edit, so it needs products.manage as well.
 */
export function CategorySuggestionsPanel() {
  const t = useT()
  const can = useCan()
  const id = useId()
  const canManage = can(AI_HELP_PERMISSIONS.manage)
  const canApply = canManage && can(AI_HELP_PERMISSIONS.applyCategory)
  const [which, setWhich] = useState<'missing' | 'chosen'>('missing')
  const [chosen, setChosen] = useState<ChosenItem[]>([])
  const [rows, setRows] = useState<Record<string, RowState>>({})
  const suggest = useSuggestCategoriesMutation()
  const apply = useApplyCategoriesMutation()

  const run = () => {
    setRows({})
    suggest.mutate(which === 'chosen' ? chosen.map((c) => c.id) : [])
  }

  const applyItems = (items: CategorySuggestion[]) => {
    const payload = items.flatMap((s) => (s.category ? [{ product_id: s.product.id, category_id: s.category.id }] : []))
    if (payload.length === 0) return
    apply.mutate(payload, {
      onSuccess: (result) => {
        setRows((current) => {
          const next = { ...current }
          for (const pid of result.applied) next[pid] = 'applied'
          for (const s of result.skipped) if (s.reason === 'unchanged') next[s.product_id] = 'applied'
          return next
        })
        if (result.applied.length > 0) toast.success(t('aiHelp.categories.set', { count: result.applied.length }))
        for (const s of result.skipped) {
          const name = items.find((i) => i.product.id === s.product_id)?.product.name ?? t('aiHelp.categories.aProduct')
          toast.message(t('aiHelp.categories.notChanged', { name, reason: skipReasonText(s.reason) }))
        }
      },
      onError: (error) => toast.error(describeAiHelpError(error).message),
    })
  }

  const data = suggest.data
  const open = (data?.suggestions ?? []).filter((s) => (rows[s.product.id] ?? 'open') === 'open')
  const highOpen = open.filter((s) => s.confidence === 'high' && s.category)

  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby={`${id}-title`} className="flex flex-col gap-4 rounded-lg border p-4">
        <div className="flex flex-col gap-1">
          <h2 id={`${id}-title`} className="text-base font-semibold">{t('aiHelp.categories.title')}</h2>
          <p className="text-sm text-muted-foreground">{t('aiHelp.categories.intro')}</p>
        </div>
        {canManage ? (
          <>
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-sm font-medium">{t('aiHelp.categories.which')}</legend>
              <div className="flex items-center gap-2">
                <input type="radio" id={`${id}-missing`} name={`${id}-which`} className="size-4 accent-primary" checked={which === 'missing'} onChange={() => setWhich('missing')} />
                <Label htmlFor={`${id}-missing`} className="font-normal">{t('aiHelp.categories.missing', { max: MAX_CATEGORY_PRODUCTS })}</Label>
              </div>
              <div className="flex items-center gap-2">
                <input type="radio" id={`${id}-chosen`} name={`${id}-which`} className="size-4 accent-primary" checked={which === 'chosen'} onChange={() => setWhich('chosen')} />
                <Label htmlFor={`${id}-chosen`} className="font-normal">{t('aiHelp.categories.chosen', { max: MAX_CATEGORY_PRODUCTS })}</Label>
              </div>
            </fieldset>
            {which === 'chosen' && (
              <div className="flex flex-col gap-2 pl-6">
                <ChosenList label={t('aiHelp.categories.chosenList')} items={chosen} onRemove={(pid) => setChosen(chosen.filter((c) => c.id !== pid))} />
                {chosen.length < MAX_CATEGORY_PRODUCTS && (
                  <ProductSearchAdder label={t('aiHelp.write.addProduct')} exclude={chosen.map((c) => c.id)} onPick={(item) => setChosen([...chosen, { id: item.id, name: item.name }])} />
                )}
              </div>
            )}
            <div>
              <Button type="button" onClick={run} disabled={suggest.isPending || (which === 'chosen' && chosen.length === 0)}>
                {suggest.isPending ? <Loader2Icon className="animate-spin" data-icon="inline-start" /> : <SparklesIcon data-icon="inline-start" />}
                {suggest.isPending ? t('aiHelp.categories.suggesting') : t('aiHelp.categories.suggest')}
              </Button>
            </div>
          </>
        ) : (
          <p role="note" className="text-sm text-muted-foreground">{t('aiHelp.categories.askManager')}</p>
        )}
      </section>

      <div aria-live="polite" aria-busy={suggest.isPending} className="flex flex-col gap-4">
        {suggest.isError ? (
          <AiHelpErrorAlert error={suggest.error} />
        ) : data && data.suggestions.length === 0 ? (
          <EmptyState title={which === 'missing' ? t('aiHelp.categories.allHave') : t('aiHelp.categories.noSuggestions')} description={which === 'missing' ? t('aiHelp.categories.nothingNow') : undefined} />
        ) : data ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-muted-foreground">
                {t('aiHelp.categories.count', { count: data.suggestions.length })}
                {data.categories_considered > 0 && t('aiHelp.categories.checkedAgainst', { count: data.categories_considered })}
              </p>
              {canApply && (
                <Button type="button" variant="outline" disabled={highOpen.length === 0 || apply.isPending} onClick={() => applyItems(highOpen)}>
                  <CheckIcon data-icon="inline-start" /> {t('aiHelp.categories.applyHigh', { count: highOpen.length })}
                </Button>
              )}
            </div>
            {!canApply && canManage && <p role="note" className="text-sm text-muted-foreground">{t('aiHelp.categories.askEditor')}</p>}
            <div className="overflow-x-auto rounded-md border">
              <Table aria-label={t('aiHelp.categories.tableLabel')}>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('aiHelp.categories.col.product')}</TableHead>
                    <TableHead>{t('aiHelp.categories.col.category')}</TableHead>
                    <TableHead>{t('aiHelp.categories.col.confidence')}</TableHead>
                    <TableHead className="hidden md:table-cell">{t('aiHelp.categories.col.why')}</TableHead>
                    <TableHead className="text-right">{t('aiHelp.categories.col.action')}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.suggestions.map((s) => {
                    const state = rows[s.product.id] ?? 'open'
                    return (
                      <TableRow key={s.product.id} data-testid={`suggestion-${s.product.id}`}>
                        <TableCell>
                          <span className="font-medium">{s.product.name}</span>
                          {s.reason && <span className="mt-0.5 block max-w-56 text-xs whitespace-normal text-muted-foreground md:hidden">{s.reason}</span>}
                        </TableCell>
                        <TableCell>{s.category ? s.category.path : <span className="text-muted-foreground">{t('aiHelp.categories.noMatch')}</span>}</TableCell>
                        <TableCell><ConfidenceBadge confidence={s.confidence} /></TableCell>
                        <TableCell className="hidden max-w-xs text-sm text-muted-foreground md:table-cell">{s.reason}</TableCell>
                        <TableCell className="text-right whitespace-nowrap">
                          {state === 'applied' ? (
                            <span className="inline-flex items-center gap-1 text-sm"><CheckIcon className="size-4" aria-hidden /> {t('aiHelp.categories.applied')}</span>
                          ) : state === 'skipped' ? (
                            <span className="text-sm text-muted-foreground">{t('aiHelp.categories.skipped')}</span>
                          ) : (
                            <span className="inline-flex gap-2">
                              {canApply && s.category && (
                                <Button type="button" size="sm" disabled={apply.isPending} aria-label={t('aiHelp.categories.applyTo', { category: s.category.path, product: s.product.name })} onClick={() => applyItems([s])}>
                                  {t('aiHelp.categories.apply')}
                                </Button>
                              )}
                              <Button type="button" size="sm" variant="ghost" aria-label={t('aiHelp.categories.skipName', { name: s.product.name })} onClick={() => setRows({ ...rows, [s.product.id]: 'skipped' })}>
                                {t('aiHelp.categories.skip')}
                              </Button>
                            </span>
                          )}
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>
          </>
        ) : null}
      </div>
    </div>
  )
}
