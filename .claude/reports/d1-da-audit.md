# D1 / DA — back-office dark-mode audit (2026-12-10)

Scope: `frontend/src/{features,components,app}` (not `src/storefront/**`). Dark tokens: `index.css` `.dark {…}`; theme
bootstrap already sets `color-scheme` (index.html + `stores/theme-store.ts`), so native inputs/scrollbars follow.
Contrast numbers are WCAG ratios on the dark card `#282f36` (popover `#2b333b`).

## Real gaps (fixed)

| file:line | problem | fix |
|---|---|---|
| `index.css` (tokens) — `text-destructive` (~510 uses: form errors, negative amounts) | dark `--destructive #ed5565` as text = 3.9:1 on card, 3.7 on popover (fails AA) | dark-only rule: `text-destructive` uses `--destructive-soft-foreground` (#f499a3, ≥5.5:1), the shade badges already use. Backgrounds keep `--destructive`. |
| `index.css` (tokens) — `text-primary` (~40 text uses: links, icons) | dark `--primary #7c5cfc` as text = 3.1:1 (fails AA) | same rule: `text-primary` uses `--primary-soft-foreground` (#b5a3fd, 6.2:1). Buttons (`bg-primary text-primary-foreground`) unchanged. |
| `features/notifications/notification-bell.tsx:50` | unread count: white 10px on `bg-destructive` = 3.45:1 in dark | `dark:bg-red-700` (white 6.5:1); light unchanged |
| `features/storefront/theme/logo-colours.tsx:111` | error alert `bg-amber-50 text-amber-900` stays a light box in dark | dark partners as in `who-sees-this.tsx` (`dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-100`) |
| `features/store-builder/building/layout-panel.tsx:19-86` | "Try another layout" mini drawings: white frames + grey lines — bright white tiles in the dark editor | `dark:` partners: frame `dark:bg-muted`, lines/blocks one step lighter/darker so they read on the dark frame |
| `features/store-builder/inspector/b8a-forms.tsx:145` | `text-emerald-600` check icon, 3.8:1 in dark | `dark:text-emerald-400` (house pattern) |
| `features/store-builder/pages/demo-looks.tsx:78` | same | same |
| `features/storefront/festivals/festival-dialog.tsx:293` | same | same |

## Intentional — stay light (allow-listed in the guard test, with reasons)

| file | why |
|---|---|
| `features/sales/components/receipt.tsx` (incl. 204 cancelled stamp) | printed receipt preview: paper is white |
| `features/pos/components/stored-value-slip.tsx:36` | printed slip |
| `features/gift-cards/components/gift-code-dialog.tsx:29` | printed gift-code slip |
| `features/labels/components/label-sheets.tsx:41,81`, `features/labels/barcode/barcode-svg.tsx:20,36-39` | printed labels / barcode (black on white to scan) |
| `features/web-orders/pages/print-page.tsx` (whole page) | print page; it forces `html, body {background:#fff}` itself |
| `features/auth/components/two-factor-qr.tsx:37`, `features/marketing/components/qr-dialog.tsx:23`, `features/marketing/qr.ts:358` | QR codes must be dark-on-light to scan (SVG fills) |
| `features/store-builder/canvas-frame.tsx:468,484`, `features/store-builder/publishing/read-only-canvas.tsx:155` | the canvas iframe shows the (light) store; phone bezel is a drawing |
| `features/store-builder/insights/heat-overlay.tsx` | drawn over the store canvas |
| `features/store-builder/collab/comment-pins.tsx:42`, `features/store-builder/audience/audience-badge.tsx:32` | pins / badges over the canvas; solid fill + white text reads in both |
| `features/store-builder/experiments/arm-switchers.tsx:65` | solid violet pill over the canvas; white segment is its own contrast pair |
| `features/store-builder/inspector/hotspot-editor.tsx:144`, `features/media/components/image-editor-dialog.tsx:406` | handles drawn over a photo |
| `features/store-builder/collab/comments-panel.tsx:53` | avatar fallback: white initials on neutral-600 (7.8:1) — a solid chip, fine on both |
| `features/store-builder/controls/palette-swatches.tsx:11` | "no colour" swatch on the transparency checkerboard (universal light look) |
| `features/store-builder/inspector/seo-panel.tsx:112-156` | imitates Google / Facebook result cards (light, arbitrary hex) |
| `features/storefront/theme/logo-colours.tsx:92` | logo preview on a white box (logo's own colours) |
| theme / palette previews (`theme-page.tsx`, `global-styles.tsx`, `logo-colours.tsx` inline `style`) | show the store's own colours |
| `features/marketing/components/network-icon.tsx:12` | Facebook / Instagram brand colours |

## Checked, already fine

- Charts: `components/common/charts/*`, `store-builder/insights/daily-chart.tsx`, `experiments/experiment-chart.tsx` use
  `CHART_THEME_CLASS` (`--viz-*` with `dark:` values), `var(--card)`, `var(--muted-foreground)`; no recharts.
- Status text tokens in dark: success 5.1, warning 7.1, info 6.4 on card. All `dark:text-*` palette partners are 100–400 shades.
- Every other palette class (`red/amber/emerald/violet…`) in scope already has a `dark:` partner on the same line.
- Top bar / sidebar translucent whites (`bg-white/15`, `hover:bg-white/20`) sit on the purple / dark top bar — fine.
- POS till (`features/pos`): only the stored-value slip (printed) hard-codes colours.
- Page-builder editor shell (rail, panels, toolbar, dialogs): tokens throughout except the items above; on-canvas chrome
  keeps light builder accents via `.dark .builder-on-page` (index.css).

## Not fixed (out of scope / pre-existing, light mode)

- `text-warning` (#f8ac59) as text on white is ~1.9:1 in **light** mode (32 uses) — a light-mode issue; D1 keeps light unchanged.
- Hover-only variants (`hover:text-destructive`) keep the base token — none found in scope today.
