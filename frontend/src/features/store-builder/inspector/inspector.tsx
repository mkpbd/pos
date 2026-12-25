import { useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { EditorStoreContext } from '../store'
import { swapErrors, swapTexts, unswapTexts } from './bangla-first'
import { BanglaFirstContext } from './bangla-first-context'
import {
  ArrowUpLeftIcon,
  CircleAlertIcon,
  Columns2Icon,
  FileTextIcon,
  HeadingIcon,
  ImageIcon,
  LayoutTemplateIcon,
  LockIcon,
  LockOpenIcon,
  MegaphoneIcon,
  MinusIcon,
  MoveVerticalIcon,
  PaletteIcon,
  PanelTopIcon,
  PilcrowIcon,
  RectangleHorizontalIcon,
  SearchIcon,
  ShoppingBagIcon,
  SquareIcon,
} from 'lucide-react'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useI18n, useT } from '@/i18n/use-i18n'
import type { AdminTranslate } from '@/i18n/types'
import { APP_PART_TYPE } from '@/storefront/builder/app/app-parts'
import { elementMeta, isWrappedSectionType, PRODUCT_ELEMENT_TYPES } from '@/storefront/builder/registry'
import type { StoreTemplateKey } from '@/storefront/builder/templates/types'
import type { ButtonElement, DividerElement, Element, HeadingElement, ImageElement, InnerRowElement, Section, SpacerElement, TextElement, WrappedElement } from '@/storefront/builder/types'
import { appPageOf, isAppDocument } from '../app-document'
import { appPartName } from '../app-parts-edit'
import { elementName } from '../builder-text'
import { documentTemplate, elementContext, kindInfo } from '../document-kind'
import { lockOf, ownName } from '../item-marks'
import { findNode } from '../tree'
import { AdvancedTab } from './advanced-tab'
import { AppDesignContext, designKey } from '../app-design-context'
import { AppPartForm } from './app-part-form'
import { focusFieldSoon } from './check-focus'
import { AiWriterBar } from './ai-writer'
import type { B4FormProps } from './b4-forms'
import { B4Form, B6Form, B8aForm, B8bForm, B14Form, B17Form, B19Form, B20Form, P2aForm, PopupSettingsPanel, ProductForm, SeoPanel, WrappedSectionForm } from './lazy-forms'
import { B17_TYPES } from './b17-model'
import { B19_TYPES } from './b19-model'
import { B20_TYPES } from './b20-model'
import { B14_TYPES } from './b14-model'
import { CheckoutPartForm } from './checkout-forms'
import { CHECKOUT_TYPES } from './checkout-model'
import { CartPartForm } from './cart-forms'
import { CART_TYPES } from './cart-model'
import { ListingPartForm } from './listing-forms'
import { LISTING_TYPES } from './listing-model'
import { PagePartForm } from './page-parts-forms'
import { PAGE_PART_TYPE_SET } from './page-parts-model'
import { OrderPartForm } from './order-forms'
import { ORDER_TYPES } from './order-model'
import { ToggleField } from './pickers'
import { ButtonForm, ColumnInfo, DividerForm, HeadingForm, ImageForm, InnerRowForm, SectionForm, SpacerForm, TextForm } from './content-forms'
import { errorMap, isInlineProblem } from './errors'
import { readPopupSettings } from '../popup-model'
import { ElementSetupHost } from './setup-dialog'
import { hasSeo } from './seo-panel-model'
import { CardHoverPicker } from './b18-card-hover'
import { KenBurnsPicker, ReadingProgressPanel } from './b19-scroll-forms'
import { canHaveScrollProgress, KEN_BURNS_TYPES } from './b19-scroll'
import { CARD_HOVER_ELEMENTS } from './b18-text-effect'
import { StyleTab } from './style-tab'
import { MultiInspector } from './common-style-form'
import { findParent, otherAnchors } from './tree-lookup'
import type { BuilderNode, InspectorChangeOptions, InspectorProps } from './types'
import { B4_TYPES, B6_TYPES, B8A_TYPES, B8B_TYPES, P2A_TYPES, validateNode } from './validate'
import { TryLayoutButton } from '../building/try-layout-button'
import { useEaseUi } from '../easy/ease-context'
import { EasyModeSwitch, MoreOptionsLink } from '../easy/easy-controls'
import { PanelHeader } from '../panel-header'
import { AllGroupsOpen, FormGroup, FormGroups } from './inspector-group'
import { goToSettingSoon, type Setting } from './setting-search'
import { SettingSearchBox } from './setting-search-box'

