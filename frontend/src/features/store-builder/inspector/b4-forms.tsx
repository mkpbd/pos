/*
 * Content tab forms of the B4 elements (contract §2): video, icon, countdown, discount, call to
 * action, search box, promoted product, newsletter form, FAQ list, contact form, custom HTML and
 * the header / footer parts (logo, menu, account, wishlist, cart, language switch, announcement,
 * social and payment icons, contact details, copyright). Texts marked ✱ in the contract have a
 * Bangla field when Bangla is enabled.
 */

import { lazy, Suspense, useState } from 'react'
import { CircleAlertIcon, ListTreeIcon, LockIcon, PlayCircleIcon, PlusIcon } from 'lucide-react'
import { FormField } from '@/components/common/form-field'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useCan } from '@/features/auth/use-auth'
import type { TranslationField } from '@/features/translations/translations'
import type { AdminTranslate } from '@/i18n/types'
import { useT } from '@/i18n/use-i18n'
import { rich } from '@/lib/i18n/rich'
import { ICON_NAMES } from '@/storefront/builder/icons'
import type {
  AccountLinkElement,
  CartIconElement,
  ContactBlockElement,
  ContactFormElement,
  CopyrightElement,
  CountdownElement,
  CtaElement,
  CustomHtmlElement,
  DiscountElement,
  DocumentContext,
  Element,
  FaqListElement,
  IconElement,
  LanguageSwitchElement,
  LogoElement,
  MenuElement,
  NewsletterFormElement,
  PaymentIconsElement,
  PromoCardElement,
  SearchBoxElement,
  SocialIconsElement,
  VideoElement,
  WishlistLinkElement,
} from '@/storefront/builder/types'
import { parseVideoUrl } from '@/storefront/builder/validate'
import { ColorControl } from '../controls'
import type { FormProps } from './content-forms'
import type { InspectorCommand } from './types'
import { FieldError, LinkField, NodeBangla } from './fields'
import { TextEffectForm } from './b18-text-effect-form'
import { textEffectBanglaFields } from './b18-text-effect'
import { counter } from './format-text'
import { ChoiceField, CouponPreview, IconPicker, ManageLink, MenuPicker, OptionalPixelField, PixelField, PromotionPicker, SingleProductPicker, TextField, ToggleField, ZonedDateTimeField } from './pickers'
import { B4_BOUNDS, B4_TEXT_LIMITS } from './validate'
import { FormGroup, FormGroups } from './inspector-group'

export type B4FormProps<N> = FormProps<N> & {
  /** Where the document shows (menus offer different sub-item styles in the header and footer). */
  context: DocumentContext
  theme?: { colors?: Record<string, string>; palette?: readonly { name: string; hex: string }[] }
  /** Icon names the server accepts (GET /elements `enums.icons`). */
  icons?: readonly string[]
  /** The user may add or change custom HTML (`storefront.custom_html`). */
  canCustomHtml?: boolean
  /** MB: editor commands (the Menu element says when its menu's items were saved). */
  onCommand?: (cmd: InspectorCommand) => void
}

type AnyB4 = Element & { props: Record<string, unknown> }

function patch<N extends AnyB4>(node: N, onChange: FormProps<N>['onChange'], values: Partial<N['props']>, key?: string) {
  onChange({ ...node, props: { ...node.props, ...values } }, key ? { coalesceKey: `${node.id}:${key}` } : undefined)
}

const limit = (type: string, field: string) => B4_TEXT_LIMITS[type]?.[field] ?? 255

/** The Bangla fields of a node (translatable props of the type, with labels). */
function Bangla<N extends AnyB4>({ node, onChange, errors, bangla, fields }: FormProps<N> & { fields: (Omit<TranslationField, 'max'> & { max?: number })[] }) {
  if (!bangla) return null
  return (
    <NodeBangla
      fields={fields.map((f) => ({ ...f, max: f.max ?? limit(node.type, f.name) }))}
      translations={node.translations}
      errors={errors}
      onChange={(translations) => onChange({ ...node, translations }, { coalesceKey: `${node.id}:bn` })}
    />
  )
}

const alignOptions = (t: AdminTranslate) =>
  [
    { value: 'left', label: t('builderForms.common.align.left') },
    { value: 'center', label: t('builderForms.common.align.center') },
    { value: 'right', label: t('builderForms.common.align.right') },
  ] as const

const layoutOptions = (t: AdminTranslate) =>
  [
    { value: 'stacked', label: t('builderForms.b4.layout.stacked') },
    { value: 'inline', label: t('builderForms.b4.layout.inline') },
  ] as const

/* ----------------------------------------------------------------------------------------------
 * Video
 * -------------------------------------------------------------------------------------------- */

const PROVIDER_NAMES = { youtube: 'YouTube', vimeo: 'Vimeo' } as const

