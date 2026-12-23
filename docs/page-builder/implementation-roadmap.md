# Page builder — implementation roadmap (2026-12-23)

The core editing workflow (the brief's P0: stable drag and drop, reliable save, component editing, responsive preview, validation, undo / redo) is already in place and tested. No critical bug was found in the audit, so no P0 work is open.

| Phase | Content | Size | Status |
|---|---|---|---|
| PB0 | Audit, inventory, gap analysis, these docs | — | Done 2026-12-23 |
| PB1 | Duplicate page (G1) | S | Done 2026-12-23 |
| PB2 | B24e Bangla-first inspector (G2) | M | Proposed — checkpoint with the owner first |
| PB3 | Right-click menu on canvas and layers (G4) | S–M | Proposed |
| PB4 | Version retention policy (G3) — measure, then decide (e.g. keep the last N published versions plus every named one) | S + decision | Proposed; needs a decision because versions double as history |
| Later | Custom canonical / `nofollow` (G5), media folders (G6, Media module), duplicate for popups / globals (G8), shared publish hook (G7) | S each | On request |

Rules for each phase: one bounded slice, backend + frontend + tests + CHANGELOG / API docs, checkpoint with the owner before the next.
