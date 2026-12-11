/*
 * Content tab forms of the B8a trust & people elements and progress bars (contract §1): team
 * (members with their links), review wall, photo grid, store hours and progress bars.
 */

import { useCurrentUserQuery } from '@/features/auth/api'
import { useT } from '@/i18n/use-i18n'
import type { Element, PhotoGridElement, PhotoGridImage, ProgressBarsElement, ProgressItem, ReviewWallElement, StoreHoursElement, TeamElement, TeamLink, TeamLinkKind, TeamMember } from '@/storefront/builder/types'
import { PHONE_GRID_MAX } from '@/storefront/builder/elements/shared'
import { B8A_LIMITS, B8A_TEXT_LIMITS } from '@/storefront/builder/validate'
import { moveItemTranslations, type ItemListChange } from './b6-model'
import { emailOf, emailUrl, LINK_KINDS, linkKindLabel, teamLinkProblem } from './b8a-model'
import { ImageChooser, LinkField } from './fields'
import { Bangla, DeviceColumnsField, ImageListBangla, ImageListField, ItemBangla, Note, NumberField } from './form-kit'
import { itemErrors, limitIn, patch, setList, type ElementFormProps } from './form-model'
import { ItemList } from './item-list'
import { ChoiceField, SingleProductPicker, TextField, ToggleField } from './pickers'
import { StoreHoursEditor } from './store-hours-editor'
import { DataStateHint } from './data-hint'
import { FormGroup, FormGroups } from './inspector-group'

type Props<N> = ElementFormProps<N>

const TEXT = B8A_TEXT_LIMITS as Record<string, Record<string, number>>
const limit = (type: string, field: string) => limitIn(TEXT, type, field)

/* ----------------------------------------------------------------------------------------------
 * Team
 * -------------------------------------------------------------------------------------------- */

function TeamLinkFields({ link, update, error }: { link: TeamLink; update: (patch: Partial<TeamLink>, coalesce?: string) => void; error?: string }) {
  const t = useT()
  const email = link.kind === 'email'
  // Show the rule's message as soon as something is typed; the validator reports it on save too.
  const problem = link.url === '' || link.url === 'mailto:' ? undefined : (teamLinkProblem(link.kind, link.url) ?? undefined)
  return (
    <>
      <ChoiceField<TeamLinkKind>
        label={t('builderForms.b6.notice.kind')}
        value={link.kind}
        options={LINK_KINDS}
        onChange={(kind) => update({ kind, url: kind === 'email' ? (email ? link.url : '') : email ? '' : link.url })}
      />
      {email ? (
        <TextField label={t('builderForms.b8a.link.emailAddress')} placeholder="hello@myshop.com" value={emailOf(link.url)} max={200} error={error ?? problem} onChange={(address) => update({ url: emailUrl(address) }, 'url')} />
      ) : (
        <TextField label={t('builderForms.b8a.link.pageAddress')} placeholder="https://www.instagram.com/yourshop" hint={t('builderForms.b8a.link.pageAddressHint')} value={link.url} max={2048} error={error ?? problem} onChange={(url) => update({ url: url.trim() }, 'url')} />
      )}
    </>
  )
}