const ICONS: Record<string, typeof HeadingIcon> = {
  section: PanelTopIcon,
  column: SquareIcon,
  heading: HeadingIcon,
  text: PilcrowIcon,
  image: ImageIcon,
  button: RectangleHorizontalIcon,
  spacer: MoveVerticalIcon,
  divider: MinusIcon,
  inner_row: Columns2Icon,
}
const GROUP_ICONS: Record<string, typeof HeadingIcon> = { commerce: ShoppingBagIcon, marketing: MegaphoneIcon, content: FileTextIcon, product: ShoppingBagIcon, checkout: ShoppingBagIcon, order: ShoppingBagIcon }

const PRODUCT_TYPES: ReadonlySet<string> = new Set(PRODUCT_ELEMENT_TYPES)

/** Advanced tab error keys; everything else belongs to the Content tab. */
const ADVANCED_KEYS = new Set(['starts_at', 'ends_at', 'anchor', 'visibility', 'hidden'])
/** B13: the audience's problems (`audience.rules.1.in`) belong to the Advanced tab too. */
const isAdvancedKey = (key: string) => ADVANCED_KEYS.has(key) || key === 'audience' || key.startsWith('audience.')

function nodeLabel(t: AdminTranslate, node: BuilderNode, registry: InspectorProps['registry']): string {
  if (node.type === 'section') return t('builderInspector.node.section')
  if (node.type === 'column') return t('builderInspector.node.column')
  return appPartName(node) ?? registry.types?.find((m) => m.type === node.type)?.label ?? elementName(node.type)
}

function NodeIcon({ type }: { type: string }) {
  const Icon = ICONS[type] ?? GROUP_ICONS[elementMeta(type)?.group ?? ''] ?? LayoutTemplateIcon
  return <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
}

const noSubscribe = () => () => undefined

/**
 * PB2: Bangla first. While the editor edits Bangla, the forms get the node with its texts swapped
 * (main fields = Bangla, the Bangla box = English; ./bangla-first.ts) and every change is swapped
 * back. Switching the edit language remounts the form, so no field keeps the other language's text.
 */
function LocaleContentForm(props: Parameters<typeof ContentForm>[0]) {
  const store = useContext(EditorStoreContext)
  const editLocale = useSyncExternalStore(store?.subscribe ?? noSubscribe, () => store?.getState().editLocale ?? 'en')
  const banglaFirst = props.bangla && editLocale === 'bn'
  const { node, errors, onChange } = props
  const view = useMemo(() => (banglaFirst ? swapTexts(node) : node), [banglaFirst, node])
  const viewErrors = useMemo(() => (banglaFirst ? swapErrors(errors, node) : errors), [banglaFirst, errors, node])
  if (!banglaFirst) return <ContentForm key="base" {...props} />
  return (
    <BanglaFirstContext value>
      <ContentForm key="bn" {...props} node={view} errors={viewErrors} onChange={(next, opts) => onChange(unswapTexts(next, node), opts)} />
    </BanglaFirstContext>
  )
}