export function VideoForm(props: B4FormProps<VideoElement>) {
  const t = useT()
  const { node, onChange, errors } = props
  const p = node.props
  const detected = parseVideoUrl(p.url.trim())
  const setUrl = (url: string) => {
    const parsed = parseVideoUrl(url.trim())
    // Normalize stores the provider and id from the URL; mirror it so the canvas plays the right video.
    patch(node, onChange, parsed ? { url, provider: parsed.provider, video_id: parsed.video_id } : { url, video_id: '' }, 'url')
  }
  return (
    <div className="flex flex-col gap-4">
      <FormField
        label={t('builderForms.b4.video.link')}
        error={errors.url}
        hint={detected ? undefined : t('builderForms.b4.video.linkHint')}
      >
        <Input inputMode="url" spellCheck={false} maxLength={B4_BOUNDS.videoUrl} placeholder="https://www.youtube.com/watch?v=…" value={p.url} onChange={(e) => setUrl(e.target.value)} />
      </FormField>
      {detected && !errors.url && (
        <p className="flex items-center gap-1.5 text-sm text-success-soft-foreground" role="status" data-testid="video-detected">
          <PlayCircleIcon className="size-4" aria-hidden /> {t('builderForms.b4.video.found', { provider: PROVIDER_NAMES[detected.provider], id: detected.video_id })}
        </p>
      )}
      <TextField label={t('builderForms.b4.video.title')} hint={t('builderForms.b4.video.titleHint')} value={p.title} max={limit('video', 'title')} error={errors.title} onChange={(title) => patch(node, onChange, { title }, 'title')} />
      <ChoiceField
        label={t('builderForms.common.shape')}
        value={p.aspect}
        error={errors.aspect}
        options={[
          { value: '16:9', label: t('builderForms.b4.video.aspect.wide') },
          { value: '4:3', label: t('builderForms.b4.video.aspect.classic') },
          { value: '1:1', label: t('builderForms.b4.video.aspect.square') },
          { value: '9:16', label: t('builderForms.b4.video.aspect.tall') },
        ]}
        onChange={(aspect) => patch(node, onChange, { aspect })}
      />
      <ToggleField label={t('builderForms.b4.video.muted')} hint={t('builderForms.b4.video.mutedHint')} checked={p.autoplay} onChange={(autoplay) => patch(node, onChange, { autoplay })} />
      <PixelField label={t('builderForms.b4.video.start')} value={p.start} min={B4_BOUNDS.videoStart.min} max={B4_BOUNDS.videoStart.max} error={errors.start} hint={t('builderForms.b4.video.startHint')} onChange={(start) => patch(node, onChange, { start }, 'start')} />
      <p className="text-sm text-muted-foreground">{t('builderForms.b4.video.privacy')}</p>
      <Bangla {...props} fields={[{ name: 'title', label: t('builderForms.b4.video.title'), base: p.title }]} />
    </div>
  )
}

/* ----------------------------------------------------------------------------------------------
 * Icon
 * -------------------------------------------------------------------------------------------- */

export function IconForm(props: B4FormProps<IconElement>) {
  const t = useT()
  const { node, onChange, errors, theme, icons = ICON_NAMES } = props
  const p = node.props
  return (
    <FormGroups>
      <FormGroup part="content" errors={errors} errorKeys={['color', 'label', 'name', 'size']}>
        <IconPicker value={p.name} icons={icons} error={errors.name} onChange={(name) => patch(node, onChange, { name })} />
        <PixelField label={t('builderForms.common.size')} value={p.size} min={B4_BOUNDS.iconSize.min} max={B4_BOUNDS.iconSize.max} error={errors.size} onChange={(size) => patch(node, onChange, { size }, 'size')} />
        <ColorControl label={t('builderForms.common.colour')} value={p.color} onChange={(color) => patch(node, onChange, { color }, 'color')} themeColors={theme?.colors} palette={theme?.palette} allowTokens allowClear placeholder={t('builderForms.common.sameAsText')} />
        <FieldError message={errors.color} />
        <TextField label={t('builderForms.b4.icon.label')} hint={t('builderForms.b4.icon.labelHint')} value={p.label} max={limit('icon', 'label')} error={errors.label} onChange={(label) => patch(node, onChange, { label }, 'label')} />
      </FormGroup>
      <FormGroup part="link" errors={errors} errorKeys={['link']}>
        <LinkField key={node.id} label={t('builderForms.common.link')} value={p.link?.url ?? null} error={errors.link} hint={t('builderForms.b4.icon.linkHint')} onChange={(url) => patch(node, onChange, { link: url === null ? null : { url } }, 'link')} />
      </FormGroup>
      <Bangla {...props} fields={[{ name: 'label', label: t('builderForms.b4.icon.label'), base: p.label }]} />
    </FormGroups>
  )
}

/* ----------------------------------------------------------------------------------------------
 * Countdown and discount
 * -------------------------------------------------------------------------------------------- */

