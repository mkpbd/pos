import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { Loader2Icon } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { PageHeader } from '@/components/common/page-header'
import { ErrorState, LoadingState } from '@/components/common/state-views'
import { UnsavedGuard } from '@/components/common/unsaved-guard'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { useCan } from '@/features/auth/use-auth'
import { ColorControl, Segmented, SelectControl } from '@/features/store-builder/controls'
import { ThemeConflictDialog } from '@/features/storefront/theme/theme-dialogs'
import { errorMessage } from '@/i18n/api-errors'
import type { AdminMessageKey } from '@/i18n/types'
import { useI18n, useT } from '@/i18n/use-i18n'
import { ApiError } from '@/lib/api/client'
import { FONT_INFO } from '@/storefront/fonts'
import { resolveTheme, useThemeStore } from '@/stores/theme-store'
import { useTryOn } from '../admin-styles'
import { useAdminStylesMutation, useAdminStylesQuery, useAdminStylesVersionsQuery, type AdminStylesState, type AdminStylesVersion, type StylesChange } from '../api'
import { colorProblems } from '../compile'
import { StylesSample } from '../styles-sample'
import { BUILT_STYLES, sameStyles, STYLE_COLORS, STYLE_FONTS, STYLE_LOOKS, STYLE_MODES, STYLE_RADII, type AdminStyles, type StyleMode } from '../types'

const BUILT = 'built'

/**
 * /page-designs/styles (U7, `app_design.manage`): the colours, corners, font and looks the whole
 * admin wears. The window tries the choices on while this page is open; everybody else sees them
 * when they are published (`app_design.publish`).
 */
export function AdminStylesPage() {
  const t = useT()
  const { data, error, isPending, refetch } = useAdminStylesQuery()
  if (data) return <StylesEditor state={data} reload={() => refetch({ throwOnError: true }).then((result) => result.data!)} />
  return (
    <div className="flex w-full flex-col gap-6">
      <PageHeader title={t('appDesigns.styles.title')} description={t('appDesigns.styles.description')} />
      {isPending ? <LoadingState rows={4} label={t('appDesigns.styles.loading')} /> : <ErrorState error={error} onRetry={() => refetch()} />}
    </div>
  )
}

/** The light or dark look in this window while the page is open; the person's own choice is not changed. */
function useShownMode(): [StyleMode, (mode: StyleMode) => void] {
  const theme = useThemeStore((state) => state.theme)
  const [shown, setShown] = useState({ theme, mode: resolveTheme(theme) })
  // Light or dark chosen in the top bar meanwhile.
  if (shown.theme !== theme) setShown({ theme, mode: resolveTheme(theme) })
  const { mode } = shown
  useEffect(() => {
    const show = (mode: StyleMode) => {
      document.documentElement.classList.toggle('dark', mode === 'dark')
      document.documentElement.style.colorScheme = mode
    }
    show(mode)
    return () => show(resolveTheme(useThemeStore.getState().theme))
  }, [mode])
  return [mode, (mode) => setShown({ theme, mode })]
}

type Asking = 'publish' | 'discard' | 'conflict' | AdminStylesVersion