function ContentForm({ node, onChange, onCommand, errors, bangla, content, b4, documentId }: {
  node: BuilderNode
  documentId: string
  onChange: (next: BuilderNode, opts?: InspectorChangeOptions) => void
  onCommand: InspectorProps['onCommand']
  errors: Record<string, string>
  bangla: boolean
  content: InspectorProps['content']
  b4: Pick<B4FormProps<Element>, 'context' | 'theme' | 'icons' | 'canCustomHtml'> & { enums?: Record<string, unknown>; limits?: Record<string, unknown>; template: StoreTemplateKey | null }
}) {
  const t = useT()
  const common = { onChange, errors, bangla } as const
  if (B4_TYPES.has(node.type)) return <B4Form key={node.id} node={node as Element} {...common} {...b4} onCommand={onCommand} />
  if (B6_TYPES.has(node.type)) return <B6Form key={node.id} node={node as Element} {...common} context={b4.context} icons={b4.icons} />
  if (B8A_TYPES.has(node.type)) return <B8aForm key={node.id} node={node as Element} {...common} context={b4.context} icons={b4.icons} />
  if (B8B_TYPES.has(node.type)) return <B8bForm key={node.id} node={node as Element} {...common} context={b4.context} />
  if (P2A_TYPES.has(node.type)) return <P2aForm key={node.id} node={node as Element} {...common} context={b4.context} />
  if (B14_TYPES.has(node.type)) return <B14Form key={node.id} node={node as Element} {...common} context={b4.context} template={b4.template} onSplit={() => onCommand({ type: 'split-parts', nodeId: node.id })} />
  if (CHECKOUT_TYPES.has(node.type)) return <CheckoutPartForm key={node.id} node={node as Element} {...common} context={b4.context} content={content} onCommand={onCommand} />
  if (ORDER_TYPES.has(node.type)) return <OrderPartForm key={node.id} node={node as Element} {...common} context={b4.context} />
  if (CART_TYPES.has(node.type)) return <CartPartForm key={node.id} node={node as Element} {...common} context={b4.context} />
  if (LISTING_TYPES.has(node.type)) return <ListingPartForm key={node.id} node={node as Element} {...common} context={b4.context} />
  if (PAGE_PART_TYPE_SET.has(node.type)) return <PagePartForm key={node.id} node={node as Element} {...common} context={b4.context} />
  if (node.type === APP_PART_TYPE) return <AppPartForm key={node.id} node={node as Element} {...common} context={b4.context} onSplit={() => onCommand({ type: 'split-parts', nodeId: node.id })} />
  if (B17_TYPES.has(node.type)) return <B17Form key={node.id} node={node as Element} {...common} context={b4.context} enums={b4.enums} />
  if (B19_TYPES.has(node.type)) return <B19Form key={node.id} node={node as Element} {...common} context={b4.context} limits={b4.limits} />
  if (PRODUCT_TYPES.has(node.type)) return <ProductForm key={node.id} node={node as Element} {...common} context={b4.context} />
  if (B20_TYPES.has(node.type)) return <B20Form key={node.id} node={node as Element} {...common} context={b4.context} enums={b4.enums} theme={b4.theme} />
  switch (node.type) {
    case 'section':
      return (
        <SectionForm
          node={node}
          {...common}
          onCommand={onCommand}
          theme={b4.theme}
          context={b4.context}
          otherSticky={content.sections.some((s) => s.id !== node.id && s.props.sticky === true)}
        />
      )
    case 'column':
      return <ColumnInfo node={node} parent={findParent(content, node.id)} onCommand={onCommand} onChange={onChange} />
    case 'heading':
      return <HeadingForm node={node as HeadingElement} {...common} />
    case 'text':
      return <TextForm node={node as TextElement} {...common} />
    case 'image':
      return <ImageForm node={node as ImageElement} {...common} />
    case 'button':
      return <ButtonForm node={node as ButtonElement} {...common} context={b4.context} />
    case 'divider':
      return <DividerForm node={node as DividerElement} {...common} theme={b4.theme} />
    case 'spacer':
      return <SpacerForm node={node as SpacerElement} {...common} />
    case 'inner_row':
      return <InnerRowForm node={node as InnerRowElement} {...common} onCommand={onCommand} />
  }
  if (isWrappedSectionType(node.type)) {
    return (
      // The homepage forms lay fields out for a wide dialog; the panel is narrow, so one column.
      <div className="[&_.grid]:grid-cols-1 [&_button[role=combobox]]:w-full">
        <WrappedSectionForm key={node.id} node={node as WrappedElement} {...common} documentId={documentId} onCommand={onCommand} />
      </div>
    )
  }
  return <p className="text-sm text-muted-foreground">{t('builderInspector.noSettings')}</p>
}

