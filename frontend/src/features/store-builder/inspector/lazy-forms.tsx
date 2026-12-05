import { LoadingBlock, onDemand } from '../on-demand'

/*
 * B23a: each element family's inspector form loads the first time an element of that family is
 * selected (or set up); the common forms (section, column, heading, text, image, button, divider,
 * spacer, inner row) and the Style tab stay in the editor's first chunk.
 */
const formLoading = <LoadingBlock className="h-48" />

export const B4Form = onDemand(() => import('./b4-forms').then((m) => m.B4Form), formLoading)
export const B6Form = onDemand(() => import('./b6-forms').then((m) => m.B6Form), formLoading)
export const B8aForm = onDemand(() => import('./b8a-forms').then((m) => m.B8aForm), formLoading)
export const B8bForm = onDemand(() => import('./b8b-forms').then((m) => m.B8bForm), formLoading)
export const B14Form = onDemand(() => import('./b14-forms').then((m) => m.B14Form), formLoading)
export const B17Form = onDemand(() => import('./b17-forms').then((m) => m.B17Form), formLoading)
export const B19Form = onDemand(() => import('./b19-forms').then((m) => m.B19Form), formLoading)
export const B20Form = onDemand(() => import('./b20-forms').then((m) => m.B20Form), formLoading)
export const P2aForm = onDemand(() => import('./order-form').then((m) => m.P2aForm), formLoading)
export const ProductForm = onDemand(() => import('./product-forms').then((m) => m.ProductForm), formLoading)
export const WrappedSectionForm = onDemand(() => import('./wrapped-form').then((m) => m.WrappedSectionForm), formLoading)
export const PopupSettingsPanel = onDemand(() => import('./popup-settings').then((m) => m.PopupSettingsPanel), formLoading)
export const SeoPanel = onDemand(() => import('./seo-panel').then((m) => m.SeoPanel), formLoading)

/** The rich text editor (Tiptap, the biggest single part) loads when the first text field shows. */
export const RichTextEditor = onDemand(
  () => import('@/features/content/components/rich-text-editor').then((m) => m.RichTextEditor),
  <LoadingBlock className="h-36 border" />,
)

/** Fetches every form above ahead of use (tests that render them straight away). */
export function preloadInspectorForms(): Promise<unknown> {
  return Promise.all([B4Form, B6Form, B8aForm, B8bForm, B14Form, B17Form, B19Form, B20Form, P2aForm, ProductForm, WrappedSectionForm, PopupSettingsPanel, SeoPanel, RichTextEditor].map((form) => form.preload()))
}