function StylesEditor({ state, reload }: { state: AdminStylesState; reload: () => Promise<AdminStylesState> }) {
  const t = useT()
  const can = useCan()
  const change = useAdminStylesMutation()
  const [mode, setMode] = useShownMode()
  const [edited, setEdited] = useState<AdminStyles | null>(null)
  const [asking, setAsking] = useState<Asking | null>(null)
  const leavingRef = useRef(false)

  const styles = edited ?? state.settings
  const dirty = edited !== null && !sameStyles(edited, state.settings)
  const problems = colorProblems(styles)
  const unreadable = Object.keys(problems).length > 0
  const busy = change.isPending
  const canPublish = can('app_design.publish')

  useEffect(() => useTryOn.setState({ styles }), [styles])
  useEffect(() => () => useTryOn.setState({ styles: null }), [])

  const failed = (error: unknown) => {
    if (error instanceof ApiError && error.code === 'DRAFT_CONFLICT') setAsking('conflict')
    else {
      setAsking(null)
      toast.error(errorMessage(error))
    }
  }
  const run = async (what: StylesChange, done: AdminMessageKey, values?: Record<string, string>) => {
    try {
      await change.mutateAsync(what)
      setEdited(null)
      setAsking(null)
      toast.success(t(done, values))
    } catch (error) {
      failed(error)
    }
  }
  const save = () => run({ do: 'save', revision: state.draft_revision, settings: styles }, 'appDesigns.styles.saved')
  const publish = async () => {
    try {
      const saved = dirty ? await change.mutateAsync({ do: 'save', revision: state.draft_revision, settings: styles }) : state
      setEdited(null)
      await run({ do: 'publish', revision: saved.draft_revision }, 'appDesigns.styles.publishedNow')
    } catch (error) {
      failed(error)
    }
  }
  const discard = async () => {
    if (state.has_unpublished_changes) return run({ do: 'discard', revision: state.draft_revision }, 'appDesigns.styles.discarded')
    setEdited(null)
    setAsking(null)
  }
  const settle = async (choice: 'theirs' | 'mine') => {
    const mine = styles
    try {
      const latest = await reload()
      if (choice === 'mine') return await run({ do: 'save', revision: latest.draft_revision, settings: mine }, 'appDesigns.styles.saved')
      setEdited(null)
      setAsking(null)
    } catch (error) {
      failed(error)
    }
  }

  const set = (part: Partial<AdminStyles>) => setEdited({ ...styles, ...part })
  const look = <G extends keyof typeof STYLE_LOOKS, K extends keyof (typeof STYLE_LOOKS)[G] & string>(group: G, key: K) => {
    const options = STYLE_LOOKS[group][key] as readonly string[]
    return (
      <Segmented
        label={t(`appDesigns.styles.${group}.${key}` as AdminMessageKey)}
        value={(styles[group] as Record<string, string>)[key]}
        options={options.map((value) => ({ value, label: t(`appDesigns.styles.${group}.${key}.${value}` as AdminMessageKey) }))}
        onChange={(value) => set({ [group]: { ...styles[group], [key]: value } })}
        disabled={busy}
      />
    )
  }
  const version = typeof asking === 'object' ? asking : null

  return (
    <div className="flex w-full flex-col gap-6">
      <UnsavedGuard when={dirty} leavingRef={leavingRef} />
      <PageHeader
        title={t('appDesigns.styles.title')}
        description={t('appDesigns.styles.description')}
        actions={
          <>
            {(dirty || state.has_unpublished_changes) && (
              <Button variant="outline" disabled={busy} onClick={() => setAsking('discard')}>{t('appDesigns.styles.discard')}</Button>
            )}
            <Button variant="outline" disabled={busy || !dirty} onClick={() => void save()}>
              {busy && change.variables?.do === 'save' && <Loader2Icon className="animate-spin" aria-hidden />}
              {t('appDesigns.styles.save')}
            </Button>
            {canPublish && (
              <Button disabled={busy || unreadable || (!dirty && !state.has_unpublished_changes)} onClick={() => setAsking('publish')}>{t('appDesigns.styles.publish')}</Button>
            )}
          </>
        }
      />
      <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground" role="status">
        <Badge variant={state.published ? 'success' : 'soft'}>
          {state.published ? t('appDesigns.styles.live', { number: String(state.published.number) }) : t('appDesigns.styles.notLive')}
        </Badge>
        {(dirty || state.has_unpublished_changes) && <Badge variant="warning">{t(dirty ? 'appDesigns.styles.unsaved' : 'appDesigns.styles.unpublished')}</Badge>}
        <span>{t(unreadable ? 'appDesigns.styles.fixFirst' : 'appDesigns.styles.onlyYou')}</span>
      </div>

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
        <div className="flex min-w-0 flex-col gap-6">
          <Card>
            <CardHeader>
              <CardTitle>{t('appDesigns.styles.colors')}</CardTitle>
              <CardDescription>{t('appDesigns.styles.colorsText')}</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              <Segmented
                className="sm:max-w-xs"
                label={t('appDesigns.styles.mode')}
                value={mode}
                options={STYLE_MODES.map((value) => ({ value, label: t(`appDesigns.styles.mode.${value}`) }))}
                onChange={setMode}
              />
              <div className="grid gap-4 sm:grid-cols-2">
                {STYLE_COLORS.map((color) => {
                  const problem = problems[`${mode}.${color}`]
                  return (
                    <div key={`${mode}.${color}`} className="flex min-w-0 flex-col gap-1">
                      <ColorControl
                        label={t(`appDesigns.styles.color.${color}`)}
                        value={styles[mode][color]}
                        onChange={(value) => set({ [mode]: { ...styles[mode], [color]: value } })}
                        allowClear
                        placeholder={t('appDesigns.styles.automatic')}
                        tooltip={t(`appDesigns.styles.colorHelp.${color}`)}
                        disabled={busy}
                      />
                      {problem && <p role="alert" className="text-sm text-destructive">{t(`appDesigns.styles.problem.${problem}`)}</p>}
                    </div>
                  )
                })}
              </div>
              <p className="text-xs text-muted-foreground">{t('appDesigns.styles.statusColors')}</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{t('appDesigns.styles.shape')}</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              <SelectControl
                label={t('appDesigns.styles.font')}
                value={styles.font ?? BUILT}
                options={[
                  { value: BUILT, label: t('appDesigns.styles.fontBuilt') },
                  ...STYLE_FONTS.map((value) => ({ value, label: value === 'system' ? t('appDesigns.styles.fontSystem') : FONT_INFO[value].label })),
                ]}
                onChange={(value) => set({ font: value === BUILT ? null : value })}
                disabled={busy}
              />
              <SelectControl
                label={t('appDesigns.styles.radius')}
                value={styles.radius === null ? BUILT : String(styles.radius)}
                // In order of size, with the 4 px the admin was built with at its place.
                options={[...STYLE_RADII, null].toSorted((a, b) => (a ?? 4) - (b ?? 4)).map((value) => ({
                  value: value === null ? BUILT : String(value),
                  label: value === null ? t('appDesigns.styles.radiusBuilt') : value === 0 ? t('appDesigns.styles.radiusNone') : t('appDesigns.styles.radiusPx', { size: String(value) }),
                }))}
                onChange={(value) => set({ radius: STYLE_RADII.find((radius) => String(radius) === value) ?? null })}
                disabled={busy}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{t('appDesigns.styles.controls')}</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              {look('button', 'look')}
              {look('button', 'shape')}
              {look('field', 'look')}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{t('appDesigns.styles.blocks')}</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4 sm:grid-cols-2">
              {look('card', 'look')}
              {look('card', 'title')}
              {look('table', 'rows')}
              {look('table', 'density')}
              {look('table', 'head')}
            </CardContent>
          </Card>

          <div className="flex flex-wrap items-center gap-3">
            <Button variant="outline" disabled={busy || sameStyles(styles, BUILT_STYLES)} onClick={() => setEdited(BUILT_STYLES)}>{t('appDesigns.styles.reset')}</Button>
            <p className="min-w-0 flex-1 text-xs text-muted-foreground">
              {t('appDesigns.styles.resetHint')} <Link className="underline underline-offset-4" to="/page-designs">{t('appDesigns.styles.toPages')}</Link>
            </p>
          </div>
          {state.published && <Versions live={state.published.number} disabled={busy} onRestore={setAsking} />}
        </div>

        <StylesSample className="xl:sticky xl:top-[calc(var(--topbar-height)+1.5rem)]" />
      </div>

      <ConfirmDialog
        open={asking === 'publish'}
        onOpenChange={(open) => !open && !busy && setAsking(null)}
        title={t('appDesigns.styles.publishTitle')}
        description={t('appDesigns.styles.publishText')}
        confirmLabel={t('appDesigns.styles.publish')}
        destructive={false}
        pending={busy}
        onConfirm={() => void publish()}
      />
      <ConfirmDialog
        open={asking === 'discard'}
        onOpenChange={(open) => !open && !busy && setAsking(null)}
        title={t('appDesigns.styles.discardTitle')}
        description={t('appDesigns.styles.discardText')}
        confirmLabel={t('appDesigns.styles.discard')}
        pending={busy}
        onConfirm={() => void discard()}
      />
      <ConfirmDialog
        open={version !== null}
        onOpenChange={(open) => !open && !busy && setAsking(null)}
        title={t('appDesigns.styles.restoreTitle', { number: String(version?.number ?? '') })}
        description={t('appDesigns.styles.restoreText')}
        confirmLabel={t('appDesigns.styles.restore')}
        destructive={false}
        pending={busy}
        onConfirm={() => version && void run({ do: 'restore', revision: state.draft_revision, version: version.id }, 'appDesigns.styles.restored', { number: String(version.number) })}
      />
      <ThemeConflictDialog open={asking === 'conflict'} pending={busy} title={t('appDesigns.styles.conflictTitle')} onChoose={(choice) => void settle(choice)} />
    </div>
  )
}