function PageSettings({ document, content, locales, onCommand, errors, theme }: Pick<InspectorProps, 'document' | 'content' | 'locales' | 'onCommand' | 'errors' | 'theme'>) {
  const { t, dateTime } = useI18n()
  const published = document.published
  const sections = content.sections.length
  const kind = document.kind ?? 'page'
  const info = kindInfo({ kind, key: document.key ?? '', target: document.target })
  const template = documentTemplate({ kind, key: document.key })
  const heading = t(kind === 'header' ? 'builderInspector.page.header' : kind === 'footer' ? 'builderInspector.page.footer' : kind === 'zone' ? 'builderInspector.page.area' : kind === 'product_layout' ? 'builderInspector.page.productPage' : template ? 'builderInspector.page.storePage' : 'builderInspector.page.page')
  const cms = (document.key ?? '').startsWith('cms:')
  const app = isAppDocument({ kind })
  const path = app ? `/admin${appPageOf({ kind, key: document.key ?? '' })?.route ?? ''}` : document.path
  return (
    <>
    <PanelHeader title={heading} actions={<EasyModeSwitch />} />
    <div className="flex flex-col gap-5 p-3">
      <p className="text-sm text-muted-foreground">{t('builderInspector.page.intro', { noun: info.noun })}</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
        <dt className="text-muted-foreground">{t('builderInspector.page.title')}</dt>
        <dd className="min-w-0 break-words">{document.title}</dd>
        {path ? (
          <>
            <dt className="text-muted-foreground">{t('builderInspector.page.address')}</dt>
            <dd className="flex min-w-0 flex-col items-start gap-1">
              <span className="font-mono break-all">{path}</span>
              {/* B16: a campaign page's address can change; old links forward to the new one. */}
              {(document.key ?? '').startsWith('landing:') && (
                <Button type="button" variant="link" size="sm" className="h-auto p-0" onClick={() => onCommand({ type: 'change-address' })}>
                  {t('builderInspector.page.changeAddress')}
                </Button>
              )}
            </dd>
          </>
        ) : (
          info.placement && (
            <>
              <dt className="text-muted-foreground">{t('builderInspector.page.shown')}</dt>
              <dd className="min-w-0">{info.placement}</dd>
            </>
          )
        )}
        <dt className="text-muted-foreground">{t('builderInspector.page.lastPublished')}</dt>
        <dd>
          {published
            ? t('builderInspector.page.version', { number: String(published.number), date: dateTime(published.published_at, { dateStyle: 'medium', timeStyle: 'short' }) })
            : t('builderInspector.page.notPublished')}
        </dd>
        <dt className="text-muted-foreground">{t('builderInspector.page.sections')}</dt>
        <dd>{sections === 0 ? t('builderInspector.page.noneYet') : sections}</dd>
        {locales.includes('bn') && (
          <>
            <dt className="text-muted-foreground">{t('builderInspector.page.languages')}</dt>
            <dd>
              {t('builderInspector.page.languagesEnglish')} <span lang="bn">বাংলা</span>{t('builderInspector.page.languagesText')}
            </dd>
          </>
        )}
      </dl>
      <p className="text-sm text-muted-foreground">{t(designKey('builderInspector.page.autosave', app))}</p>
      {app && <p className="text-sm text-muted-foreground">{t('appDesigns.page.note')}</p>}
      {cms && (
        <p className="text-sm text-muted-foreground">
          {t('builderInspector.page.cmsBefore')}{' '}
          <Link to="/content/pages" className="underline underline-offset-2">{t('builderInspector.page.cmsLink')}</Link>{t('builderInspector.page.cmsAfter')}
        </p>
      )}
      {template && (
        <p className="text-sm text-muted-foreground" data-testid="store-page-seo-note">
          {t('builderInspector.page.seoFrom', { source: t(template === 'blog_post' ? 'builderInspector.page.seoFrom.post' : template === 'category' ? 'builderInspector.page.seoFrom.category' : template === 'brand' ? 'builderInspector.page.seoFrom.brand' : 'builderInspector.page.seoFrom.settings') })}
          {template === 'order' || template === 'search' ? t('builderInspector.page.notListed') : ''}{t('builderInspector.page.standardPage')}
        </p>
      )}
      {(kind === 'header' || kind === 'footer') && (
        <p className="text-sm text-muted-foreground">
          {t('builderInspector.page.headerFrom')}{' '}
          <Link to="/storefront/theme" className="underline underline-offset-2">{t('builderInspector.page.themeLink')}</Link>{t('builderInspector.page.and')}{' '}
          <Link to="/storefront/menus" className="underline underline-offset-2">{t('builderInspector.page.menusLink')}</Link>{t('builderInspector.page.fullStop')}
        </p>
      )}
      {hasSeo({ kind, key: document.key }) && <SeoPanel content={content} document={document} bangla={locales.includes('bn')} problems={errors} onCommand={onCommand} />}
      {canHaveScrollProgress({ kind, key: document.key }) && (
        <ReadingProgressPanel
          value={content.scroll_progress ?? null}
          onChange={(value, coalesceKey) => onCommand({ type: 'set-scroll-progress', value, coalesceKey })}
          themeColors={theme?.colors}
          error={errors.find((p) => p.path === 'scroll_progress' || p.path.startsWith('scroll_progress.'))?.message}
        />
      )}
      {kind === 'product_layout' && (
        <div className="flex flex-col gap-2 rounded-lg border p-3" data-testid="quick-buy-bar-setting">
          <h3 className="text-sm font-semibold">{t('builderInspector.page.quickBuy')}</h3>
          <ToggleField
            label={t('builderInspector.page.quickBuyShow')}
            checked={content.quick_buy_bar !== false}
            onChange={(value) => onCommand({ type: 'set-quick-buy-bar', value })}
            hint={t('builderInspector.page.quickBuyHint')}
          />
        </div>
      )}
      {!app && (
        <div className="flex flex-col gap-2 rounded-lg border p-3">
          <h3 className="text-sm font-semibold">{t('builderInspector.page.siteStyles')}</h3>
          <p className="text-sm text-muted-foreground">
            {(kind === 'zone' && (document.key ?? '').startsWith('zone:product.')) || kind === 'product_layout'
              ? t('builderInspector.page.siteStylesProduct')
              : t('builderInspector.page.siteStylesText')}{' '}
            {t('builderInspector.page.siteStylesLive')}
          </p>
          <Button type="button" variant="outline" size="sm" className="self-start" onClick={() => onCommand({ type: 'open-site-styles' })}>
            <PaletteIcon data-icon="inline-start" /> {t('builderInspector.page.siteStyles')}
          </Button>
        </div>
      )}
    </div>
    </>
  )
}

