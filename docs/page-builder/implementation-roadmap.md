# Page builder — implementation roadmap (2026-12-23)

The core editing workflow (the brief's P0: stable drag and drop, reliable save, component editing, responsive preview, validation, undo / redo) is already in place and tested. No critical bug was found in the audit, so no P0 work is open.

| Phase | Content | Size | Status |
|---|---|---|---|
| PB0 | Audit, inventory, gap analysis, these docs | — | Done 2026-12-23 |
| PB1 | Duplicate page (G1) | S | Done 2026-12-23 |
| PB2 | B24e Bangla-first inspector (G2) | M | Done 2026-12-23 |
| PB3 | Right-click menu on canvas and layers (G4) | S–M | Done 2026-12-23 |
| PB4 | Version retention policy (G3) — measure, then decide (e.g. keep the last N published versions plus every named one) | S + decision | Done 2026-12-23 (keep newest 50 + every named one) |
| PB5 | Custom canonical / `nofollow` (G5) | S | Done 2026-12-23 |
| MF1 | Media folders (G6, Media module) | M | Done 2026-12-23 |
| PB6 | Duplicate for popups (G8) | S | Done 2026-12-23 |
| PB7 | Duplicate for global sections (G8) | S | Done 2026-12-23 |
| PB8 | Shared publish hook (G7) | S | Done 2026-12-23 |
| PB9 | Right-click menu for several selected items (PB3 follow-up) | S | Done 2026-12-23 |

Rules for each phase: one bounded slice, backend + frontend + tests + CHANGELOG / API docs, checkpoint with the owner before the next.
