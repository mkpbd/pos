#!/usr/bin/env node
// Drives the admin SPA (frontend/) in real Chromium and runs one scenario file against it.
//
//   node .claude/skills/run-pos/driver.mjs <scenario.mjs>        (from the repo root)
//
// - Reuses a Vite dev server already answering on PORT (default 5173); otherwise starts
//   `npm run dev` in frontend/ and stops it again at the end.
// - Playwright comes from frontend/node_modules (the repo root has no node_modules).
// - A scenario is an ES module: `export default async ({ page, canvas, shot, expect, mod, base }) => { ... }`.
//   It installs its own mocks (see builder-mock.mjs) before calling page.goto.
// - Screenshots go to SHOTS (default <os tmp>/pos-run-shots). On failure: fail.png + exit 1.
// - Env: PORT, SHOTS, HEADED=1 (show the browser).
import { spawn, execSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '../../..')
const frontend = join(root, 'frontend')
const { chromium, expect } = createRequire(join(frontend, 'package.json'))('@playwright/test')

const scenarioPath = process.argv[2]
if (!scenarioPath) {
  console.error('usage: node .claude/skills/run-pos/driver.mjs <scenario.mjs>')
  process.exit(2)
}
const port = Number(process.env.PORT ?? 5173)
const base = `http://localhost:${port}`
const shots = process.env.SHOTS ?? join(tmpdir(), 'pos-run-shots')
mkdirSync(shots, { recursive: true })

const up = async () => {
  try {
    return (await fetch(base)).ok
  } catch {
    return false
  }
}

let vite = null
if (!(await up())) {
  console.log(`[driver] starting Vite on ${port}…`)
  vite = spawn(`npm run dev -- --strictPort --port ${port}`, { cwd: frontend, shell: true, stdio: 'ignore' })
  const until = Date.now() + 60_000
  while (!(await up())) {
    if (Date.now() > until) throw new Error(`Vite did not answer on ${base} within 60s`)
    await new Promise((r) => setTimeout(r, 500))
  }
}
const stopVite = () => {
  if (!vite) return
  // shell: true on Windows means cmd.exe -> npm -> node; only a tree kill stops Vite itself.
  if (process.platform === 'win32') execSync(`taskkill /pid ${vite.pid} /T /F`, { stdio: 'ignore' })
  else vite.kill('SIGTERM')
  vite = null
}

const browser = await chromium.launch({ headless: !process.env.HEADED })
const context = await browser.newContext({ baseURL: base, viewport: { width: 1600, height: 1000 } })
// B21: a first-time builder user gets Easy mode and a guided tour over the editor. Any
// `pos.builder.*` key marks a returning user, so the full editor opens with nothing over it.
await context.addInitScript(() => {
  if (localStorage.getItem('pos.builder.commands.recent') === null) localStorage.setItem('pos.builder.commands.recent', '[]')
})
const page = await context.newPage()
const errors = []
page.on('pageerror', (err) => errors.push(err.message))
page.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()))

const shot = async (name) => {
  const file = join(shots, `${name}.png`)
  await page.screenshot({ path: file })
  console.log(`[shot] ${file}`)
  return file
}

let code = 0
try {
  const scenario = (await import(pathToFileURL(resolve(scenarioPath)).href)).default
  await scenario({
    page,
    // The builder renders the page inside this iframe; elements on the page live in it.
    canvas: page.frameLocator('[data-testid="builder-canvas"]'),
    shot,
    expect,
    mod: process.platform === 'darwin' ? 'Meta' : 'Control',
    base,
  })
  console.log('[driver] scenario passed')
} catch (err) {
  code = 1
  console.error('[driver] scenario FAILED:', err.message)
  await shot('fail').catch(() => {})
} finally {
  if (errors.length) console.log(`[driver] browser console errors (${errors.length}):\n  ` + errors.slice(0, 10).join('\n  '))
  await browser.close()
  stopVite()
}
process.exit(code)