type Tab = 'content' | 'style' | 'advanced'

/**
 * The panel; B23b: the shared FormField's hints and errors (`<id>-message`) read `text-xs` here, as
 * the builder's own hints do (the app's other forms keep theirs).
 */
const PANEL = "flex min-h-0 flex-col overflow-y-auto [&_p[id$='-message']]:text-xs"

/**
 * The right panel of the store builder: page settings, or the selected node's Content and
 * Advanced tabs. Also hosts createElement()'s setup dialog.
 */
export function Inspector(props: InspectorProps) {
  return (
    <AppDesignContext value={isAppDocument({ kind: props.document.kind ?? 'page' })}>
      <ElementSetupHost canCustomHtml={props.canCustomHtml} documentId={props.document.id} />
      <InspectorPanel {...props} />
    </AppDesignContext>
  )
}

/**
 * B16: while someone else edits, every field and button inside is disabled (a disabled fieldset)
 * but still readable; the tabs above stay usable so everything can be looked at. U3: so are a
 * locked item's.
 */
function ReadOnlyFields({ readOnly, locked, children }: { readOnly?: boolean; locked?: boolean; children: ReactNode }) {
  if (!readOnly && !locked) return <>{children}</>
  return <ReadOnlyFieldset locked={!readOnly}>{children}</ReadOnlyFieldset>
}

/** U3: why a locked item's fields are off, with Unlock (not while someone else edits). */
function LockNotice({ text, locks, readOnly, onCommand }: { text: string; locks: string[]; readOnly?: boolean; onCommand: InspectorProps['onCommand'] }) {
  const t = useT()
  return (
    <div role="note" data-testid="inspector-locked" className="mx-3 mt-3 flex items-center gap-2 rounded-lg border bg-muted/50 p-3 text-sm">
      <LockIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <p className="min-w-0 flex-1">{text}</p>
      <Button type="button" variant="outline" size="sm" disabled={readOnly} onClick={() => onCommand({ type: 'set-locked', nodeIds: locks, locked: false })}>
        <LockOpenIcon data-icon="inline-start" /> {t('builderEditor.lock.unlock')}
      </Button>
    </div>
  )
}