export function CountdownForm(props: B4FormProps<CountdownElement>) {
  const t = useT()
  const { node, onChange, errors } = props
  const p = node.props
  return (
    <FormGroups>
      <FormGroup part="content" errors={errors} errorKeys={['ends_at', 'expired_text', 'promotion_id', 'source', 'title']}>
        <ChoiceField
          label={t('builderForms.b4.countdown.source')}
          value={p.source}
          error={errors.source}
          options={[
            { value: 'date', label: t('builderForms.b4.countdown.source.date') },
            { value: 'promotion', label: t('builderForms.b4.countdown.source.promotion') },
          ]}
          onChange={(source) => patch(node, onChange, { source })}
        />
        {p.source === 'date' ? (
          <ZonedDateTimeField label={t('builderForms.b4.countdown.endsAt')} value={p.ends_at} error={errors.ends_at} onChange={(ends_at) => patch(node, onChange, { ends_at }, 'ends_at')} />
        ) : (
          <PromotionPicker kind="countdown" label={t('builderForms.b4.countdown.sale')} value={p.promotion_id} error={errors.promotion_id} onChange={(promotion_id) => patch(node, onChange, { promotion_id })} />
        )}
        <TextField label={t('builderForms.common.title')} hint={t('builderForms.b4.countdown.titleHint')} value={p.title} max={limit('countdown', 'title')} error={errors.title} onChange={(title) => patch(node, onChange, { title }, 'title')} />
        <TextField label={t('builderForms.b4.countdown.expired')} hint={t('builderForms.b4.countdown.expiredHint')} value={p.expired_text} max={limit('countdown', 'expired_text')} error={errors.expired_text} onChange={(expired_text) => patch(node, onChange, { expired_text }, 'expired_text')} />
      </FormGroup>
      <FormGroup part="advanced" errors={errors} errorKeys={['style']}>
        <ChoiceField
          label={t('builderForms.common.look')}
          value={p.style}
          error={errors.style}
          options={[
            { value: 'boxes', label: t('builderForms.b4.countdown.style.boxes') },
            { value: 'inline', label: t('builderForms.b4.countdown.style.inline') },
          ]}
          onChange={(style) => patch(node, onChange, { style })}
        />
      </FormGroup>
      <Bangla
        {...props}
        fields={[
          { name: 'title', label: t('builderForms.common.title'), base: p.title },
          { name: 'expired_text', label: t('builderForms.b4.countdown.expired'), base: p.expired_text },
        ]}
      />
    </FormGroups>
  )
}

export function DiscountForm(props: B4FormProps<DiscountElement>) {
  const t = useT()
  const { node, onChange, errors } = props
  const p = node.props
  return (
    <FormGroups>
      <FormGroup part="content" errors={errors} errorKeys={['button_label', 'promotion_id', 'text', 'title']}>
        <PromotionPicker kind="discount" label={t('builderForms.b4.discount.promotion')} value={p.promotion_id} error={errors.promotion_id} onChange={(promotion_id) => patch(node, onChange, { promotion_id })} />
        <ToggleField label={t('builderForms.b4.discount.showCode')} hint={t('builderForms.b4.discount.showCodeHint')} checked={p.show_code} onChange={(show_code) => patch(node, onChange, { show_code })} />
        <CouponPreview promotionId={p.promotion_id} show={p.show_code} />
        <TextField label={t('builderForms.common.title')} hint={t('builderForms.b4.discount.titleHint')} value={p.title} max={limit('discount', 'title')} error={errors.title} onChange={(title) => patch(node, onChange, { title }, 'title')} />
        <TextField label={t('builderForms.common.text')} multiline value={p.text} max={limit('discount', 'text')} error={errors.text} onChange={(text) => patch(node, onChange, { text }, 'text')} />
        <TextField label={t('builderForms.common.buttonText')} hint={t('builderForms.b4.discount.buttonHint')} value={p.button_label} max={limit('discount', 'button_label')} error={errors.button_label} onChange={(button_label) => patch(node, onChange, { button_label }, 'button_label')} />
      </FormGroup>
      <FormGroup part="link" errors={errors} errorKeys={['link']}>
        <LinkField key={node.id} label={t('builderForms.b4.discount.buttonOpens')} value={p.link?.url ?? null} error={errors.link} onChange={(url) => patch(node, onChange, { link: url === null ? null : { url } }, 'link')} />
        <p className="text-sm text-muted-foreground">{t('builderForms.b4.discount.note')}</p>
      </FormGroup>
      <Bangla
        {...props}
        fields={[
          { name: 'title', label: t('builderForms.common.title'), base: p.title },
          { name: 'text', label: t('builderForms.common.text'), base: p.text, kind: 'textarea' },
          { name: 'button_label', label: t('builderForms.common.buttonText'), base: p.button_label },
        ]}
      />
    </FormGroups>
  )
}

/* ----------------------------------------------------------------------------------------------
 * Call to action, search box, promoted product, newsletter form
 * -------------------------------------------------------------------------------------------- */

