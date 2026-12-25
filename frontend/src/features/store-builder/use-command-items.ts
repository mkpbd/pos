import { useMemo } from 'react'
import { coreInsertRefusal } from './store-page-core'
import { useNavigate } from 'react-router'
import { useAppDesignsQuery } from '@/features/app-designs/api'
import { canOpenDesign, useDesignRows } from '@/features/app-designs/design-rows'
import { useDesignPage } from '@/features/app-designs/use-design-page'
import { useAuth } from '@/features/auth/use-auth'
import { translate, useT } from '@/i18n/use-i18n'
import { APP_PART_TYPE } from '@/storefront/builder/app/app-parts'
import { useDocumentsQuery, type DocumentSummary } from './api'
import { partTiles } from './app-parts-edit'
import { ELEMENT_HINTS } from './catalogue'
import { ACTION_WORDS, elementWords } from './command-words'
import type { CommandItem } from './command-model'
import { autoName, customHtmlDenied, nodeName, useCommands, useEditorUi } from './commands'
import { allowedIn, kindInfo } from './document-kind'
import { useGlobalsQuery } from './global-api'
import { ownName } from './item-marks'
import { flattenLayers } from './layers'
import { viewOf } from './inspector/style-model'
import { useEditor, useEditorStoreApi } from './store'
import { usableIn } from './templates/model'
import { useTemplatesQuery } from './templates/api'
import type { TemplateInserter } from './templates/use-insert-template'

/*
 * B12: everything the command box can find, built while it is open: the editor's actions, the
 * elements of this document's context, its section templates, the nodes of the page (Go to) and
 * the other builder documents (Open page); on an admin page the other admin pages (U4).
 */

export type CommandActions = {
  publish: (() => void) | null
  submit: (() => void) | null
  preview: (() => void) | null
  check: () => void
  history: () => void
  /** The store's colours & fonts (null: a document without them). */
  styles: (() => void) | null
  shortcuts: () => void
  /** B18: the Motion themes dialog (absent: not offered). */
  motion?: (() => void) | null
  /** B21: the guided tour, Easy mode on / off and "Reset tips" (absent: not offered). */
  tour?: (() => void) | null
  easy?: { on: boolean; set: (on: boolean) => void } | null
  resetTips?: (() => void) | null
}

export function documentHint(doc: Pick<DocumentSummary, 'kind' | 'key' | 'path' | 'target'>): string {
  if (doc.kind === 'page') return doc.key.startsWith('template:') ? translate('builderEditor.cmd.doc.storePage') : doc.path ? translate('builderEditor.cmd.doc.pageAt', { path: doc.path }) : translate('builderEditor.cmd.doc.page')
  if (doc.kind === 'popup') return translate('builderEditor.cmd.doc.popup')
  if (doc.kind === 'global') return translate('builderEditor.type.global')
  return kindInfo({ kind: doc.kind, key: doc.key, target: doc.target ?? null }).noun.replace(/^./, (c) => c.toUpperCase())
}