function ReadOnlyFieldset({ locked, children }: { locked: boolean; children: ReactNode }) {
  const t = useT()
  return (
    <fieldset disabled className="m-0 min-w-0 border-0 p-0" data-testid="inspector-read-only">
      <legend className="sr-only" data-setting-skip>{t(locked ? 'builderInspector.lock.fields' : 'builderInspector.readOnly')}</legend>
      {children}
    </fieldset>
  )
}

/** The icon names the server accepts (GET /elements `enums.icons`), else the storefront's. */
function registryIcons(registry: InspectorProps['registry']): readonly string[] | undefined {
  const icons = registry.enums?.icons
  return Array.isArray(icons) && icons.every((name) => typeof name === 'string') ? (icons as string[]) : undefined
}

function InspectorPanel(props: InspectorProps) {
  const t = useT()
  const { nodes, onChangeMany, content, node, registry, device = 'desktop', theme, onCommand, readOnly } = props
  if (nodes && nodes.length > 1 && onChangeMany) {
    const locks = [...new Set(nodes.map((n) => lockOf(content, n.id)).filter((id) => id !== null))]
    return (
      <>
      {locks.length > 0 && <LockNotice text={t('builderInspector.lock.some')} locks={locks} readOnly={readOnly} onCommand={onCommand} />}
      <ReadOnlyFields readOnly={readOnly} locked={locks.length > 0}>
      <MultiInspector
        key={nodes.map((n) => n.id).join(',')}
        content={content}
        nodes={nodes}
        primaryId={node?.id ?? null}
        device={device}
        theme={theme}
        labelOf={(n) => nodeLabel(t, n, registry)}
        onChangeMany={onChangeMany}
        onCommand={onCommand}
      />
      </ReadOnlyFields>
      </>
    )
  }
  return <SingleInspector {...props} />
}