export function CtaForm(props: B4FormProps<CtaElement>) {
  const t = useT()
  const { node, onChange, errors } = props
  const p = node.props
  return (
    <FormGroups>
      <FormGroup part="content" errors={errors} errorKeys={['primary.label', 'primary.link', 'secondary.label', 'secondary.link', 'text', 'title']}>
        <TextField label={t('builderForms.common.title')} value={p.title} max={limit('cta', 'title')} error={errors.title} onChange={(title) => patch(node, onChange, { title }, 'title')} />
        <TextField label={t('builderForms.common.text')} multiline value={p.text} max={limit('cta', 'text')} error={errors.text} onChange={(text) => patch(node, onChange, { text }, 'text')} />
        <fieldset className="flex flex-col gap-3 rounded-md border p-3">
          <legend className="px-1 text-sm font-medium">{t('builderForms.b4.cta.main')}</legend>
          <TextField label={t('builderForms.common.buttonText')} value={p.primary.label} max={limit('cta', 'primary.label')} error={errors['primary.label']} onChange={(label) => patch(node, onChange, { primary: { ...p.primary, label } }, 'primary.label')} />
          <LinkField key={`${node.id}-primary`} required label={t('builderForms.b4.cta.opens')} value={p.primary.link.url} error={errors['primary.link']} onChange={(url) => patch(node, onChange, { primary: { ...p.primary, link: { url: url ?? '' } } }, 'primary.link')} />
        </fieldset>
        <ToggleField
          label={t('builderForms.b4.cta.second')}
          checked={p.secondary !== null}
          onChange={(on) => patch(node, onChange, { secondary: on ? { label: 'Learn more', link: { url: '/' } } : null })}
        />
        {p.secondary && (
          <fieldset className="flex flex-col gap-3 rounded-md border p-3">
            <legend className="px-1 text-sm font-medium">{t('builderForms.b4.cta.second')}</legend>
            <TextField label={t('builderForms.b4.cta.secondText')} value={p.secondary.label} max={limit('cta', 'secondary.label')} error={errors['secondary.label']} onChange={(label) => p.secondary && patch(node, onChange, { secondary: { ...p.secondary, label } }, 'secondary.label')} />
            <LinkField key={`${node.id}-secondary`} required label={t('builderForms.b4.cta.secondOpens')} value={p.secondary.link.url} error={errors['secondary.link']} onChange={(url) => p.secondary && patch(node, onChange, { secondary: { ...p.secondary, link: { url: url ?? '' } } }, 'secondary.link')} />
          </fieldset>
        )}
      </FormGroup>
      <FormGroup part="advanced" errors={errors} errorKeys={['align']}>
        <ChoiceField label={t('builderForms.common.alignment')} value={p.align} error={errors.align} options={alignOptions(t)} onChange={(align) => patch(node, onChange, { align })} />
      </FormGroup>
      <FormGroup part="effects" errors={errors} errorKeys={[]}>
        <TextEffectForm node={node} onChange={onChange} errors={errors} />
      </FormGroup>
      <Bangla
        {...props}
        fields={[
          { name: 'title', label: t('builderForms.common.title'), base: p.title },
          { name: 'text', label: t('builderForms.common.text'), base: p.text, kind: 'textarea' },
          { name: 'primary.label', label: t('builderForms.common.buttonText'), base: p.primary.label },
          ...(p.secondary ? [{ name: 'secondary.label', label: t('builderForms.b4.cta.secondText'), base: p.secondary.label }] : []),
          ...textEffectBanglaFields(p.text_effect),
        ]}
      />
    </FormGroups>
  )
}

export function SearchBoxForm(props: B4FormProps<SearchBoxElement>) {
  const t = useT()
  const { node, onChange, errors } = props
  const p = node.props
  return (
    <div className="flex flex-col gap-4">
      <TextField label={t('builderForms.b4.search.placeholder')} value={p.placeholder} max={limit('search_box', 'placeholder')} error={errors.placeholder} onChange={(placeholder) => patch(node, onChange, { placeholder }, 'placeholder')} />
      <TextField label={t('builderForms.common.buttonText')} hint={t('builderForms.b4.search.buttonHint')} value={p.button_label} max={limit('search_box', 'button_label')} error={errors.button_label} onChange={(button_label) => patch(node, onChange, { button_label }, 'button_label')} />
      <p className="text-sm text-muted-foreground">{t('builderForms.b4.search.note')}</p>
      <Bangla
        {...props}
        fields={[
          { name: 'placeholder', label: t('builderForms.b4.search.placeholder'), base: p.placeholder },
          { name: 'button_label', label: t('builderForms.common.buttonText'), base: p.button_label },
        ]}
      />
    </div>
  )
}

