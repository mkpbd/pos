import { useId, useRef, useState, type ReactNode } from 'react'
import { CircleCheckIcon, CircleXIcon, ImageIcon, InfoIcon, Loader2Icon, PackageIcon, XIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { useCan } from '@/features/auth/use-auth'
import { useCampaignsQuery, useLandingPagesQuery } from '@/features/marketing/api'
import { CaptionSuggestions } from '@/features/marketing/components/caption-suggestions'
import { NetworkIcon } from '@/features/marketing/components/network-icon'
import { PostPhotos } from '@/features/marketing/components/post-photos'
import {
  CAPTION_MAX,
  captionLength,
  draftProblems,
  draftToInput,
  hashtagCount,
  INSTAGRAM_MAX_HASHTAGS,
  MAX_PHOTOS,
  postErrorText,
  postToDraft,
  type DraftProblems,
  type PostDraft,
  type SubmitIntent,
} from '@/features/marketing/social'
import { useSubmitSocialPostMutation, type SocialAccounts, type SocialPost, type SocialTarget } from '@/features/marketing/social-api'
import { useProductSearchQuery } from '@/features/online-catalog/api'
import { useT } from '@/i18n/use-i18n'
import { ApiError } from '@/lib/api/client'
import { useDebouncedValue } from '@/lib/use-debounced-value'
import { cn } from '@/lib/utils'

const NONE = '__none__'

type Problems = DraftProblems & { product?: string; campaign?: string }

/** Server field → the part of the composer that shows it. */
const SERVER_FIELDS: Record<string, keyof Problems> = {
  caption: 'caption',
  targets: 'targets',
  image_ids: 'photos',
  media_ids: 'photos',
  link_url: 'link',
  scheduled_at: 'scheduled_at',
  product_id: 'product',
  campaign_id: 'campaign',
}

type ChosenProduct = { id: string; name: string; image_url: string | null }
/** A product search hit; the list endpoint sends image ids although the shared type omits them. */
type ProductHit = { id: string; name: string; images: { id?: string; url: string }[]; variants: { sku: string }[] }

function ProductChooser({ value, onChange, error }: { value: ChosenProduct | null; onChange: (hit: ProductHit | null) => void; error?: string }) {
  const id = useId()
  const t = useT()
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const term = useDebouncedValue(search.trim(), 250)
  const results = useProductSearchQuery(term, open)
  const hits = ((results.data?.items ?? []) as unknown as ProductHit[]).filter((p) => p.id !== value?.id)
  const close = (next: boolean) => {
    setOpen(next)
    if (!next) setSearch('')
  }

  return (
    <div role="group" aria-labelledby={`${id}-label`} aria-describedby={`${id}-help`} className="flex flex-col gap-2">
      <span id={`${id}-label`} className="text-sm leading-none font-medium">{t('marketing.composer.product')}</span>
      {value && (
        <div className="flex items-center gap-3 rounded-md border p-2" data-testid="composer-product">
          <span className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded border bg-muted">
            {value.image_url ? <img src={value.image_url} alt="" className="size-full object-cover" /> : <ImageIcon className="size-4 text-muted-foreground" aria-hidden />}
          </span>
          <span className="min-w-0 flex-1 truncate text-sm font-medium">{value.name}</span>
          <Button type="button" variant="ghost" size="sm" onClick={() => onChange(null)}>
            <XIcon data-icon="inline-start" /> {t('marketing.remove')}
          </Button>
        </div>
      )}
      <Popover open={open} onOpenChange={close}>
        <PopoverTrigger asChild>
          <Button type="button" variant="outline" size="sm" className="self-start" aria-invalid={error ? true : undefined}>
            <PackageIcon data-icon="inline-start" /> {value ? t('marketing.composer.chooseAnother') : t('marketing.composer.chooseProduct')}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-[min(24rem,calc(100vw-2rem))] p-0" align="start">
          <Command shouldFilter={false} label={t('marketing.composer.chooseProduct')}>
            <CommandInput value={search} onValueChange={setSearch} placeholder={t('marketing.composer.searchPlaceholder')} aria-label={t('marketing.composer.searchProducts')} />
            <CommandList>
              <CommandEmpty>{results.isFetching ? t('marketing.composer.searching') : results.isError ? t('marketing.composer.productsFailed') : t('marketing.composer.noProducts')}</CommandEmpty>
              {hits.length > 0 && (
                <CommandGroup>
                  {hits.map((p) => (
                    <CommandItem
                      key={p.id}
                      value={p.id}
                      onSelect={() => {
                        onChange(p)
                        close(false)
                      }}
                    >
                      <span className="flex size-8 shrink-0 items-center justify-center overflow-hidden rounded border bg-muted">
                        {p.images[0] ? <img src={p.images[0].url} alt="" className="size-full object-cover" /> : <ImageIcon className="size-4 text-muted-foreground" aria-hidden />}
                      </span>
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate">{p.name}</span>
                        {p.variants[0]?.sku && <span className="text-xs text-muted-foreground">{p.variants[0].sku}</span>}
                      </span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              )}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      <p id={`${id}-help`} className={error ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}>
        {error ?? t('marketing.composer.productHelp')}
      </p>
    </div>
  )
}

/** Active campaigns (marketing.view): the post's visits and orders count for the chosen one. */
function CampaignSelect({ value, onChange, error }: { value: string | null; onChange: (id: string | null) => void; error?: string }) {
  const id = useId()
  const t = useT()
  const campaigns = useCampaignsQuery({ page: 1, per_page: 100, status: 'active' })
  const options = campaigns.data?.items ?? []
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{t('marketing.composer.campaignOptional')}</Label>
      <Select value={value ?? NONE} onValueChange={(v) => onChange(v === NONE ? null : v)}>
        <SelectTrigger id={id} className="w-full" aria-invalid={error ? true : undefined} aria-describedby={`${id}-help`}>
          <SelectValue placeholder={campaigns.isPending ? t('marketing.composer.loadingCampaigns') : undefined} />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE}>{t('marketing.noCampaign')}</SelectItem>
          {options.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
          {value && !options.some((c) => c.id === value) && <SelectItem value={value}>{t('marketing.composer.currentCampaign')}</SelectItem>}
        </SelectContent>
      </Select>
      <p id={`${id}-help`} className={error ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}>{error ?? t('marketing.composer.campaignHelp')}</p>
    </div>
  )
}

/** Campaign pages to offer in the link field (marketing.view). */
function LandingPagesList({ id }: { id: string }) {
  const t = useT()
  const pages = useLandingPagesQuery()
  return (
    <datalist id={id}>
      <option value="/">{t('marketing.homePage')}</option>
      {(pages.data ?? []).map((p) => <option key={p.id} value={p.path}>{p.title}</option>)}
    </datalist>
  )
}

function Rule({ ok, children }: { ok: boolean | null; children: ReactNode }) {
  const t = useT()
  return (
    <li className="flex items-start gap-2">
      {ok === null ? (
        <InfoIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
      ) : ok ? (
        <CircleCheckIcon className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
      ) : (
        <CircleXIcon className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden />
      )}
      <span>
        {ok !== null && <span className="sr-only">{ok ? t('marketing.composer.done') : t('marketing.composer.notYet')}</span>}
        {children}
      </span>
    </li>
  )
}

type Props = {
  /** null = a new post. Render with a `key` so each opening starts fresh. */
  post: SocialPost | null
  accounts: SocialAccounts
  timeZone: string | undefined
  onClose: () => void
  /** After saving (draft / schedule) or posting; `intent` says which. */
  onSubmitted: (post: SocialPost, intent: SubmitIntent) => void
}

/** New / edit post: product, photos (1–10), caption with counter and suggestions, link and campaign, networks, now or later. */
export function PostComposer({ post, accounts, timeZone, onClose, onSubmitted }: Props) {
  const id = useId()
  const t = useT()
  const can = useCan()
  const instagramLinked = !!accounts.instagram
  const [draft, setDraft] = useState<PostDraft>(() => postToDraft(post, instagramLinked, timeZone))
  const [product, setProduct] = useState<ChosenProduct | null>(post?.product ? { ...post.product, image_url: post.media.find((m) => m.kind === 'product_image')?.url ?? null } : null)
  // Set once the post exists on the server (also when saving worked but posting did not).
  const [postId, setPostId] = useState<string | null>(post?.id ?? null)
  const [problems, setProblems] = useState<Problems>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [pendingIntent, setPendingIntent] = useState<SubmitIntent | null>(null)
  const captionRef = useRef<HTMLTextAreaElement>(null)
  const submit = useSubmitSocialPostMutation()
  const set = (changes: Partial<PostDraft>) => setDraft((d) => ({ ...d, ...changes }))

  const length = captionLength(draft.caption)
  const hashtags = hashtagCount(draft.caption)
  const instagram = draft.targets.includes('instagram')
  const sandbox = accounts.mode === 'sandbox'
  const busy = submit.isPending

  const chooseProduct = (hit: ProductHit | null) => {
    const library = draft.photos.filter((p) => p.kind === 'media')
    if (!hit) {
      setProduct(null)
      set({ productId: null, photos: library })
      return
    }
    const first = hit.images[0]
    setProduct({ id: hit.id, name: hit.name, image_url: first?.url ?? null })
    set({ productId: hit.id, photos: first?.id ? [{ id: first.id, url: first.url, kind: 'product_image' as const }, ...library].slice(0, MAX_PHOTOS) : library })
  }

  const toggleTarget = (target: SocialTarget, on: boolean) => set({ targets: on ? [...draft.targets.filter((t) => t !== target), target] : draft.targets.filter((t) => t !== target) })

  const submitAs = (intent: SubmitIntent) => {
    const found = draftProblems(draft, intent, { instagramLinked, timeZone })
    setProblems(found)
    setFormError(null)
    if (Object.keys(found).length > 0) {
      setFormError(t('marketing.composer.checkHighlighted'))
      return
    }
    setPendingIntent(intent)
    submit.mutate(
      { id: postId ?? undefined, input: draftToInput(draft, intent, timeZone), publish: intent === 'now' },
      {
        onSuccess: ({ saved, published }) => {
          onSubmitted(published ?? saved, intent)
          onClose()
        },
        onError: (error) => {
          const saved = (error as { savedPost?: SocialPost }).savedPost
          if (saved) setPostId(saved.id)
          const mapped: Problems = {}
          if (error instanceof ApiError) {
            for (const [key, messages] of Object.entries(error.fieldErrors)) {
              const field = SERVER_FIELDS[key.split('.')[0] ?? '']
              if (field && !mapped[field]) mapped[field] = messages[0]
            }
          }
          if (Object.keys(mapped).length > 0) {
            setProblems(mapped)
            setFormError(t('marketing.composer.checkHighlighted'))
          } else {
            setFormError(`${postErrorText(error)}${saved ? ` ${t('marketing.composer.savedAsDraft')}` : ''}`)
          }
        },
        onSettled: () => setPendingIntent(null),
      },
    )
  }

  const describe = (field: keyof Problems, help: string) => problems[field] ?? help

  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose() }}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-2xl" onInteractOutside={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle>{post ? t('marketing.composer.editPost') : t('marketing.composer.newPost')}</DialogTitle>
          <DialogDescription>
            {accounts.instagram
              ? t('marketing.composer.forWithInstagram', { page: accounts.page?.name ?? t('marketing.composer.yourPage'), username: accounts.instagram.username })
              : t('marketing.composer.for', { page: accounts.page?.name ?? t('marketing.composer.yourPage') })}
            {sandbox ? ` ${t('marketing.composer.practice')}` : ''}
          </DialogDescription>
        </DialogHeader>

        <form id={`${id}-form`} noValidate onSubmit={(e) => { e.preventDefault(); submitAs(draft.when) }} className="flex flex-col gap-5">
          {can('products.view') && <ProductChooser value={product} onChange={chooseProduct} error={problems.product} />}

          <PostPhotos
            productId={draft.productId}
            canSeeProducts={can('products.view')}
            canUseLibrary={can('media.manage')}
            photos={draft.photos}
            onChange={(photos) => set({ photos })}
            error={problems.photos}
          />

          <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <Label htmlFor={`${id}-caption`}>{t('marketing.composer.caption')}</Label>
              <span id={`${id}-counter`} className={cn('text-xs tabular-nums', length > CAPTION_MAX ? 'font-medium text-destructive' : 'text-muted-foreground')} data-testid="caption-counter">
                {t('marketing.composer.counter', { length: length.toLocaleString('en-US'), max: CAPTION_MAX.toLocaleString('en-US') })}
                {hashtags > 0 && ` · ${t('marketing.composer.hashtags', { count: hashtags })}`}
              </span>
            </div>
            <Textarea
              id={`${id}-caption`}
              ref={captionRef}
              rows={6}
              value={draft.caption}
              placeholder={t('marketing.composer.captionPlaceholder')}
              aria-invalid={problems.caption ? true : undefined}
              aria-describedby={`${id}-counter ${id}-caption-help`}
              onChange={(e) => set({ caption: e.target.value })}
            />
            <p id={`${id}-caption-help`} className={problems.caption ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}>
              {describe('caption', t('marketing.composer.captionHelp'))}
            </p>
            <CaptionSuggestions
              key={draft.productId ?? 'none'}
              productId={draft.productId}
              onUse={(caption) => {
                set({ caption })
                captionRef.current?.focus()
              }}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-link`}>{t('marketing.composer.linkTo')}</Label>
              <Input
                id={`${id}-link`}
                list={can('marketing.view') ? `${id}-pages` : undefined}
                maxLength={255}
                autoCapitalize="none"
                spellCheck={false}
                placeholder={draft.productId ? t('marketing.composer.productPage') : '/p/eid-sale'}
                value={draft.linkUrl}
                aria-invalid={problems.link ? true : undefined}
                aria-describedby={`${id}-link-help`}
                onChange={(e) => set({ linkUrl: e.target.value })}
              />
              <p id={`${id}-link-help`} className={problems.link ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}>
                {describe(
                  'link',
                  draft.productId
                    ? t('marketing.composer.linkHelpProduct')
                    : t('marketing.composer.linkHelp'),
                )}
              </p>
              {can('marketing.view') && <LandingPagesList id={`${id}-pages`} />}
            </div>
            {can('marketing.view') && <CampaignSelect value={draft.campaignId} onChange={(campaignId) => set({ campaignId })} error={problems.campaign} />}
          </div>

          <fieldset className="flex flex-col gap-3" aria-describedby={problems.targets ? `${id}-targets-error` : undefined}>
            <legend className="mb-1 text-sm font-medium">{t('marketing.composer.postTo')}</legend>
            <div className="flex items-center gap-2">
              <Checkbox id={`${id}-facebook`} checked={draft.targets.includes('facebook')} onCheckedChange={(v) => toggleTarget('facebook', v === true)} />
              <Label htmlFor={`${id}-facebook`} className="font-normal">
                <NetworkIcon target="facebook" /> {t('marketing.composer.facebookPage', { name: accounts.page?.name ?? t('marketing.composer.yourPageShort') })}
              </Label>
            </div>
            <div className="flex flex-col gap-1">
              <div className="flex items-center gap-2">
                <Checkbox
                  id={`${id}-instagram`}
                  checked={instagram}
                  disabled={!instagramLinked && !instagram}
                  aria-describedby={instagramLinked ? undefined : `${id}-instagram-help`}
                  onCheckedChange={(v) => toggleTarget('instagram', v === true)}
                />
                <Label htmlFor={`${id}-instagram`} className="font-normal">
                  <NetworkIcon target="instagram" /> Instagram {accounts.instagram ? `@${accounts.instagram.username}` : ''}
                </Label>
              </div>
              {!instagramLinked && (
                <p id={`${id}-instagram-help`} className="pl-6 text-sm text-muted-foreground">{t('marketing.composer.noInstagram')}</p>
              )}
            </div>
            {problems.targets && <p id={`${id}-targets-error`} className="text-sm text-destructive">{problems.targets}</p>}
          </fieldset>

          {instagram && (
            <div role="note" aria-labelledby={`${id}-ig-rules`} className="rounded-md border bg-muted/40 p-3 text-sm">
              <p id={`${id}-ig-rules`} className="mb-2 font-medium">{t('marketing.composer.igRules')}</p>
              <ul className="flex flex-col gap-1.5" data-testid="instagram-rules">
                <Rule ok={draft.photos.length >= 1 && draft.photos.length <= MAX_PHOTOS}>{t('marketing.composer.rule.photos')}</Rule>
                <Rule ok={length <= CAPTION_MAX}>{t('marketing.composer.rule.caption', { max: CAPTION_MAX.toLocaleString('en-US') })}</Rule>
                <Rule ok={hashtags <= INSTAGRAM_MAX_HASHTAGS}>{t('marketing.composer.rule.hashtags', { max: String(INSTAGRAM_MAX_HASHTAGS), now: String(hashtags) })}</Rule>
                <Rule ok={null}>{t('marketing.composer.rule.links')}</Rule>
                <Rule ok={null}>{t('marketing.composer.rule.shape')}</Rule>
              </ul>
            </div>
          )}

          <fieldset className="flex flex-col gap-3">
            <legend className="mb-1 text-sm font-medium">{t('marketing.composer.when')}</legend>
            {(
              [
                { value: 'now', label: 'marketing.composer.postNow' },
                { value: 'schedule', label: 'marketing.composer.scheduleLater' },
              ] as const
            ).map((m) => (
              <div key={m.value} className="flex items-center gap-2">
                <input
                  type="radio"
                  name={`${id}-when`}
                  id={`${id}-when-${m.value}`}
                  value={m.value}
                  checked={draft.when === m.value}
                  onChange={() => set({ when: m.value })}
                  className="size-4 accent-primary"
                />
                <Label htmlFor={`${id}-when-${m.value}`} className="font-normal">{t(m.label)}</Label>
              </div>
            ))}
            {draft.when === 'schedule' && (
              <div className="flex flex-col gap-1.5 pl-6">
                <Label htmlFor={`${id}-at`}>{t('marketing.composer.postOn')}</Label>
                <Input
                  id={`${id}-at`}
                  type="datetime-local"
                  className="w-full sm:w-64"
                  value={draft.scheduledAt}
                  aria-invalid={problems.scheduled_at ? true : undefined}
                  aria-describedby={`${id}-at-help`}
                  onChange={(e) => set({ scheduledAt: e.target.value })}
                />
                <p id={`${id}-at-help`} className={problems.scheduled_at ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}>
                  {describe('scheduled_at', t('marketing.composer.timeHelp', { zone: timeZone ?? t('marketing.composer.yourZone') }))}
                </p>
              </div>
            )}
          </fieldset>

          {formError && <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">{formError}</p>}
        </form>

        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={busy}>{t('marketing.cancel')}</Button>
          <Button type="button" variant="outline" disabled={busy} onClick={() => submitAs('draft')}>
            {pendingIntent === 'draft' && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            {t('marketing.composer.saveDraft')}
          </Button>
          <Button type="submit" form={`${id}-form`} disabled={busy}>
            {(pendingIntent === 'now' || pendingIntent === 'schedule') && <Loader2Icon data-icon="inline-start" className="animate-spin" />}
            {draft.when === 'now' ? t('marketing.composer.postNow') : t('marketing.composer.schedulePost')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