function Versions({ live, disabled, onRestore }: { live: number; disabled: boolean; onRestore: (version: AdminStylesVersion) => void }) {
  const { t, dateTime } = useI18n()
  const versions = useAdminStylesVersionsQuery()
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('appDesigns.styles.versions')}</CardTitle>
        <CardDescription>{t('appDesigns.styles.versionsText')}</CardDescription>
      </CardHeader>
      <CardContent>
        {versions.isPending ? (
          <LoadingState rows={2} label={t('appDesigns.styles.versionsLoading')} />
        ) : versions.error ? (
          <ErrorState error={versions.error} onRetry={() => void versions.refetch()} />
        ) : (
          <ul className="max-h-80 divide-y overflow-y-auto">
            {versions.data.map((version) => (
              <li key={version.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                <span className="font-medium">{t('appDesigns.styles.version', { number: String(version.number) })}</span>
                {version.number === live && <Badge variant="success">{t('appDesigns.styles.versionLive')}</Badge>}
                <span className="min-w-0 flex-1 text-muted-foreground">
                  {[version.published_at && dateTime(new Date(version.published_at), { dateStyle: 'medium', timeStyle: 'short' }), version.created_by?.name].filter(Boolean).join(' · ')}
                </span>
                <Button variant="outline" size="sm" disabled={disabled} aria-label={t('appDesigns.styles.restoreAria', { number: String(version.number) })} onClick={() => onRestore(version)}>
                  {t('appDesigns.styles.restore')}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}