export function PromoCardForm(props: B4FormProps<PromoCardElement>) {
  const t = useT()
  const { node, onChange, errors } = props
  const p = node.props
  return (
    <div className="flex flex-col gap-4">
      <SingleProductPicker value={p.product_id} error={errors.product_id} onChange={(product_id) => patch(node, onChange, { product_id })} />
      <TextField label={t('builderForms.b4.promo.badge')} hint={t('builderForms.b4.promo.badgeHint')} value={p.badge} max={limit('promo_card', 'badge')} error={errors.badge} onChange={(badge) => patch(node, onChange, { badge }, 'badge')} />
      <TextField label={t('builderForms.common.title')} hint={t('builderForms.b4.promo.titleHint')} value={p.title ?? ''} max={limit('promo_card', 'title')} error={errors.title} onChange={(title) => patch(node, onChange, { title: title === '' ? null : title }, 'title')} />
      <TextField label={t('builderForms.common.text')} multiline value={p.text} max={limit('promo_card', 'text')} error={errors.text} onChange={(text) => patch(node, onChange, { text }, 'text')} />
      <TextField label={t('builderForms.common.buttonText')} value={p.button_label} max={limit('promo_card', 'button_label')} error={errors.button_label} onChange={(button_label) => patch(node, onChange, { button_label }, 'button_label')} />
      <p className="text-sm text-muted-foreground">{t('builderForms.b4.promo.note')}</p>
      <Bangla
        {...props}
        fields={[
          { name: 'badge', label: t('builderForms.b4.promo.badge'), base: p.badge },
          { name: 'title', label: t('builderForms.common.title'), base: p.title ?? '' },
          { name: 'text', label: t('builderForms.common.text'), base: p.text, kind: 'textarea' },
          { name: 'button_label', label: t('builderForms.common.buttonText'), base: p.button_label },
        ]}
      />
    </div>
  )
}

export function NewsletterFormForm(props: B4FormProps<NewsletterFormElement>) {
  const t = useT()
  const { node, onChange, errors } = props
  const p = node.props
  return (
    <div className="flex flex-col gap-4">
      <TextField label={t('builderForms.common.title')} value={p.title} max={limit('newsletter_form', 'title')} error={errors.title} onChange={(title) => patch(node, onChange, { title }, 'title')} />
      <TextField label={t('builderForms.common.text')} multiline value={p.text} max={limit('newsletter_form', 'text')} error={errors.text} onChange={(text) => patch(node, onChange, { text }, 'text')} />
      <TextField label={t('builderForms.common.buttonText')} value={p.button_label} max={limit('newsletter_form', 'button_label')} error={errors.button_label} onChange={(button_label) => patch(node, onChange, { button_label }, 'button_label')} />
      <ChoiceField label={t('builderForms.common.layout')} value={p.layout} error={errors.layout} options={layoutOptions(t)} onChange={(layout) => patch(node, onChange, { layout })} />
      <p className="text-sm text-muted-foreground">
        {rich(t('builderForms.b4.newsletter.note'), { link: <ManageLink to="/content/newsletter">{t('builderForms.b4.newsletter.link')}</ManageLink> })}
      </p>
      <Bangla
        {...props}
        fields={[
          { name: 'title', label: t('builderForms.common.title'), base: p.title },
          { name: 'text', label: t('builderForms.common.text'), base: p.text, kind: 'textarea' },
          { name: 'button_label', label: t('builderForms.common.buttonText'), base: p.button_label },
        ]}
      />
    </div>
  )
}

/* ----------------------------------------------------------------------------------------------
 * CMS page elements
 * -------------------------------------------------------------------------------------------- */

export function FaqListForm(props: B4FormProps<FaqListElement>) {
  const t = useT()
  const { node, onChange, errors } = props
  const p = node.props
  return (
    <div className="flex flex-col gap-4">
      <TextField label={t('builderForms.common.title')} hint={t('builderForms.b4.faq.titleHint')} value={p.title ?? ''} max={limit('faq_list', 'title')} error={errors.title} onChange={(title) => patch(node, onChange, { title: title === '' ? null : title }, 'title')} />
      <ChoiceField
        label={t('builderForms.common.look')}
        value={p.style}
        error={errors.style}
        options={[
          { value: 'accordion', label: t('builderForms.b4.faq.style.accordion') },
          { value: 'list', label: t('builderForms.b4.faq.style.list') },
        ]}
        onChange={(style) => patch(node, onChange, { style })}
      />
      <p className="text-sm text-muted-foreground">
        {rich(t('builderForms.b4.faq.note'), { link: <ManageLink to="/content/faq">{t('builderForms.b4.faq.link')}</ManageLink> })}
      </p>
      <Bangla {...props} fields={[{ name: 'title', label: t('builderForms.common.title'), base: p.title ?? '' }]} />
    </div>
  )
}

export function ContactFormForm(props: B4FormProps<ContactFormElement>) {
  const t = useT()
  const { node, onChange, errors } = props
  const p = node.props
  return (
    <div className="flex flex-col gap-4">
      <TextField label={t('builderForms.common.title')} hint={t('builderForms.b4.contact.titleHint')} value={p.title ?? ''} max={limit('contact_form', 'title')} error={errors.title} onChange={(title) => patch(node, onChange, { title: title === '' ? null : title }, 'title')} />
      <ToggleField label={t('builderForms.b4.contact.showDetails')} hint={t('builderForms.b4.contact.showDetailsHint')} checked={p.show_details} onChange={(show_details) => patch(node, onChange, { show_details })} />
      <p className="text-sm text-muted-foreground">
        {rich(t('builderForms.b4.contact.note'), {
          messages: <ManageLink to="/content/messages">{t('builderForms.b4.contact.messagesLink')}</ManageLink>,
          theme: <ManageLink to="/storefront/theme">{t('builderForms.common.themePage')}</ManageLink>,
        })}
      </p>
      <Bangla {...props} fields={[{ name: 'title', label: t('builderForms.common.title'), base: p.title ?? '' }]} />
    </div>
  )
}