export function TeamForm(props: Props<TeamElement>) {
  const t = useT()
  const { node, onChange, errors } = props
  const p = node.props
  const L = (field: string) => limit('team', `members.*.${field}`)
  const setLinks = (memberId: string, links: TeamLink[], change?: ItemListChange) => {
    const members = p.members.map((m) => (m.id === memberId ? { ...m, links } : m))
    onChange(
      { ...node, props: { ...p, members }, translations: moveItemTranslations(node.translations, `members.${memberId}.links`, change) },
      change?.typing ? { coalesceKey: `${node.id}:members:${memberId}:links:${change.typing}` } : undefined,
    )
  }
  return (
    <FormGroups>
      <FormGroup part="items" errors={errors} errorKeys={['members']}>
        <ItemList<TeamMember>
          label={t('builderForms.b8a.list.people')}
          noun={t('builderForms.noun.person')}
          items={p.members}
          min={B8A_LIMITS.teamMembers.min}
          max={B8A_LIMITS.teamMembers.max}
          errors={errors}
          errorPrefix="members"
          create={(id) => ({ id, media_id: null, name: 'New person', role: '', bio: '', links: [] })}
          summary={(m) => [m.name, m.role].filter(Boolean).join(' · ')}
          onChange={(members, change) => setList(node, onChange, 'members', members, change)}
        >
          {(member, i, update) => {
            const e = itemErrors(errors, 'members', i)
            return (
              <>
                <div className="flex flex-col gap-1.5">
                  <span className="text-sm font-medium">{t('builderForms.b6.look.photo')}</span>
                  <ImageChooser
                    title={t('builderForms.b8a.team.choosePhoto')}
                    value={member.media_id}
                    error={e.media_id}
                    onChange={(media_id, ref) =>
                      onChange(
                        { ...node, props: { ...p, members: p.members.map((m) => (m.id === member.id ? { ...m, media_id } : m)) } },
                        ref ? { media: { [ref.id]: ref } } : undefined,
                      )
                    }
                  />
                  <Note>{t('builderForms.b8a.team.photoNote')}</Note>
                </div>
                <TextField label={t('builderForms.b8a.team.name')} hint={t('builderForms.b8a.team.nameHint')} value={member.name} max={L('name')} error={e.name} onChange={(name) => update({ name }, 'name')} />
                <TextField label={t('builderForms.b8a.team.role')} hint={t('builderForms.b8a.team.roleHint')} value={member.role} max={L('role')} error={e.role} onChange={(role) => update({ role }, 'role')} />
                <TextField label={t('builderForms.b8a.team.about')} multiline hint={t('builderForms.b8a.team.aboutHint')} value={member.bio} max={L('bio')} error={e.bio} onChange={(bio) => update({ bio }, 'bio')} />
                <ItemList<TeamLink>
                  label={t('builderForms.b8a.list.links')}
                  noun={t('builderForms.noun.link')}
                  items={member.links}
                  min={B8A_LIMITS.teamLinks.min}
                  max={B8A_LIMITS.teamLinks.max}
                  errors={e}
                  errorPrefix="links"
                  create={(id) => ({ id, kind: 'instagram', url: '' })}
                  summary={(link) => `${linkKindLabel(link.kind)}${link.url ? `: ${link.kind === 'email' ? emailOf(link.url) : link.url.replace(/^https:\/\/(www\.)?/, '')}` : ''}`}
                  onChange={(links, change) => setLinks(member.id, links, change)}
                >
                  {(link, l, updateLink) => <TeamLinkFields link={link} update={updateLink} error={itemErrors(e, 'links', l).url ?? itemErrors(e, 'links', l).kind} />}
                </ItemList>
                <ItemBangla
                  {...props}
                  list="members"
                  itemId={member.id}
                  fields={[
                    { name: 'role', label: t('builderForms.b8a.team.role'), base: member.role },
                    { name: 'bio', label: t('builderForms.b8a.team.about'), base: member.bio, kind: 'textarea' },
                  ]}
                />
              </>
            )
          }}
        </ItemList>
      </FormGroup>
      <FormGroup part="advanced" errors={errors} errorKeys={['columns.base', 'columns.mobile', 'columns.tablet', 'style']}>
        <DeviceColumnsField label={t('builderForms.b8a.team.perRow')} noun={t('builderForms.noun.peopleCap')} value={p.columns} base={B8A_LIMITS.teamColumns} phoneMax={PHONE_GRID_MAX.team} error={errors['columns.base'] ?? errors['columns.tablet'] ?? errors['columns.mobile']} onChange={(columns) => patch(node, onChange, { columns })} />
        <ChoiceField
          label={t('builderForms.common.look')}
          value={p.style}
          error={errors.style}
          options={[{ value: 'card', label: t('builderForms.b8a.team.cards') }, { value: 'plain', label: t('builderForms.b6.iconStyle.plain') }, { value: 'circle', label: t('builderForms.b8a.team.round') }]}
          onChange={(style) => patch(node, onChange, { style })}
        />
        <Note>{t('builderForms.b8a.team.note')}</Note>
      </FormGroup>
    </FormGroups>
  )
}

/* ----------------------------------------------------------------------------------------------
 * Review wall
 * -------------------------------------------------------------------------------------------- */

