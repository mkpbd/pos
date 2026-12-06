import { useContext, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { FormField } from '@/components/common/form-field'
import { Input } from '@/components/ui/input'
import { storefrontKeys, useBannersQuery, type Banner, type BannerInput } from '@/features/storefront/api'
import type { BannerSave } from '@/features/storefront/components/banner-form'
import { bnLabel } from '@/features/translations/translations'
import { errorMessage } from '@/i18n/api-errors'
import { translate, useT } from '@/i18n/use-i18n'
import { editPageBanner } from '../api'
import { EditorStoreContext } from '../store'
import type { InspectorCommand } from './types'

/*
 * B24c: the headline and button text of each banner a hero slider / banner grid shows, saved to the
 * banner (copy-on-write, see editPageBanner) when the field is left. B24d: shared with the phone
 * quick editor (moved out of wrapped-form.tsx so that one does not pull in the section forms);
 * `extra` adds a banner's own row there (its picture).
 */

/**
 * The banner chooser's Edit saves through the builder (copy-on-write, see editPageBanner) and
 * tells the editor what happened.
 */
// oxlint-disable-next-line react/only-export-components -- a save function the banner forms share.
export function pageBannerSave(documentId: string, onCommand: (cmd: InspectorCommand) => void): BannerSave {
  return async (id, input) => {
    const result = await editPageBanner(documentId, id, input)
    onCommand({ type: 'banner-edited', bannerId: id, replaced: result.replaced })
    return { banner: result.banner, message: translate(result.replaced ? 'builderInspector.wrapped.bannerCopied' : 'builderInspector.wrapped.bannerUpdated') }
  }
}

const noSubscribe = () => () => undefined

/**
 * The headline and button text of each banner the element shows. In Bangla edit mode (the canvas's
 * "Edit in: বাংলা") these are the banners' Bangla texts.
 */
export function BannerTexts({ ids, bangla, save, extra, inputClassName }: { ids: string[]; bangla: boolean; save: BannerSave; extra?: (banner: Banner) => ReactNode; inputClassName?: string }) {
  const t = useT()
  const banners = useBannersQuery()
  const store = useContext(EditorStoreContext)
  const editLocale = useSyncExternalStore(store?.subscribe ?? noSubscribe, () => store?.getState().editLocale ?? 'en')
  const inBangla = bangla && editLocale === 'bn'
  const byId = new Map((banners.data ?? []).map((b) => [b.id, b]))
  const shown = ids.map((id) => byId.get(id)).filter((b): b is Banner => b !== undefined)
  if (shown.length === 0) return null
  return (
    <fieldset className="flex min-w-0 flex-col gap-3 rounded-md border p-3" data-testid="banner-texts">
      <legend className="px-1 text-sm font-medium">{t('builderInspector.wrapped.texts')}</legend>
      <p className="text-xs text-muted-foreground">{inBangla ? t('builderInspector.wrapped.textsHelpBn') : t('builderInspector.wrapped.textsHelp')}</p>
      {shown.map((banner, i) => (
        <BannerTextFields key={`${banner.id}:${inBangla ? 'bn' : 'base'}`} banner={banner} n={i + 1} inBangla={inBangla} save={save} extra={extra?.(banner)} inputClassName={inputClassName} />
      ))}
    </fieldset>
  )
}

type BannerText = 'title' | 'button_label'

function BannerTextFields({ banner, n, inBangla, save, extra, inputClassName }: { banner: Banner; n: number; inBangla: boolean; save: BannerSave; extra?: ReactNode; inputClassName?: string }) {
  const t = useT()
  const queryClient = useQueryClient()
  const read = (field: BannerText) => (inBangla ? (banner.translations?.bn?.[field] ?? '') : (banner[field] ?? ''))
  const [values, setValues] = useState<Record<BannerText, string>>(() => ({ title: read('title'), button_label: read('button_label') }))
  const [saving, setSaving] = useState(false)
  const commit = async (field: BannerText) => {
    const before = read(field)
    const next = values[field].trim()
    if (next === before.trim() || saving) return
    const input: Partial<BannerInput> = inBangla ? { translations: { bn: { [field]: next } } } : { [field]: next === '' ? null : next }
    setSaving(true)
    try {
      const result = await save(banner.id, input)
      void queryClient.invalidateQueries({ queryKey: storefrontKeys.banners })
      toast.success(result.message)
    } catch (error) {
      setValues((v) => ({ ...v, [field]: before }))
      toast.error(errorMessage(error))
    } finally {
      setSaving(false)
    }
  }
  const field = (name: BannerText, label: string, max: number) => (
    <FormField label={inBangla ? bnLabel(label) : label}>
      <Input
        maxLength={max}
        lang={inBangla ? 'bn' : undefined}
        className={inputClassName}
        value={values[name]}
        onChange={(e) => setValues((v) => ({ ...v, [name]: e.target.value }))}
        onBlur={() => void commit(name)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
        }}
      />
    </FormField>
  )
  return (
    <div className="flex flex-col gap-2" data-banner-id={banner.id}>
      <p className="truncate text-xs font-medium text-muted-foreground">{`${n}. ${banner.name}`}</p>
      {field('title', t('storeAdmin.banner.headline'), 120)}
      {/* A button needs a link: its text is offered when the banner has one. */}
      {banner.link_url && field('button_label', t('storeAdmin.form.buttonLabel'), 40)}
      {extra}
    </div>
  )
}