/* ----------------------------------------------------------------------------------------------
 * Custom HTML
 * -------------------------------------------------------------------------------------------- */

export function CustomHtmlForm({ node, onChange, errors, canCustomHtml = false }: B4FormProps<CustomHtmlElement>) {
  const t = useT()
  const html = node.props.html
  if (!canCustomHtml) {
    return (
      <div className="flex flex-col gap-3" data-testid="custom-html-locked">
        <p className="flex gap-2 rounded-md border bg-muted/40 p-3 text-sm">
          <LockIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
          <span>{t('builderForms.b4.html.locked')}</span>
        </p>
        <FormField label={t('builderForms.b4.html.readOnly')}>
          <Textarea readOnly rows={8} value={html} className="font-mono text-xs" />
        </FormField>
      </div>
    )
  }
  return (
    <div className="flex flex-col gap-3">
      <p role="note" className="flex gap-2 rounded-md border border-warning/50 bg-warning/10 p-3 text-sm text-warning-soft-foreground">
        <CircleAlertIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
        <span>{t('builderForms.b4.html.cleaned')}</span>
      </p>
      <FormField label="HTML" error={errors.html} hint={counter(html, B4_BOUNDS.customHtml)}>
        <Textarea rows={12} spellCheck={false} maxLength={B4_BOUNDS.customHtml} value={html} className="font-mono text-xs" onChange={(e) => patch(node, onChange, { html: e.target.value }, 'html')} />
      </FormField>
    </div>
  )
}

/* ----------------------------------------------------------------------------------------------
 * Header and footer parts
 * -------------------------------------------------------------------------------------------- */

function ThemeNote({ children }: { children: string }) {
  const t = useT()
  return (
    <p className="text-sm text-muted-foreground">
      {rich(children, { theme: <ManageLink to="/storefront/theme">{t('builderForms.common.themePage')}</ManageLink> })}
    </p>
  )
}

export function LogoForm({ node, onChange, errors }: B4FormProps<LogoElement>) {
  const t = useT()
  const p = node.props
  return (
    <div className="flex flex-col gap-4">
      <PixelField label={t('builderForms.common.height')} value={p.height} min={B4_BOUNDS.logoHeight.min} max={B4_BOUNDS.logoHeight.max} error={errors.height} hint={p.width != null ? t('builderForms.b4.logo.heightHint') : undefined} onChange={(height) => patch(node, onChange, { height }, 'height')} />
      <OptionalPixelField
        label={t('builderForms.b4.logo.width')}
        value={p.width ?? null}
        min={B4_BOUNDS.logoWidth.min}
        max={B4_BOUNDS.logoWidth.max}
        placeholder={t('builderForms.b4.logo.widthAuto')}
        hint={t('builderForms.b4.logo.widthHint', { min: String(B4_BOUNDS.logoWidth.min), max: String(B4_BOUNDS.logoWidth.max) })}
        error={errors.width}
        onChange={(width) => patch(node, onChange, { width }, 'width')}
      />
      <LinkField key={node.id} label={t('builderForms.common.link')} value={p.link?.url ?? null} error={errors.link} hint={t('builderForms.b4.logo.linkHint')} onChange={(url) => patch(node, onChange, { link: url === null ? null : { url } }, 'link')} />
      <ThemeNote>{t('builderForms.b4.logo.note')}</ThemeNote>
    </div>
  )
}

/** MB: the menu editor dialog, loaded when it first opens (it brings the drag and drop editor). */
const MenuItemsDialog = lazy(() => import('./menu-items-dialog').then((m) => ({ default: m.MenuItemsDialog })))