export function ReviewWallForm(props: Props<ReviewWallElement>) {
  const t = useT()
  const { node, onChange, errors } = props
  const p = node.props
  return (
    <div className="flex flex-col gap-4">
      <TextField label={t('builderForms.common.title')} value={p.title} max={limit('review_wall', 'title')} error={errors.title} onChange={(title) => patch(node, onChange, { title }, 'title')} />
      <ChoiceField
        label={t('builderForms.b8a.reviews.which')}
        value={p.source}
        error={errors.source}
        options={[{ value: 'latest', label: t('builderForms.b8a.reviews.latest') }, { value: 'top_rated', label: t('builderForms.b8a.reviews.top') }, { value: 'product', label: t('builderForms.b8a.reviews.product') }]}
        onChange={(source) => patch(node, onChange, { source, product_id: source === 'product' ? p.product_id : null })}
      />
      {p.source === 'product' && <SingleProductPicker value={p.product_id} error={errors.product_id} onChange={(product_id) => patch(node, onChange, { product_id })} />}
      <ChoiceField
        label={t('builderForms.b8a.reviews.minRating')}
        value={String(p.min_rating)}
        error={errors.min_rating}
        options={[5, 4, 3, 2, 1].map((n) => ({ value: String(n), label: n === 5 ? t('builderForms.b8a.reviews.five') : n === 1 ? t('builderForms.b8a.reviews.all') : t('builderForms.b8a.reviews.andUp', { n }) }))}
        onChange={(v) => patch(node, onChange, { min_rating: Number(v) })}
      />
      <NumberField
        label={t('builderForms.b8a.reviews.limit')}
        value={p.limit}
        min={B8A_LIMITS.reviewLimit.min}
        max={B8A_LIMITS.reviewLimit.max}
        hint={t('builderForms.common.range', { min: B8A_LIMITS.reviewLimit.min, max: B8A_LIMITS.reviewLimit.max })}
        error={errors.limit}
        onChange={(n) => patch(node, onChange, { limit: n }, 'limit')}
      />
      <ChoiceField label={t('builderForms.common.layout')} value={p.layout} error={errors.layout} options={[{ value: 'grid', label: t('builderForms.b6.badges.grid') }, { value: 'carousel', label: t('builderForms.b8a.reviews.carousel') }]} onChange={(layout) => patch(node, onChange, { layout })} />
      <ToggleField label={t('builderForms.b8a.reviews.showProduct')} checked={p.show_product} onChange={(show_product) => patch(node, onChange, { show_product })} />
      <ToggleField label={t('builderForms.b8a.reviews.showSummary')} checked={p.show_summary} onChange={(show_summary) => patch(node, onChange, { show_summary })} />
      {!props.setup && <DataStateHint node={node} />}
      <Note>{t('builderForms.b8a.reviews.note')}</Note>
      <Bangla {...props} fields={[{ name: 'title', label: t('builderForms.common.title'), base: p.title }]} />
    </div>
  )
}

/* ----------------------------------------------------------------------------------------------
 * Photo grid
 * -------------------------------------------------------------------------------------------- */

