import * as React from "react"
import { cn } from "cn"
import { Dialog as DialogPrimitive } from "radix-ui"

import { Button } from "@/components/ui/button"
import { InDesignOrder, PageItem, PagePart } from "@/components/common/page-part"
import { WindowContent } from "@/components/common/page-window"
import { isOpenForDesign, WindowCtx, windowDesigns } from "@/components/common/page-window-designs"
import { XIcon } from "lucide-react"
import { useCloseLabel } from "@/components/ui/close-label"

function Dialog({
  window: id,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Root> & {
  /**
   * U5b: which window it is, so it can have a design of its own
   * (components/common/page-window.tsx). Its header, title, description and
   * footer are then the parts and items of those names.
   */
  window?: string
}) {
  // On the page builder's canvas of this window it stands open, and what is behind it is not shut off.
  const shown = isOpenForDesign(id)
  return (
    <WindowCtx value={id ?? null}>
      {id !== undefined && windowDesigns()?.ready?.(id)}
      <DialogPrimitive.Root data-slot="dialog" {...props} {...(shown && { open: true, modal: false })} />
    </WindowCtx>
  )
}

/** The page's own words, where no design has a say. */
const asIs = (standard: string) => standard

function DialogTrigger({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />
}

function DialogPortal({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />
}

function DialogClose({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />
}

function DialogOverlay({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className={cn(
        "fixed inset-0 isolate z-50 bg-black/10 duration-100 supports-backdrop-filter:backdrop-blur-xs data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0",
        className
      )}
      {...props}
    />
  )
}

function DialogContent({
  className,
  children,
  showCloseButton = true,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  showCloseButton?: boolean
}) {
  const closeLabel = useCloseLabel()
  const id = React.use(WindowCtx)
  return (
    <DialogPortal>
      <DialogOverlay />
      {id !== null && isOpenForDesign(id) && <div aria-hidden className="fixed inset-0 z-50 bg-black/10" />}
      <DialogPrimitive.Content
        data-slot="dialog-content"
        className={cn(
          "fixed top-1/2 left-1/2 z-50 grid max-h-[calc(100dvh-2rem)] w-full max-w-[calc(100%-2rem)] -translate-x-1/2 overflow-y-auto -translate-y-1/2 gap-4 rounded-xl bg-popover p-4 text-sm text-popover-foreground ring-1 ring-foreground/10 duration-100 outline-none sm:max-w-sm data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95",
          className
        )}
        {...props}
      >
        <WindowContent id={id}>{children}</WindowContent>
        {showCloseButton && (
          <DialogPrimitive.Close data-slot="dialog-close" asChild>
            <Button
              variant="ghost"
              className="absolute top-2 right-2"
              size="icon-sm"
            >
              <XIcon
              />
              <span className="sr-only">{closeLabel}</span>
            </Button>
          </DialogPrimitive.Close>
        )}
      </DialogPrimitive.Content>
    </DialogPortal>
  )
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  const header = (
    <div
      data-slot="dialog-header"
      className={cn("flex flex-col gap-2", className)}
      {...props}
    />
  )
  return React.use(WindowCtx) === null ? header : <PagePart id="header">{header}</PagePart>
}

function DialogFooter({
  className,
  showCloseButton = false,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  showCloseButton?: boolean
}) {
  const closeLabel = useCloseLabel()
  const own = React.use(WindowCtx) !== null
  const footer = (
    <div
      data-slot="dialog-footer"
      className={cn(
        "-mx-4 -mb-4 flex flex-col-reverse gap-2 rounded-b-xl border-t bg-muted/50 p-4 sm:flex-row sm:justify-end",
        className
      )}
      {...props}
    >
      {own ? <InDesignOrder>{children}</InDesignOrder> : children}
      {showCloseButton && (
        <DialogPrimitive.Close asChild>
          <Button variant="outline">{closeLabel}</Button>
        </DialogPrimitive.Close>
      )}
    </div>
  )
  return own ? <PagePart id="footer">{footer}</PagePart> : footer
}

function DialogTitle({
  className,
  children,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Title>) {
  const title = (words: (standard: string) => string) => (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn(
        "font-heading text-base leading-none font-medium",
        className
      )}
      {...props}
    >
      {typeof children === "string" ? words(children) : children}
    </DialogPrimitive.Title>
  )
  return React.use(WindowCtx) === null ? title(asIs) : <PageItem id="title" stays>{title}</PageItem>
}

function DialogDescription({
  className,
  children,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  const description = (words: (standard: string) => string) => (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn(
        "text-sm text-muted-foreground *:[a]:underline *:[a]:underline-offset-3 *:[a]:hover:text-foreground",
        className
      )}
      {...props}
    >
      {typeof children === "string" ? words(children) : children}
    </DialogPrimitive.Description>
  )
  return React.use(WindowCtx) === null ? description(asIs) : <PageItem id="description">{description}</PageItem>
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
}
