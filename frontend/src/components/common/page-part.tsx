import { use, useId, useLayoutEffect, useMemo, useState, type ComponentProps, type ElementType, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { PageHeadCtx } from './page-head'
import { PagePlacesCtx, PartFormCtx, PartViewCtx, type Help, type PartForm, type Words } from './page-part-context'

/*
 * U4: a page marks, where it draws them, its blocks (`PagePart`) and their buttons and inputs
 * (`PageItem`); a table's columns have a `column` id on their heading and cells. `PageHeader`,
 * `SectionTabs` and `ListFilterBar` mark themselves, a `FormField` with a `name` does too. The ids
 * are those of the page's definition (`<page>.design.ts`). Without a design the marks add nothing to
 * the page: no element, no request, no code. With one, features/app-designs draws the page around them.
 */

const own: Words = (standard) => standard
const asIs: Help = (standard) => standard

/** A block of the page. Give a part all of its content in one place; a `<form>` around several is a `PageForm`. */
export function PagePart({ id, children }: { id: string; children: ReactNode }): ReactNode {
  const design = use(PagePlacesCtx)
  const form = use(PartFormCtx)
  if (!design?.knows(id)) return children
  const place = design.at(id)
  // The design does without it, but an input in it needs an answer now: it comes back below the design.
  if (!place) return form && design.shows(id, form.failed) ? <div className="b-app-back">{children}</div> : null
  return createPortal(
    <PartViewCtx value={place.view}>
      <PageHeadCtx value={place.view.head}>
        {form?.off === undefined && form?.away === undefined ? (
          children
        ) : (
          <fieldset disabled={form.off} hidden={form.away && !design.canvas} className="contents">
            {children}
          </fieldset>
        )}
      </PageHeadCtx>
      {form?.id && <InForm id={form.id} place={place.element} />}
      {design.small && <SmallText place={place.element} />}
      {form?.busy && <Busy place={place.element} />}
      {form && design.shows(id, form.failed) && <Failed place={place.element} />}
    </PartViewCtx>,
    place.element,
  )
}

/** A row of `PageItem`s: a design can put them in another order. */
export function PageItems({ children, ...props }: ComponentProps<'div'>) {
  return (
    <div {...props}>
      <InDesignOrder>{children}</InDesignOrder>
    </div>
  )
}

/** The same for a row that has its own element around it. */
export function InDesignOrder({ children }: { children: ReactNode }): ReactNode {
  const view = use(PartViewCtx)
  return view ? view.items(children) : children
}

/**
 * U5: the inputs (`FormField` with a name, `PageItem`) or labelled values of a part, as `className`
 * has them: a design can change their order and how much of the row each takes. A row inside a row is
 * a `PageFields` directly in the other. `as`: the element around them, e.g. `CardContent`.
 */
export function PageFields<Of extends ElementType = 'div'>({ as, className, children, ...props }: { as?: Of; className?: string; children: ReactNode } & Omit<ComponentProps<Of>, 'as' | 'className' | 'children'>) {
  const { row, look } = use(PartViewCtx)?.fields(children, className) ?? { row: children, look: className }
  const Around: ElementType = as ?? 'div'
  return (
    <Around {...props} className={look}>
      {row}
    </Around>
  )
}

/**
 * A button, an input or a labelled value of a part. With words of its own: `{(words) => <Button>{words(t('…'))}</Button>}`.
 * `stays`: what it says now has to be seen (a warning), also when the design leaves it out.
 */
export function PageItem({ id, stays = false, children }: { id: string; stays?: boolean; children: ReactNode | ((words: Words, help: Help) => ReactNode) }): ReactNode {
  const view = use(PartViewCtx)
  const form = use(PartFormCtx)
  const draw = (words: Words, help: Help) => (typeof children === 'function' ? children(words, help) : children)
  return view ? view.item(id, draw, stays || form?.failed.has(id) === true) : draw(own, asIs)
}
/** The property that is the item's id, for components that mark themselves (features/app-designs/part-view.tsx). */
PageItem.itemProp = 'id'

/** U5: an element that only puts parts side by side; a design has its own columns. `aria-busy`: its parts are dimmed there too. */
export function PageLayout({ children, ...props }: ComponentProps<'div'>) {
  if (!use(PagePlacesCtx)) return <div {...props}>{children}</div>
  const busy = props['aria-busy']
  return busy === undefined ? children : <AroundParts busy={busy === true}>{children}</AroundParts>
}

/**
 * U5: a `<form>` over several parts. A design can put them anywhere; their inputs and buttons still
 * belong to the form (Enter, the submit button). `errors`: by the names of its inputs, so one with an
 * error always shows, also when the design leaves it or its part out, and stays while it is corrected.
 */
export function PageForm({ errors, ...props }: ComponentProps<'form'> & { errors: object }) {
  return use(PagePlacesCtx) ? <FormOverParts errors={errors} {...props} /> : <form {...props} />
}

/** U5: a `<fieldset>` over several parts: it switches all of them off together. */
export function PageFieldset(props: ComponentProps<'fieldset'>) {
  return use(PagePlacesCtx) ? <FieldsetOverParts {...props} /> : <fieldset {...props} />
}

/** U5: a tab's content that stays there while another tab is open: its parts go out of sight with it. */
export function PagePanel({ hidden, children }: { hidden: boolean; children: ReactNode }) {
  return use(PagePlacesCtx) ? <AroundParts away={hidden}>{children}</AroundParts> : children
}

const none: ReadonlySet<string> = new Set()

function FormOverParts({ errors, children, ...props }: ComponentProps<'form'> & { errors: object }) {
  const own = useId()
  const id = props.id ?? own
  const away = use(PartFormCtx)?.away
  const [failed, setFailed] = useState(none)
  // An error of a line or a translation (`lines.0.quantity`) is one of the input that holds them.
  const wrong = Object.entries(errors).flatMap(([name, error]) => (error ? [name.split('.', 1)[0]!] : []))
  // Kept: an error can go with the first key typed, and the input must not go with it.
  if (wrong.some((name) => !failed.has(name))) setFailed(new Set([...failed, ...wrong]))
  const form = useMemo<PartForm>(() => ({ id, failed, away }), [id, failed, away])
  return (
    <form {...props} id={id}>
      <PartFormCtx value={form}>{children}</PartFormCtx>
    </form>
  )
}

function FieldsetOverParts({ disabled = false, children }: ComponentProps<'fieldset'>) {
  const form = use(PartFormCtx)
  const off = disabled || form?.off === true
  return (
    <fieldset disabled={off} className="contents">
      <AroundParts off={off}>{children}</AroundParts>
    </fieldset>
  )
}

/** The parts inside learn of what stands around them, beyond what they know already. */
function AroundParts({ off, away, busy, children }: Pick<PartForm, 'off' | 'away' | 'busy'> & { children: ReactNode }) {
  const form = use(PartFormCtx)
  const inside = useMemo<PartForm>(
    () => ({ id: form?.id, failed: form?.failed ?? none, off: off ?? form?.off, away: away ?? form?.away, busy: busy ?? form?.busy }),
    [form, off, away, busy],
  )
  return <PartFormCtx value={inside}>{children}</PartFormCtx>
}

/** The figures of a part are the ones before, until the next are there. */
function Busy({ place }: { place: HTMLElement }) {
  useLayoutEffect(() => {
    place.classList.add('opacity-60')
    place.setAttribute('aria-busy', 'true')
    return () => {
      place.classList.remove('opacity-60')
      place.removeAttribute('aria-busy')
    }
  }, [place])
  return null
}

/** An input in it had an error: it shows now, also on a device the design hides it on (storefront/builder/compile-styles.ts). */
function Failed({ place }: { place: HTMLElement }) {
  useLayoutEffect(() => {
    place.setAttribute('data-failed', '')
    return () => place.removeAttribute('data-failed')
  }, [place])
  return null
}

/** The text of a part that stands in a tab is as small in its place in the design. */
function SmallText({ place }: { place: HTMLElement }) {
  useLayoutEffect(() => {
    place.classList.add('text-sm')
    return () => place.classList.remove('text-sm')
  }, [place])
  return null
}

/** What stands in the place of a part and in no form of its own belongs to the page's form. */
function InForm({ id, place }: { id: string; place: HTMLElement }) {
  useLayoutEffect(() => {
    const join = () => {
      for (const control of place.querySelectorAll<HTMLInputElement>('button, input, select, textarea')) {
        if (!control.form) control.setAttribute('form', id)
      }
    }
    join()
    const changes = new MutationObserver(join)
    changes.observe(place, { childList: true, subtree: true })
    return () => changes.disconnect()
  }, [id, place])
  return null
}