export function PhotoGridForm(props: Props<PhotoGridElement>) {
  const t = useT()
  const { node, onChange, errors } = props
  const p = node.props
  return (
    <FormGroups>
      <FormGroup part="items" errors={errors} errorKeys={['images']}>
        <ImageListField<PhotoGridImage>
          label={t('builderForms.b8a.list.photos')}
          noun={t('builderForms.noun.photo')}
          list="images"
          items={p.images}
          range={B8A_LIMITS.photoImages}
          errors={errors}
          make={(id, media, media_id) => ({ id, media_id, alt: media?.alt ?? '', link: null })}
          onChange={(images, change, media) => setList(node, onChange, 'images', images, change, media)}
        >
          {(item, i, update) => {
            const e = itemErrors(errors, 'images', i)
            return (
              <>
                <TextField label={t('builderForms.b6.alt')} hint={t('builderForms.b6.altHint')} value={item.alt} max={limit('photo_grid', 'images.*.alt')} error={e.alt} onChange={(alt) => update({ alt }, 'alt')} />
                <LinkField label={t('builderForms.common.link')} value={item.link?.url ?? null} error={e.link} hint={t('builderForms.b8a.photos.linkHint')} onChange={(url) => update({ link: url === null ? null : { url } }, 'link')} />
                <ImageListBangla {...props} list="images" item={item} captions={false} />
              </>
            )
          }}
        </ImageListField>
      </FormGroup>
      <FormGroup part="advanced" errors={errors} errorKeys={['columns.base', 'columns.mobile', 'columns.tablet', 'gap', 'hover', 'profile', 'profile.label', 'profile.url']}>
        <DeviceColumnsField label={t('builderForms.b8a.photos.perRow')} noun={t('builderForms.noun.photosCap')} value={p.columns} base={B8A_LIMITS.photoColumns} phoneMax={PHONE_GRID_MAX.photo_grid} error={errors['columns.base'] ?? errors['columns.tablet'] ?? errors['columns.mobile']} onChange={(columns) => patch(node, onChange, { columns })} />
        <ChoiceField label={t('builderForms.b6.gallery.gap')} value={p.gap} error={errors.gap} options={[{ value: 'none', label: t('builderForms.b6.chart.values.none') }, { value: 'sm', label: t('builderForms.common.size.sm') }, { value: 'md', label: t('builderForms.common.size.md') }]} onChange={(gap) => patch(node, onChange, { gap })} />
        <ChoiceField
          label={t('builderForms.b8a.photos.hover')}
          value={p.hover}
          error={errors.hover}
          options={[{ value: 'none', label: t('builderForms.b6.marquee.none') }, { value: 'zoom', label: t('builderForms.b8a.photos.zoom') }, { value: 'overlay', label: t('builderForms.b8a.photos.overlay') }]}
          onChange={(hover) => patch(node, onChange, { hover })}
        />
        <ToggleField
          label={t('builderForms.b8a.photos.profile')}
          hint={t('builderForms.b8a.photos.profileHint')}
          checked={p.profile !== null}
          onChange={(on) => patch(node, onChange, { profile: on ? { label: '@yourshop', url: 'https://www.instagram.com/' } : null })}
        />
        {p.profile !== null && (
          <>
            <TextField label={t('builderForms.b8a.photos.profileName')} value={p.profile.label} max={limit('photo_grid', 'profile.label')} error={errors['profile.label']} onChange={(label) => patch(node, onChange, { profile: { ...p.profile!, label } }, 'profile.label')} />
            <LinkField label={t('builderForms.b8a.photos.profileLink')} required value={p.profile.url} error={errors['profile.url'] ?? errors.profile} onChange={(url) => patch(node, onChange, { profile: { ...p.profile!, url: url ?? '' } }, 'profile.url')} />
          </>
        )}
        <Note>{t('builderForms.b8a.photos.note')}</Note>
      </FormGroup>
      <Bangla {...props} fields={p.profile ? [{ name: 'profile.label', label: t('builderForms.b8a.photos.profileName'), base: p.profile.label }] : []} />
    </FormGroups>
  )
}

/* ----------------------------------------------------------------------------------------------
 * Store hours
 * -------------------------------------------------------------------------------------------- */

export function StoreHoursForm(props: Props<StoreHoursElement>) {
  const t = useT()
  const { node, onChange, errors } = props
  const p = node.props
  const me = useCurrentUserQuery()
  const timeZone = me.data?.organization?.timezone
  return (
    <FormGroups>
      <FormGroup part="content" errors={errors} errorKeys={['note', 'title', 'week_starts']}>
        <TextField label={t('builderForms.common.title')} value={p.title} max={limit('store_hours', 'title')} error={errors.title} onChange={(title) => patch(node, onChange, { title }, 'title')} />
        <ChoiceField
          label={t('builderForms.b8a.hours.weekStarts')}
          value={p.week_starts}
          error={errors.week_starts}
          options={[{ value: 'sat', label: t('builderForms.b8a.day.sat') }, { value: 'sun', label: t('builderForms.b8a.day.sun') }, { value: 'mon', label: t('builderForms.b8a.day.mon') }]}
          onChange={(week_starts) => patch(node, onChange, { week_starts })}
        />
        <StoreHoursEditor days={p.days} weekStarts={p.week_starts} errors={errors} onChange={(days, typing) => patch(node, onChange, { days }, typing ? `days.${typing}` : undefined)} />
        <Note>{t('builderForms.b8a.hours.note24')}</Note>
        <TextField label={t('builderForms.b8a.hours.note')} multiline hint={t('builderForms.b8a.hours.noteHint')} value={p.note} max={limit('store_hours', 'note')} error={errors.note} onChange={(note) => patch(node, onChange, { note }, 'note')} />
      </FormGroup>
      <FormGroup part="advanced" errors={errors} errorKeys={[]}>
        <ToggleField label={t('builderForms.b8a.hours.openNow')} hint={t('builderForms.b8a.hours.openNowHint')} checked={p.show_open_now} onChange={(show_open_now) => patch(node, onChange, { show_open_now })} />
        <ToggleField label={t('builderForms.b8a.hours.today')} hint={t('builderForms.b8a.hours.todayHint')} checked={p.highlight_today} onChange={(highlight_today) => patch(node, onChange, { highlight_today })} />
        {timeZone && <Note>{t('builderForms.b8a.hours.timeZone', { zone: timeZone })}</Note>}
      </FormGroup>
      <Bangla {...props} fields={[{ name: 'title', label: t('builderForms.common.title'), base: p.title }, { name: 'note', label: t('builderForms.b8a.hours.note'), base: p.note, kind: 'textarea' }]} />
    </FormGroups>
  )
}

