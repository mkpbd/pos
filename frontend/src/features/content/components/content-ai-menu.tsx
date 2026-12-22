import { useId, useRef, useState } from 'react'
import { useEditorState, type Editor } from '@tiptap/react'
import { Loader2Icon, SparklesIcon, WandSparklesIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { htmlLines } from '@/features/online-catalog/ai-writer'
import { useT } from '@/i18n/use-i18n'
import {
  CONTENT_AI_BRIEF_MAX,
  CONTENT_AI_LENGTHS,
  CONTENT_AI_TONES,
  describeContentAiError,
  useContentAiMutation,
  type ContentAiLanguage,
  type ContentAiLength,
  type ContentAiTone,
} from '../ai'

type Mode = 'write' | 'improve'

function Choice<V extends string>({ name, legend, value, onChange, options }: {
  name: string
  legend: string
  value: V
  onChange: (value: V) => void
  options: readonly { value: V; label: string }[]
}) {
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="mb-1 text-sm font-medium">{legend}</legend>
      <div className="flex flex-wrap gap-x-5 gap-y-2">
        {options.map((o) => (
          <label key={o.value} className="flex min-h-6 items-center gap-2 text-sm">
            <input type="radio" name={name} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} className="size-4 accent-primary" />
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  )
}

/**
 * CE3: "AI" in the editor's toolbar: write a new text from the page title and a few words, or
 * improve the wording of the text there (pictures, buttons and boxes stay). The answer is shown
 * first; nothing changes in the editor until "Use this text", and Undo brings the old text back.
 */
export function ContentAiMenu({ editor, disabled, title, language }: { editor: Editor; disabled: boolean; title: string; language: ContentAiLanguage }) {
  const t = useT()
  const [mode, setMode] = useState<Mode | null>(null)
  const empty = useEditorState({ editor, selector: ({ editor: e }) => e.isEmpty })

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="ghost" size="sm" disabled={disabled} onMouseDown={(e) => e.preventDefault()}>
            <SparklesIcon data-icon="inline-start" /> {t('content.ai.menu')}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuItem onSelect={() => setMode('write')}><SparklesIcon /> {t('content.ai.write')}</DropdownMenuItem>
          <DropdownMenuItem disabled={empty} onSelect={() => setMode('improve')}><WandSparklesIcon /> {t('content.ai.improve')}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {mode && <AiDialog key={mode} mode={mode} editor={editor} title={title} language={language} empty={empty} onClose={() => setMode(null)} />}
    </>
  )
}

function AiDialog({ mode, editor, title, language, empty, onClose }: {
  mode: Mode
  editor: Editor
  title: string
  language: ContentAiLanguage
  empty: boolean
  onClose: () => void
}) {
  const t = useT()
  const ids = useId()
  const [brief, setBrief] = useState('')
  const [tone, setTone] = useState<ContentAiTone>('friendly')
  const [length, setLength] = useState<ContentAiLength>('medium')
  const [result, setResult] = useState<string | null>(null)
  const ask = useContentAiMutation()
  const abort = useRef<AbortController | null>(null)

  const run = () => {
    abort.current?.abort()
    const controller = new AbortController()
    abort.current = controller
    setResult(null)
    const input =
      mode === 'write'
        ? { task: 'write' as const, language, tone, length, ...(title.trim() ? { title: title.trim() } : {}), ...(brief.trim() ? { brief: brief.trim() } : {}) }
        : { task: 'improve' as const, language, tone, html: editor.getHTML() }
    ask.mutate({ input, signal: controller.signal }, { onSuccess: (answer) => setResult(answer.html ?? '') })
  }
  const close = () => {
    abort.current?.abort()
    onClose()
  }
  const use = (how: 'replace' | 'append') => {
    if (!result) return
    if (how === 'append') editor.commands.insertContentAt(editor.state.doc.content.size, result)
    else editor.commands.setContent(result, { emitUpdate: true })
    close()
  }

  const error = ask.isError ? describeContentAiError(ask.error) : null
  const lines = result ? htmlLines(result) : []
  const canRun = mode === 'improve' || title.trim() !== '' || brief.trim() !== ''

  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-2xl" data-testid="content-ai-dialog" onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{mode === 'write' ? t('content.ai.writeTitle') : t('content.ai.improveTitle')}</DialogTitle>
          <DialogDescription>{mode === 'write' ? t('content.ai.writeHint') : t('content.ai.improveHint')}</DialogDescription>
        </DialogHeader>

        {result === null ? (
          <div className="flex flex-col gap-4">
            {mode === 'write' && (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${ids}-brief`}>{t('content.ai.brief')}</Label>
                <Textarea
                  id={`${ids}-brief`}
                  rows={4}
                  maxLength={CONTENT_AI_BRIEF_MAX}
                  value={brief}
                  onChange={(e) => setBrief(e.target.value)}
                  placeholder={t('content.ai.briefPlaceholder')}
                  aria-describedby={`${ids}-brief-hint`}
                />
                <p id={`${ids}-brief-hint`} className="text-xs text-muted-foreground">
                  {title.trim() ? t('content.ai.briefHintTitle', { title: title.trim() }) : t('content.ai.briefHint')}
                </p>
              </div>
            )}
            <Choice name={`${ids}-tone`} legend={t('content.ai.tone')} value={tone} onChange={setTone} options={CONTENT_AI_TONES.map((value) => ({ value, label: t(`onlineCatalog.ai.tone.${value}`) }))} />
            {mode === 'write' && (
              <Choice name={`${ids}-length`} legend={t('content.ai.length')} value={length} onChange={setLength} options={CONTENT_AI_LENGTHS.map((value) => ({ value, label: t(`onlineCatalog.ai.length.${value}`) }))} />
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <p className="text-sm font-medium">{t('content.ai.result')}</p>
            <div className="max-h-80 overflow-y-auto rounded-md border bg-muted/30 p-3 text-sm" lang={language} data-testid="content-ai-result">
              {lines.map((line, i) => (
                <p key={i} className="mb-1.5 last:mb-0">{line}</p>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">{t('content.ai.undoHint')}</p>
          </div>
        )}

        {error && (
          <div role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm">
            <p className="font-medium text-destructive">{error.title}</p>
            <p>{error.message}</p>
          </div>
        )}

        <DialogFooter className="flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={close}>{t('common.cancel')}</Button>
          {result === null ? (
            <Button type="button" onClick={run} disabled={ask.isPending || !canRun || error?.final}>
              {ask.isPending ? <Loader2Icon data-icon="inline-start" className="animate-spin" /> : <SparklesIcon data-icon="inline-start" />}
              {ask.isPending ? t('content.ai.working') : mode === 'write' ? t('content.ai.writeAction') : t('content.ai.improveAction')}
            </Button>
          ) : (
            <>
              <Button type="button" variant="outline" onClick={run} disabled={ask.isPending}>{t('content.ai.again')}</Button>
              {mode === 'write' && !empty && (
                <Button type="button" variant="outline" onClick={() => use('append')} disabled={!result}>{t('content.ai.append')}</Button>
              )}
              <Button type="button" onClick={() => use('replace')} disabled={!result}>
                {mode === 'write' && !empty ? t('content.ai.replace') : t('content.ai.use')}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