export function MenuForm({ node, onChange, errors, context, onCommand }: B4FormProps<MenuElement>) {
  const t = useT()
  const can = useCan()
  const canManage = can('storefront.manage')
  const [dialog, setDialog] = useState<'edit' | 'new' | null>(null)
  const p = node.props
  const footer = context === 'footer'
  const childOptions = footer
    ? ([
        { value: 'none', label: t('builderForms.b4.menu.children.none') },
        { value: 'list', label: t('builderForms.b4.menu.children.list') },
      ] as const)
    : ([
        { value: 'none', label: t('builderForms.b4.menu.children.none') },
        { value: 'dropdown', label: t('builderForms.b4.menu.children.dropdown') },
        { value: 'mega', label: t('builderForms.b4.menu.children.mega') },
      ] as const)
  const current = (childOptions as readonly { value: string }[]).some((o) => o.value === p.show_children) ? p.show_children : 'none'
  return (
    <div className="flex flex-col gap-4">
      <MenuPicker value={p.menu_id} error={errors.menu_id} onChange={(menu_id) => patch(node, onChange, { menu_id })} />
      <div className="flex flex-col gap-1.5">
        {p.menu_id ? (
          <Button type="button" variant="outline" size="sm" className="self-start" onClick={() => setDialog('edit')}>
            <ListTreeIcon data-icon="inline-start" /> {t(canManage ? 'builderForms.b4.menu.editItems' : 'builderForms.b4.menu.viewItems')}
          </Button>
        ) : (
          canManage && (
            <Button type="button" variant="outline" size="sm" className="self-start" onClick={() => setDialog('new')}>
              <PlusIcon data-icon="inline-start" /> {t('builderForms.b4.menu.newMenu')}
            </Button>
          )
        )}
        {p.menu_id && <p className="text-xs text-muted-foreground">{t('builderForms.b4.menu.shared')}</p>}
      </div>
      {dialog && (
        <Suspense fallback={null}>
          <MenuItemsDialog
            menuId={dialog === 'edit' ? p.menu_id : null}
            context={context}
            canManage={canManage}
            onClose={() => setDialog(null)}
            onCreated={(menu_id) => patch(node, onChange, { menu_id })}
            onSaved={(menuId) => onCommand?.({ type: 'menu-edited', menuId })}
          />
        </Suspense>
      )}
      <ChoiceField
        label={t('builderForms.b4.menu.direction')}
        value={p.layout}
        error={errors.layout}
        options={[
          { value: 'horizontal', label: t('builderForms.b4.menu.layout.horizontal') },
          { value: 'vertical', label: t('builderForms.b4.menu.layout.vertical') },
        ]}
        onChange={(layout) => patch(node, onChange, { layout })}
      />
      <ChoiceField label={t('builderForms.b4.menu.children')} value={current} error={errors.show_children} options={childOptions} onChange={(show_children) => patch(node, onChange, { show_children })} />
    </div>
  )
}

export function AccountLinkForm({ node, onChange }: B4FormProps<AccountLinkElement | WishlistLinkElement>) {
  const t = useT()
  const word = node.type === 'account_link' ? t('builderForms.b4.account.word') : t('builderForms.b4.wishlist.word')
  return (
    <div className="flex flex-col gap-4">
      <ToggleField label={t('builderForms.b4.account.showWord', { word })} checked={node.props.show_label} onChange={(show_label) => patch(node, onChange, { show_label })} />
      <p className="text-sm text-muted-foreground">{node.type === 'account_link' ? t('builderForms.b4.account.note') : t('builderForms.b4.wishlist.note')}</p>
    </div>
  )
}

export function CartIconForm({ node, onChange }: B4FormProps<CartIconElement>) {
  const t = useT()
  return (
    <div className="flex flex-col gap-4">
      <ToggleField label={t('builderForms.b4.cart.count')} checked={node.props.show_count} onChange={(show_count) => patch(node, onChange, { show_count })} />
      <ToggleField label={t('builderForms.b4.cart.total')} checked={node.props.show_total} onChange={(show_total) => patch(node, onChange, { show_total })} />
      <ToggleField label={t('builderForms.b4.scheme')} checked={node.props.scheme_toggle ?? true} onChange={(scheme_toggle) => patch(node, onChange, { scheme_toggle })} />
      <p className="text-sm text-muted-foreground">{t('builderForms.b4.cart.note')}</p>
    </div>
  )
}

export function LanguageSwitchForm({ node, onChange, errors }: B4FormProps<LanguageSwitchElement>) {
  const t = useT()
  return (
    <div className="flex flex-col gap-4">
      <ChoiceField
        label={t('builderForms.common.look')}
        value={node.props.style}
        error={errors.style}
        options={[
          { value: 'links', label: t('builderForms.b4.language.links') },
          { value: 'select', label: t('builderForms.b4.language.select') },
        ]}
        onChange={(style) => patch(node, onChange, { style })}
      />
      <ToggleField label={t('builderForms.b4.scheme')} checked={node.props.scheme_toggle ?? false} onChange={(scheme_toggle) => patch(node, onChange, { scheme_toggle })} />
      <p className="text-sm text-muted-foreground">{t('builderForms.b4.language.note')}</p>
      <p className="text-sm text-muted-foreground">{t('builderForms.b4.schemeNote')}</p>
    </div>
  )
}

export function AnnouncementForm() {
  const t = useT()
  return (
    <div className="flex flex-col gap-3">
      <ThemeNote>{t('builderForms.b4.announcement.note')}</ThemeNote>
      <p className="text-sm text-muted-foreground">{t('builderForms.b4.announcement.off')}</p>
    </div>
  )
}

export function SocialIconsForm({ node, onChange, errors, theme }: B4FormProps<SocialIconsElement>) {
  const t = useT()
  const p = node.props
  return (
    <div className="flex flex-col gap-4">
      <PixelField label={t('builderForms.common.size')} value={p.size} min={B4_BOUNDS.socialSize.min} max={B4_BOUNDS.socialSize.max} error={errors.size} onChange={(size) => patch(node, onChange, { size }, 'size')} />
      <ChoiceField
        label={t('builderForms.common.shape')}
        value={p.style}
        error={errors.style}
        options={[
          { value: 'plain', label: t('builderForms.b4.social.plain') },
          { value: 'circle', label: t('builderForms.b4.social.circle') },
          { value: 'square', label: t('builderForms.b4.social.square') },
        ]}
        onChange={(style) => patch(node, onChange, { style })}
      />
      <ColorControl label={t('builderForms.common.colour')} value={p.color} onChange={(color) => patch(node, onChange, { color }, 'color')} themeColors={theme?.colors} palette={theme?.palette} allowTokens allowClear placeholder={t('builderForms.common.sameAsText')} />
      <FieldError message={errors.color} />
      <ThemeNote>{t('builderForms.b4.social.note')}</ThemeNote>
    </div>
  )
}