/* ----------------------------------------------------------------------------------------------
 * Progress bars
 * -------------------------------------------------------------------------------------------- */

export function ProgressBarsForm(props: Props<ProgressBarsElement>) {
  const t = useT()
  const { node, onChange, errors } = props
  const p = node.props
  return (
    <FormGroups>
      <FormGroup part="items" errors={errors} errorKeys={['items']}>
        <ItemList<ProgressItem>
          label={t('builderForms.b8a.list.bars')}
          noun={t('builderForms.noun.bar')}
          items={p.items}
          min={B8A_LIMITS.progressItems.min}
          max={B8A_LIMITS.progressItems.max}
          errors={errors}
          create={(id) => ({ id, label: 'New bar', value: 50 })}
          summary={(item) => `${item.label} · ${item.value} %`}
          onChange={(items, change) => setList(node, onChange, 'items', items, change)}
        >
          {(item, i, update) => {
            const e = itemErrors(errors, 'items', i)
            return (
              <>
                <TextField label={t('builderForms.b6.counter.label')} value={item.label} max={limit('progress_bars', 'items.*.label')} error={e.label} onChange={(label) => update({ label }, 'label')} />
                <NumberField label={t('builderForms.b8a.progress.value')} value={item.value} min={B8A_LIMITS.progressValue.min} max={B8A_LIMITS.progressValue.max} step={0.1} decimals={1} hint={t('builderForms.b8a.progress.valueHint')} error={e.value} onChange={(value) => update({ value }, 'value')} />
                <ItemBangla {...props} list="items" itemId={item.id} fields={[{ name: 'label', label: t('builderForms.b6.counter.label'), base: item.label }]} />
              </>
            )
          }}
        </ItemList>
      </FormGroup>
      <FormGroup part="advanced" errors={errors} errorKeys={['style']}>
        <ChoiceField label={t('builderForms.common.look')} value={p.style} error={errors.style} options={[{ value: 'bar', label: t('builderForms.b8a.list.bars') }, { value: 'ring', label: t('builderForms.b8a.progress.rings') }]} onChange={(style) => patch(node, onChange, { style })} />
        <ToggleField label={t('builderForms.b8a.progress.showValue')} hint={t('builderForms.b8a.progress.showValueHint')} checked={p.show_value} onChange={(show_value) => patch(node, onChange, { show_value })} />
        <ToggleField label={t('builderForms.b8a.progress.animate')} hint={t('builderForms.b8a.progress.animateHint')} checked={p.animate} onChange={(animate) => patch(node, onChange, { animate })} />
      </FormGroup>
    </FormGroups>
  )
}

/** The B8a trust & people form for a node, or null for other types. */
export function B8aPeopleForm(props: Props<Element>) {
  const pass = <N,>() => props as unknown as Props<N>
  switch (props.node.type) {
    case 'team':
      return <TeamForm {...pass<TeamElement>()} />
    case 'review_wall':
      return <ReviewWallForm {...pass<ReviewWallElement>()} />
    case 'photo_grid':
      return <PhotoGridForm {...pass<PhotoGridElement>()} />
    case 'store_hours':
      return <StoreHoursForm {...pass<StoreHoursElement>()} />
    case 'progress_bars':
      return <ProgressBarsForm {...pass<ProgressBarsElement>()} />
    default:
      return null
  }
}
