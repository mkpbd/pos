# AT1 — Attribute Master on product options

Finding: product "attributes" = `products.options` jsonb + `product_variants.option_values`; Attribute Master (`attributes`, `attribute_values`) links by case-insensitive name. Edit-page VariantGrid already had master name datalist + value chips; PO1 new-product card (892469dc) had only plain inputs + hard-coded Size/Color.

Changes (frontend only; no API/DB change):
- NEW frontend/src/features/products/components/attribute-picks.tsx (AttributeNameList, AttributeValuePicks)
- frontend/src/features/products/components/new-product-options.tsx (master shortcuts, name datalist, value picks)
- frontend/src/features/products/components/variant-grid.tsx (inline chips -> shared component)
- i18n en/bn products.ts: products.grid.customOption
- product-editor-page.test.tsx: PO1 test uses master "Colour"; new AT1 test
- CHANGELOG.md

Checks: tsc 0; oxlint 0 (no new warnings); vitest full 553 files / 4354 tests pass. Backend untouched, not re-run.
Not done: listing "specifications" (label/value, Online store section) left as-is — separate from options.