export function useCommandItems(open: boolean, actions: CommandActions, inserter: TemplateInserter | null): CommandItem[] {
  const t = useT()
  const store = useEditorStoreApi()
  const commands = useCommands()
  const { registry, context = 'page', template = null, canCustomHtml = true, globals, appPage = null } = useEditorUi()
  const navigate = useNavigate()
  const content = useEditor((s) => s.content)
  const documentId = useEditor((s) => s.document.id)
  const documentTitle = useEditor((s) => s.document.title)
  const device = useEditor(viewOf)
  const canUndo = useEditor((s) => s.history.past.length > 0)
  const canRedo = useEditor((s) => s.history.future.length > 0)
  // U1: an application page's design has nothing to do with the store's documents.
  const ofStore = context !== 'app'
  const documents = useDocumentsQuery(ofStore)
  const globalsList = useGlobalsQuery(open && ofStore)
  const templates = useTemplatesQuery(context, open && inserter !== null)
  const appPages = useDesignRows(useAppDesignsQuery(open && !ofStore).data)
  const { mutate: designPage } = useDesignPage()
  const organization = useAuth().organization?.id ?? ''

  return useMemo(() => {
    if (!open) return []
    const items: CommandItem[] = []
    const action = (id: string, label: string, run: () => void, extra: Partial<CommandItem> = {}) => items.push({ id: `action:${id}`, group: 'action', label, run, words: ACTION_WORDS[id] ?? '', ...extra })

    if (actions.publish) action('publish', t('builderEditor.cmd.publish'), actions.publish, { hint: t(context === 'app' ? 'appDesigns.publishHint' : 'builderEditor.cmd.publishHint') })
    if (actions.submit) action('publish', t('builderEditor.cmd.submit'), actions.submit, { hint: t('builderEditor.cmd.submitHint') })
    if (actions.preview) action('preview', t('builderEditor.cmd.preview'), actions.preview, { hint: t('builderEditor.cmd.previewHint') })
    action('check', t('builderEditor.cmd.check'), actions.check, { hint: t('builderEditor.cmd.checkHint') })
    action('history', t('builderEditor.cmd.history'), actions.history, { hint: t('builderEditor.cmd.historyHint') })
    action('save-copy', t('builderEditor.cmd.saveCopy'), actions.history, { hint: t('builderEditor.cmd.saveCopyHint'), words: ACTION_WORDS['save-copy'] })
    if (actions.styles) action('styles', t('builderEditor.cmd.styles'), actions.styles, { hint: t('builderEditor.cmd.stylesHint') })
    if (actions.motion) action('motion', t('builderEditor.cmd.motion'), actions.motion, { hint: t('builderEditor.cmd.motionHint') })
    for (const value of ['desktop', 'laptop', 'tablet', 'mobile'] as const) {
      if (value !== device) items.push({ id: `action:device-${value}`, group: 'action', label: t(`builderEditor.cmd.device.${value}`), words: ACTION_WORDS.device, run: () => store.getState().setDevice(value) })
    }
    action('undo', t('builderEditor.cmd.undo'), () => store.getState().undo(), { disabled: canUndo ? null : t('builderEditor.cmd.undoNone') })
    action('redo', t('builderEditor.cmd.redo'), () => store.getState().redo(), { disabled: canRedo ? null : t('builderEditor.cmd.redoNone') })
    action('shortcuts', t('builderEditor.cmd.shortcuts'), actions.shortcuts)
    if (actions.tour) action('tour', t('builderEditor.cmd.tour'), actions.tour, { hint: t('builderEditor.cmd.tourHint'), words: 'guide help start tutorial walkthrough how' })
    const easy = actions.easy
    if (easy) {
      action('easy', easy.on ? t('builderEditor.cmd.easyOff') : t('builderEditor.cmd.easyOn'), () => easy.set(!easy.on), {
        hint: easy.on ? t('builderEditor.cmd.easyOffHint') : t('builderEditor.cmd.easyOnHint'),
        words: 'simple beginner basic advanced full more options fewer controls',
      })
    }
    if (actions.resetTips) action('reset-tips', t('builderEditor.cmd.resetTips'), actions.resetTips, { hint: t('builderEditor.cmd.resetTipsHint'), words: 'hints help' })

    for (const meta of registry.types) {
      if (meta.type === APP_PART_TYPE || !allowedIn(meta, context, template)) continue
      items.push({
        id: `add:${meta.type}`,
        group: 'add',
        label: meta.label,
        hint: ELEMENT_HINTS[meta.type],
        words: elementWords(meta.type),
        disabled: meta.type === 'custom_html' && !canCustomHtml ? customHtmlDenied() : coreInsertRefusal(content, meta.type, template),
        run: () => void commands.insert(meta.type),
      })
    }

    // U1: the page's own parts that are not on it; the others are under "Go to".
    for (const part of partTiles(content, appPage)) {
      if (part.placed === null) items.push({ id: `add:part:${part.id}`, group: 'add', label: part.label, hint: t('appDesigns.add.parts'), run: () => void commands.insert(APP_PART_TYPE, undefined, undefined, part.id) })
    }

    if (inserter) {
      for (const template of usableIn(templates.data ?? [], context)) {
        if (template.scope !== 'section') continue
        items.push({ id: `template:${template.id}`, group: 'template', label: template.name, hint: template.description ?? undefined, words: template.category ?? '', run: () => void inserter.insert({ id: template.id, name: template.name }) })
      }
    }

    for (const row of flattenLayers(content)) {
      if (row.kind === 'column') continue
      const id = row.node.id
      items.push({
        id: `goto:${id}`,
        group: 'goto',
        label: nodeName(row.node, registry, globals),
        // U3: an item with a name of its own is found by what it is too.
        ...(ownName(row.node) ? { hint: autoName(row.node, registry, globals) } : {}),
        run: () => {
          store.getState().select(id)
          commands.reveal(id)
        },
      })
    }

    const back = { state: { back: { id: documentId, title: documentTitle } } }
    const seen = new Set<string>()
    for (const doc of [...(documents.data ?? []), ...(globalsList.data ?? [])]) {
      if (doc.id === documentId || doc.kind === 'theme' || seen.has(doc.id)) continue
      seen.add(doc.id)
      items.push({ id: `page:${doc.id}`, group: 'page', label: doc.title, hint: documentHint(doc), words: doc.key, run: () => void navigate(`/storefront/builder/${doc.id}`, back) })
    }
    if (!ofStore) {
      for (const row of appPages) {
        const { entry, page, name } = row
        if (page.id === appPage?.id) continue
        items.push({
          id: `page:${page.id}`,
          group: 'page',
          label: name,
          hint: t(page.group),
          words: `${entry.title} ${page.route}`,
          disabled: canOpenDesign(row, organization) ? null : t('appDesigns.pick.needsRecord'),
          run: () => designPage(page.id),
        })
      }
    }
    return items
  }, [t, open, actions, inserter, registry, context, template, canCustomHtml, globals, appPage, content, documentId, documentTitle, device, canUndo, canRedo, documents.data, globalsList.data, templates.data, ofStore, appPages, designPage, organization, store, commands, navigate])
}
