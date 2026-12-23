# Page builder — pending improvements (2026-12-23)

Open, in proposed order. Details and evidence: [feature-gap-analysis.md](feature-gap-analysis.md).

Round 1 (G1–G8 and the PB3 follow-up, PB9) is done. Round 2 proposals, waiting for approval, in order of user benefit:

1. **R1 — toolbar at the top of the page (G11).** When the selected item is the first on the page, keep the toolbar from covering the next item: place it inside the item's top-right corner when that hides less, or leave a 36 px strip above the page in the editor only. Frontend only.
2. **R2 — browser smoke scenario (G12).** Keep the round-2 walk (library search, add, drag, edit, undo / redo, devices, layers, duplicate, publish dialog) as `scenarios/builder-smoke.mjs` in the run-pos skill, run before each page-builder commit. No product code.
3. **R3 — wider mocked backend.** Add templates, media and page-list routes to `builder-mock.mjs` so those panels can be checked in the browser too.
4. **R4 — saved pages on the storefront.** Today saved pages are checked against the server's save rules (25 / 25 pass, see testing-report). Add a read-only check that each published page also renders in the storefront without errors.

Not planned (by design): file-upload form field, real-time co-editing, meta keywords, page scripts.

Not verified: PB1–PB9 and MF1 were not exercised in a real browser (no Playwright run, per the project's default); coverage is unit / feature tests only.