export function PaymentIconsForm({ node, onChange, errors }: B4FormProps<PaymentIconsElement>) {
  const t = useT()
  return (
    <div className="flex flex-col gap-4">
      <PixelField label={t('builderForms.common.height')} value={node.props.height} min={B4_BOUNDS.paymentHeight.min} max={B4_BOUNDS.paymentHeight.max} error={errors.height} onChange={(height) => patch(node, onChange, { height }, 'height')} />
      <ThemeNote>{t('builderForms.b4.payment.note')}</ThemeNote>
    </div>
  )
}

export function ContactBlockForm({ node, onChange, errors }: B4FormProps<ContactBlockElement>) {
  const t = useT()
  const p = node.props
  return (
    <div className="flex flex-col gap-4">
      <ToggleField label={t('builderForms.b4.contactBlock.phone')} checked={p.show_phone} onChange={(show_phone) => patch(node, onChange, { show_phone })} />
      <ToggleField label={t('builderForms.b4.contactBlock.email')} checked={p.show_email} onChange={(show_email) => patch(node, onChange, { show_email })} />
      <ToggleField label={t('builderForms.b4.contactBlock.address')} checked={p.show_address} onChange={(show_address) => patch(node, onChange, { show_address })} />
      <ChoiceField label={t('builderForms.common.layout')} value={p.layout} error={errors.layout} options={layoutOptions(t)} onChange={(layout) => patch(node, onChange, { layout })} />
      <ThemeNote>{t('builderForms.b4.contactBlock.note')}</ThemeNote>
    </div>
  )
}

export function CopyrightForm(props: B4FormProps<CopyrightElement>) {
  const t = useT()
  const { node, onChange, errors } = props
  const text = node.props.text
  return (
    <div className="flex flex-col gap-4">
      <TextField
        label={t('builderForms.b4.copyright.text')}
        hint={t('builderForms.b4.copyright.hint')}
        placeholder={t('builderForms.b4.copyright.placeholder')}
        value={text ?? ''}
        max={limit('copyright', 'text')}
        error={errors.text}
        onChange={(value) => patch(node, onChange, { text: value === '' ? null : value }, 'text')}
      />
      <Bangla {...props} fields={[{ name: 'text', label: t('builderForms.b4.copyright.text'), base: text ?? '' }]} />
    </div>
  )
}

/** The B4 form for a node, or null for other types. */
export function B4Form(props: B4FormProps<Element>) {
  const n = props.node as AnyB4
  const pass = <N,>() => props as unknown as B4FormProps<N>
  switch (n.type) {
    case 'video':
      return <VideoForm {...pass<VideoElement>()} />
    case 'icon':
      return <IconForm {...pass<IconElement>()} />
    case 'countdown':
      return <CountdownForm {...pass<CountdownElement>()} />
    case 'discount':
      return <DiscountForm {...pass<DiscountElement>()} />
    case 'cta':
      return <CtaForm {...pass<CtaElement>()} />
    case 'search_box':
      return <SearchBoxForm {...pass<SearchBoxElement>()} />
    case 'promo_card':
      return <PromoCardForm {...pass<PromoCardElement>()} />
    case 'newsletter_form':
      return <NewsletterFormForm {...pass<NewsletterFormElement>()} />
    case 'faq_list':
      return <FaqListForm {...pass<FaqListElement>()} />
    case 'contact_form':
      return <ContactFormForm {...pass<ContactFormElement>()} />
    case 'custom_html':
      return <CustomHtmlForm {...pass<CustomHtmlElement>()} />
    case 'logo':
      return <LogoForm {...pass<LogoElement>()} />
    case 'menu':
      return <MenuForm {...pass<MenuElement>()} />
    case 'account_link':
    case 'wishlist_link':
      return <AccountLinkForm {...pass<AccountLinkElement | WishlistLinkElement>()} />
    case 'cart_icon':
      return <CartIconForm {...pass<CartIconElement>()} />
    case 'language_switch':
      return <LanguageSwitchForm {...pass<LanguageSwitchElement>()} />
    case 'announcement':
      return <AnnouncementForm />
    case 'social_icons':
      return <SocialIconsForm {...pass<SocialIconsElement>()} />
    case 'payment_icons':
      return <PaymentIconsForm {...pass<PaymentIconsElement>()} />
    case 'contact_block':
      return <ContactBlockForm {...pass<ContactBlockElement>()} />
    case 'copyright':
      return <CopyrightForm {...pass<CopyrightElement>()} />
    default:
      return null
  }
}
