#!/usr/bin/env node
/*
 * B23a: the page builder's first-open bundle budget. Reads a Vite manifest and adds up what the
 * browser downloads when the editor opens (the editor page chunk plus every chunk it imports
 * statically, minus what the back office already loaded), what the canvas iframe loads and
 * (B24d) the phone quick editor's own chunk.
 * Fails when any of them grows past its budget (the B23a size + 10 %).
 *
 *   npm run check:builder-bundle
 *   (= npx vite build --manifest --outDir <dir> && node scripts/builder-bundle-budget.mjs <dir>)
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'

/** Gzipped bytes: the B23a sizes + 10 % (editor 358 688, editor page chunk 93 747, canvas 431 582). */
const BUDGET = {
  /** Everything the editor page downloads when it opens (its chunk and the chunks it imports, not those the back office already has). */
  editor: 394_557,
  /** The editor page's own chunk. */
  editorChunk: 103_122,
  /** The canvas iframe (/admin/builder-canvas) with all it imports. */
  canvas: 474_740,
  /** B24d: the phone quick editor's own chunk (loaded on demand below 768 px; B24d size 8 279 + 10 %). */
  quickChunk: 9_107,
}

const dir = process.argv[2] ?? 'dist'
const manifest = JSON.parse(readFileSync(join(dir, '.vite', 'manifest.json'), 'utf8'))

/** Every chunk loaded by `key` and its static imports. */
function closure(key, seen = new Set()) {
  if (seen.has(key) || !manifest[key]) return seen
  seen.add(key)
  for (const next of manifest[key].imports ?? []) closure(next, seen)
  return seen
}

function size(keys) {
  let raw = 0
  let gzip = 0
  for (const key of keys) {
    const bytes = readFileSync(join(dir, manifest[key].file))
    raw += bytes.length
    gzip += gzipSync(bytes).length
  }
  return { raw, gzip, chunks: keys.length }
}

const admin = closure('index.html')
const editorKeys = [...closure('src/features/store-builder/pages/editor-page.tsx')].filter((key) => !admin.has(key))
const results = {
  editor: size(editorKeys),
  editorChunk: size(['src/features/store-builder/pages/editor-page.tsx']),
  canvas: size([...closure('builder-canvas.html')]),
  quickChunk: size(['src/features/store-builder/quick-edit/quick-editor.tsx']),
}

const kb = (n) => `${(n / 1024).toFixed(1)} kB`
let failed = false
for (const [name, r] of Object.entries(results)) {
  const budget = BUDGET[name]
  const over = budget > 0 && r.gzip > budget
  failed ||= over
  console.log(`${name.padEnd(12)} ${kb(r.raw).padStart(10)} raw  ${kb(r.gzip).padStart(9)} gzip  ${String(r.chunks).padStart(3)} chunks${budget ? `  budget ${kb(budget)}${over ? '  OVER' : ''}` : ''}`)
}
if (failed) {
  console.error('The builder bundle grew past its budget: load the new code on demand (React.lazy), or raise the budget on purpose.')
  process.exit(1)
}