function SingleInspector({ content, node, document, registry, locales, errors: serverProblems, onChange, onCommand, device = 'desktop', theme, canCustomHtml = false, focus, freshNodeId = null, readOnly }: InspectorProps) {
  const t = useT()
  const [tab, setTab] = useState<Tab>('content')
  const panel = useRef<HTMLElement | null>(null)
  const nodeId = node?.id ?? null
  // B21: Easy mode hides the Advanced tab and the hover / scroll pickers.
  const { easy } = useEaseUi()

  // B10: page check "Fix it": the tab (switched while rendering, once per request), then the field once it has rendered.
  const focusToken = focus?.token ?? null
  const focusNode = focus?.nodeId ?? null
  const focusTarget = focus?.field ?? null
  const [seenToken, setSeenToken] = useState<number | null>(null)
  if (focusToken !== null && focusToken !== seenToken && focusNode === nodeId) {
    setSeenToken(focusToken)
    if (nodeId && focus) setTab(focus.tab)
  }
  // R23: a just-added item opens on its Content tab (a new Image: Choose image), once; picking an item
  // that is already on the page keeps the tab, so several can be styled in a row.
  const [seenFresh, setSeenFresh] = useState(freshNodeId)
  if (freshNodeId !== null && freshNodeId !== seenFresh && freshNodeId === nodeId) {
    setSeenFresh(freshNodeId)
    setTab('content')
  }
  // U3 "Find a setting": open for one item; picking another one closes it.
  const [finding, setFinding] = useState<string | null>(null)
  if (finding !== null && finding !== nodeId) setFinding(null)
  const search = finding !== null
  const tabs = useRef<HTMLDivElement | null>(null)
  const searchButton = useRef<HTMLButtonElement | null>(null)
  const goTo = (setting: Setting) => {
    setFinding(null)
    setTab(setting.tab)
    goToSettingSoon(() => tabs.current, setting)
  }
  const closeSearch = () => {
    setFinding(null)
    searchButton.current?.focus()
  }
  const handled = useRef<number | null>(null)
  useEffect(() => {
    if (focusToken === null || handled.current === focusToken || focusNode !== nodeId) return
    return focusFieldSoon(() => panel.current, focusTarget, () => {
      handled.current = focusToken
    })
  }, [focusToken, focusNode, focusTarget, nodeId])

  if (!node) {
    return (
      <aside ref={panel} aria-label={t('builderInspector.panel')} className={PANEL}>
        <ReadOnlyFields readOnly={readOnly}>
          {document.kind === 'popup' ? (
            <PopupSettingsPanel settings={readPopupSettings(content.popup)} document={document} problems={serverProblems} bangla={locales.includes('bn')} onCommand={onCommand} />
          ) : (
            <PageSettings document={document} content={content} locales={locales} onCommand={onCommand} errors={serverProblems} theme={theme} />
          )}
        </ReadOnlyFields>
      </aside>
    )
  }

  const bangla = locales.includes('bn')
  const icons = registryIcons(registry)
  const context = elementContext({ kind: document.kind ?? 'page', key: document.key ?? '' })
  const template = documentTemplate({ kind: document.kind ?? 'page', key: document.key })
  const problems = validateNode(node, { icons, context, template })
  const errors = errorMap(node, problems, serverProblems)
  const advancedErrors = Object.keys(errors).some(isAdvancedKey)
  // B21: in Easy mode the Advanced tab shows only while it has problems to fix.
  const hasAdvanced = node.type !== 'column' && (!easy || advancedErrors)
  const activeTab: Tab = hasAdvanced || tab !== 'advanced' ? tab : 'content'
  const contentErrors = Object.keys(errors).some((k) => !isAdvancedKey(k))
  const label = nodeLabel(t, node, registry)
  // U3: the item's own name, and its lock (or the one of the item it is in).
  const own = ownName(node)
  const lock = lockOf(content, node.id)
  const locked = lock !== null
  const holder = lock !== null && lock !== node.id ? findNode(content, lock)?.node : undefined
  // Columns show their own "Select the section" button in the Content tab.
  const parent = node.type === 'section' || node.type === 'column' ? null : findParent(content, node.id)
  const otherProblems = serverProblems.filter((p) => !isInlineProblem(node, p, bangla))
  // The Content tab's Effects group: the card hover (B18) and the slow zoom (B19), not in Easy mode.
  const app = isAppDocument({ kind: document.kind ?? 'page' })
  const cardHover = !app && (!easy || !!errors.card_hover) && CARD_HOVER_ELEMENTS.has(node.type)
  const kenBurns = !app && (!easy || !!errors.ken_burns || !!errors.ken_burns_direction) && KEN_BURNS_TYPES.has(node.type)

  return (
    <aside ref={panel} aria-label={t('builderInspector.panel')} className={PANEL}>
      <PanelHeader
        icon={<NodeIcon type={node.type} />}
        title={own ? `${own} · ${label}` : label}
        actions={
          <>
            <Button ref={searchButton} type="button" variant="ghost" size="icon-sm" aria-label={t('builderInspector.find.open')} title={t('builderInspector.find.open')} aria-expanded={search} onClick={() => (search ? closeSearch() : setFinding(node.id))}>
              <SearchIcon />
            </Button>
            {!locked && <TryLayoutButton node={node} />}
            {parent && (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={t(parent.type === 'section' ? 'builderInspector.selectParent.section' : parent.type === 'column' ? 'builderInspector.selectParent.column' : 'builderInspector.selectParent.innerRow')}
                title={t(parent.type === 'section' ? 'builderInspector.selectParent.sectionTitle' : parent.type === 'column' ? 'builderInspector.selectParent.columnTitle' : 'builderInspector.selectParent.innerRowTitle')}
                onClick={() => onCommand({ type: 'select', nodeId: parent.id })}
              >
                <ArrowUpLeftIcon />
              </Button>
            )}
          </>
        }
      />

      {lock !== null && (
        <LockNotice text={holder ? t('builderInspector.lock.inside', { name: ownName(holder) ?? nodeLabel(t, holder, registry) }) : t('builderInspector.lock.self')} locks={[lock]} readOnly={readOnly} onCommand={onCommand} />
      )}
      {serverProblems.length > 0 && (
        <div role="alert" className="mx-3 mt-3 flex gap-2 rounded-lg border border-destructive/50 bg-destructive/5 p-3 text-sm">
          <CircleAlertIcon className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
          <div className="min-w-0">
            <p className="font-medium">
              {t('builderInspector.problems.cantSave', { count: serverProblems.length })}
              {otherProblems.length < serverProblems.length ? t('builderInspector.problems.highlighted') : ''}{t('builderInspector.page.fullStop')}
            </p>
            {otherProblems.length > 0 && (
              <ul className="mt-1 list-disc pl-4">
                {otherProblems.map((p, i) => <li key={`${p.path}-${i}`}>{p.message}</li>)}
              </ul>
            )}
          </div>
        </div>
      )}

      {search && <SettingSearchBox root={tabs} onPick={goTo} onClose={closeSearch} />}
      {/* While a setting is looked for, every tab is drawn (not shown) with its groups open: that is what is searched. */}
      <AllGroupsOpen value={search}>
      <Tabs ref={tabs} hidden={search} value={activeTab} onValueChange={(v) => setTab(v as Tab)} className="gap-0 px-3 pt-2 pb-6">
        {/* B23b: the line variant (inactive text on the panel, not on grey: AA contrast). */}
        <TabsList variant="line" className="w-full border-b">
          <TabsTrigger value="content">
            {t('builderInspector.tab.content')}{contentErrors && <span className="size-1.5 rounded-full bg-destructive" aria-label={t('builderInspector.tab.hasProblems')} />}
          </TabsTrigger>
          <TabsTrigger value="style">{t('builderInspector.tab.style')}</TabsTrigger>
          {hasAdvanced && (
            <TabsTrigger value="advanced">
              {t('builderInspector.tab.advanced')}{advancedErrors && <span className="size-1.5 rounded-full bg-destructive" aria-label={t('builderInspector.tab.hasProblems')} />}
            </TabsTrigger>
          )}
        </TabsList>
        <TabsContent value="content" className="pt-3" data-setting-tab="content" forceMount={search || undefined}>
          <ReadOnlyFields readOnly={readOnly} locked={locked}>
          {!app && <AiWriterBar key={node.id} node={node} documentId={document.id} bangla={bangla} onChange={onChange} labelOf={(type) => nodeLabel(t, { type } as BuilderNode, registry)} />}
          <LocaleContentForm
            node={node}
            onChange={onChange}
            onCommand={onCommand}
            errors={errors}
            bangla={bangla}
            content={content}
            documentId={document.id}
            b4={{ context, theme, icons, canCustomHtml, enums: registry.enums, limits: registry.limits, template }}
          />
          {(cardHover || kenBurns) && (
            <FormGroups className="mt-4">
              <FormGroup part="effects" errors={errors} errorKeys={['card_hover', 'ken_burns', 'ken_burns_direction']}>
                {cardHover && <CardHoverPicker node={node} onChange={onChange} error={errors.card_hover} />}
                {kenBurns && <KenBurnsPicker node={node} onChange={onChange} error={errors.ken_burns ?? errors.ken_burns_direction} />}
              </FormGroup>
            </FormGroups>
          )}
          </ReadOnlyFields>
        </TabsContent>
        <TabsContent value="style" className="pt-3" data-setting-tab="style" forceMount={search || undefined}>
          <ReadOnlyFields readOnly={readOnly} locked={locked}>
            <StyleTab node={node} device={device} onChange={onChange} onCommand={onCommand} theme={theme} />
          </ReadOnlyFields>
        </TabsContent>
        {hasAdvanced && (
          <TabsContent value="advanced" className="pt-3" data-setting-tab="advanced" forceMount={search || undefined}>
            <ReadOnlyFields readOnly={readOnly} locked={locked}>
            <AdvancedTab
              key={node.id}
              node={node as Section | Element}
              onChange={onChange as (next: Section | Element, opts?: InspectorChangeOptions) => void}
              errors={errors}
              takenAnchors={node.type === 'section' ? otherAnchors(content, node.id) : undefined}
            />
            </ReadOnlyFields>
          </TabsContent>
        )}
      </Tabs>
      </AllGroupsOpen>
      <MoreOptionsLink className="mx-3 mb-4 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground" />
    </aside>
  )
}
