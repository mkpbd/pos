// Records the Bangla video walkthrough "set up an online store from zero" (docs/manual/ONLINE_STORE_SETUP_VIDEO.bn.md).
// Not a test: it drives the real app once, with on-screen Bangla captions, and saves a .webm plus chapter times.
//
// Needs (see the guide): backend with POS_REGISTRATION_ENABLED=true and raised POS_*_RATE_LIMIT, a queue worker,
// and the Vite dev server on :5173 proxying to it. Every run registers a NEW shop, so give each run its own SHOP.
//   SHOP=nakshi node scripts/record-online-store-video.mjs
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from '@playwright/test'

const here = dirname(fileURLToPath(import.meta.url))
const IMAGES = resolve(here, '../../backend/database/seeders/demo-themes/images/handmade')
const OUT = resolve(here, '../../docs/manual/video')
const SHOTS = resolve(here, '../../docs/manual/images')
const SHOP = process.env.SHOP ?? 'nakshi'
const PORT = Number(process.env.E2E_PORT ?? 5173)
const ADMIN = `http://localhost:${PORT}/admin`
const STORE = `http://${SHOP}.shop.localhost:${PORT}`
const HEADED = !!process.env.HEADED
const SIZE = { width: 1366, height: 768 }

const OWNER = { business: 'Nakshi Ghor', name: 'Rina Akter', email: `owner@${SHOP}.test`, password: 'Demo12345' }
const STORE_NAME = 'নকশি ঘর'
const CATEGORIES = ['Candles', 'Ceramics', 'Jewellery']
const PRODUCTS = [
  { name: 'Sandalwood Soy Candle', description: 'Hand-poured soy wax candle with sandalwood scent. Burns for about 40 hours.', category: 'Candles', cost: '300', price: '650', compare: '800', stock: '25', featured: true, images: ['soy-candle.jpg', 'soy-candle-2.jpg'] },
  { name: 'Stoneware Coffee Mug', description: 'Wheel-thrown stoneware mug, 350 ml, food-safe glaze.', category: 'Ceramics', cost: '220', price: '450', stock: '40', featured: true, images: ['stoneware-mug.jpg', 'stoneware-mug-2.jpg'] },
  { name: 'Brass Leaf Earrings', description: 'Light hand-hammered brass earrings with leaf shape.', category: 'Jewellery', cost: '400', price: '850', stock: '15', featured: true, images: ['brass-earrings.jpg'] },
  { name: 'Ceramic Flower Vase', description: 'Matte white ceramic vase, 20 cm tall.', category: 'Ceramics', cost: '500', price: '1100', stock: '10', featured: false, images: ['ceramic-vase.jpg'] },
]
const CUSTOMER = { name: 'Sumaiya Islam', phone: '01712345678', area: 'Dhanmondi', street: 'House 12, Road 5' }

const chapters = []
let started = 0
let current = { chapter: '', text: '' }

// ---- on-screen helpers -------------------------------------------------------------------------

/** Paints the caption bar (bottom) and chapter tag (top-left). Never takes clicks. */
async function paint(page) {
  await page.evaluate(({ chapter, text }) => {
    let bar = document.getElementById('__demo_caption')
    if (!bar) {
      bar = document.createElement('div')
      bar.id = '__demo_caption'
      bar.style.cssText = 'position:fixed;left:50%;bottom:18px;transform:translateX(-50%);max-width:88vw;z-index:2147483647;pointer-events:none;'
        + 'background:rgba(17,24,39,.88);color:#fff;font:600 21px/1.45 "Nirmala UI","Noto Sans Bengali",sans-serif;padding:10px 22px;border-radius:12px;'
        + 'box-shadow:0 6px 24px rgba(0,0,0,.35);text-align:center;'
      document.documentElement.appendChild(bar)
    }
    let tag = document.getElementById('__demo_chapter')
    if (!tag) {
      tag = document.createElement('div')
      tag.id = '__demo_chapter'
      tag.style.cssText = 'position:fixed;right:14px;bottom:86px;z-index:2147483647;pointer-events:none;background:#b45309;color:#fff;'
        + 'font:600 14px/1.3 "Nirmala UI","Noto Sans Bengali",sans-serif;padding:5px 12px;border-radius:999px;'
      document.documentElement.appendChild(tag)
    }
    bar.textContent = text
    bar.style.display = text ? 'block' : 'none'
    tag.textContent = chapter
    tag.style.display = chapter ? 'block' : 'none'
  }, current).catch(() => {})
}

/** A visible cursor dot that follows the (virtual) mouse, so viewers see where we click. */
const CURSOR = `
  addEventListener('DOMContentLoaded', () => {
    const dot = document.createElement('div')
    dot.style.cssText = 'position:fixed;left:0;top:0;width:22px;height:22px;margin:-11px 0 0 -11px;border-radius:50%;z-index:2147483647;pointer-events:none;'
      + 'background:rgba(234,88,12,.35);border:2px solid #ea580c;transition:transform .12s;'
    document.documentElement.appendChild(dot)
    addEventListener('mousemove', (e) => { dot.style.left = e.clientX + 'px'; dot.style.top = e.clientY + 'px' }, true)
    addEventListener('mousedown', () => { dot.style.transform = 'scale(.6)' }, true)
    addEventListener('mouseup', () => { dot.style.transform = 'scale(1)' }, true)
  })`

async function chapter(page, title) {
  chapters.push({ title, seconds: Math.round((Date.now() - started) / 1000) })
  current = { chapter: title, text: '' }
  console.log(`[${chapters.at(-1).seconds}s] ${title}`)
  await paint(page)
}

/** Shows a caption and gives viewers time to read it. */
async function say(page, text, ms = 2600) {
  current = { ...current, text }
  await paint(page)
  await page.waitForTimeout(ms)
}

async function pointAt(page, locator) {
  await locator.scrollIntoViewIfNeeded()
  const box = await locator.boundingBox()
  if (box) await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 18 })
  await locator.evaluate((el) => {
    const prev = el.style.outline
    el.style.outline = '3px solid #ea580c'
    el.style.outlineOffset = '2px'
    setTimeout(() => { el.style.outline = prev }, 900)
  }).catch(() => {})
  await page.waitForTimeout(350)
}

async function click(page, locator, pause = 600) {
  await locator.waitFor({ state: 'visible' })
  await pointAt(page, locator)
  await locator.click()
  await page.waitForTimeout(pause)
}

/** Types like a person (visible keystrokes). */
async function type(page, locator, text) {
  await locator.waitFor({ state: 'visible' })
  await pointAt(page, locator)
  await locator.click()
  await locator.fill('')
  await locator.pressSequentially(text, { delay: text.length > 40 ? 18 : 55 })
  await page.waitForTimeout(250)
}

async function choose(page, combobox, option) {
  await click(page, combobox, 400)
  await click(page, page.getByRole('option', { name: option, exact: true }).first(), 500)
}

async function toast(page, text) {
  await page.getByText(text).first().waitFor({ state: 'visible', timeout: 20_000 })
  await page.waitForTimeout(700)
}

async function go(page, url) {
  await page.goto(url)
  await page.waitForLoadState('networkidle').catch(() => {})
  await paint(page)
  await page.waitForTimeout(700)
}

/** Native <select>: options read "Dhaka (ঢাকা)", so pick by the English start of the text. */
async function pickByText(select, prefix) {
  await select.page().waitForFunction(({ id, prefix }) => [...(document.getElementById(id)?.options ?? [])].some((o) => o.text.trim().startsWith(prefix)),
    { id: await select.getAttribute('id'), prefix }, { timeout: 20_000 })
  const label = await select.evaluate((el, prefix) => [...el.options].find((o) => o.text.trim().startsWith(prefix)).text.trim(), prefix)
  await select.selectOption({ label })
}

/** Still for the written guide (docs/manual/images/video-*.png), caption included. */
async function snap(page, name) {
  await page.waitForTimeout(300)
  await page.screenshot({ path: join(SHOTS, `video-${name}.png`) })
}

const img = (file) => join(IMAGES, file)

// ---- the walkthrough -----------------------------------------------------------------------------

async function register(page) {
  await chapter(page, '১. নতুন দোকান খোলা (রেজিস্টার)')
  await go(page, `${ADMIN}/register`)
  await say(page, 'প্রথমে নিজের ব্যবসার জন্য একটা অ্যাকাউন্ট খুলি — ঠিকানা: /admin/register')
  await type(page, page.getByLabel('Business name'), OWNER.business)
  await say(page, 'Business name-এ দোকানের নাম, নিচে মালিকের নাম, ই-মেইল আর পাসওয়ার্ড দিন', 1800)
  await type(page, page.getByLabel('Your name'), OWNER.name)
  await type(page, page.getByLabel('E-mail'), OWNER.email)
  await type(page, page.getByLabel('Password', { exact: true }), OWNER.password)
  await type(page, page.getByLabel('Confirm password'), OWNER.password)
  await say(page, 'পাসওয়ার্ডে অন্তত ৮ অক্ষর, অক্ষর আর সংখ্যা দুটোই থাকবে। এবার "Create account"', 2200)
  await click(page, page.getByRole('button', { name: 'Create account' }))
  await page.waitForURL(/\/admin\/(dashboard|pos|sales)/, { timeout: 30_000 })
  await page.waitForLoadState('networkidle').catch(() => {})
  await say(page, 'দোকান তৈরি! সফটওয়্যার নিজে থেকেই "Main Branch" আর "Main Store" বানিয়ে দেয়', 3200)
  await snap(page, '01-registered')
}

async function catalog(page) {
  await chapter(page, '২. ইউনিট ও ক্যাটাগরি')
  await go(page, `${ADMIN}/catalog`)
  await say(page, 'পণ্য যোগ করার আগে মাপের একক (Unit) লাগবে। CATALOG → Units')
  await click(page, page.getByRole('tab', { name: 'Units' }))
  await click(page, page.getByRole('button', { name: 'New unit' }))
  const unitDialog = page.getByRole('dialog')
  await type(page, unitDialog.getByLabel('Name', { exact: true }), 'Piece')
  await type(page, unitDialog.getByLabel('Code', { exact: true }), 'pcs')
  await click(page, unitDialog.getByRole('button', { name: 'Create unit' }))
  await toast(page, 'Piece saved.')
  await say(page, 'এবার Categories ট্যাবে দোকানের ভাগগুলো (ক্যাটাগরি) বানাই')
  await click(page, page.getByRole('tab', { name: 'Categories' }))
  for (const name of CATEGORIES) {
    await click(page, page.getByRole('button', { name: 'New category' }))
    const dialog = page.getByRole('dialog')
    await type(page, dialog.getByLabel('Name', { exact: true }), name)
    await click(page, dialog.getByRole('button', { name: 'Create category' }))
    await toast(page, `${name} saved.`)
  }
  await say(page, 'তিনটি ক্যাটাগরি তৈরি: Candles, Ceramics, Jewellery', 2200)
  await snap(page, '02-categories')
}

async function product(page, p, index) {
  const first = index === 0
  await go(page, `${ADMIN}/products/new`)
  if (first) await say(page, 'PRODUCTS → New product। নাম, বিবরণ, একক আর ক্যাটাগরি দিন')
  else await say(page, `${index + 1} নম্বর পণ্য: ${p.name}`, 1500)
  await type(page, page.getByLabel('Name', { exact: true }), p.name)
  await type(page, page.getByLabel('Description', { exact: true }), p.description)
  await choose(page, page.getByRole('combobox').filter({ hasText: 'Choose a unit' }), 'Piece (pcs)')
  await choose(page, page.getByRole('combobox').filter({ hasText: 'Uncategorised' }), p.category)
  if (first) await say(page, 'কেনা দাম (Cost price) আর বিক্রির দাম (Selling price) দিন। SKU খালি রাখলে নিজে বসে যায়', 2600)
  await type(page, page.getByLabel('Cost price', { exact: true }), p.cost)
  await type(page, page.getByLabel('Selling price', { exact: true }), p.price)
  if (first) await say(page, 'Images অংশে "Add image" চেপে পণ্যের ছবি দিন (JPG/PNG/WebP, প্রতিটা ২ MB পর্যন্ত)', 2600)
  const upload = page.getByLabel('Upload image')
  await pointAt(page, page.getByRole('button', { name: 'Add image' }).first())
  await upload.setInputFiles(p.images.map(img))
  await page.waitForTimeout(1200)
  if (first) await snap(page, '03-product-form')
  await click(page, page.getByRole('button', { name: 'Create product' }))
  await page.waitForURL(/\/admin\/products\/[0-9a-f-]{36}$/, { timeout: 30_000 })
  await toast(page, `${p.name} created.`)
  await page.waitForLoadState('networkidle').catch(() => {})

  if (first) await say(page, 'পণ্য তৈরি হলো। এবার স্টক দিই — দোকানে কয়টা আছে (Adjust)')
  await click(page, page.getByRole('button', { name: 'Adjust stock of Default' }))
  const dialog = page.getByRole('dialog')
  await choose(page, dialog.getByRole('combobox', { name: 'Store for the stock change' }), 'Main Store (MAIN)')
  await type(page, dialog.getByLabel('Add to Default'), p.stock)
  await click(page, dialog.getByRole('button', { name: 'Add stock' }))
  await toast(page, 'Stock updated')

  const listing = page.getByRole('form', { name: 'Online listing' })
  await listing.scrollIntoViewIfNeeded()
  if (first) await say(page, 'নিচে "Online listing" — Published চালু করলে পণ্যটি অনলাইন দোকানে দেখা যাবে', 3000)
  await click(page, listing.getByRole('switch', { name: 'Published' }))
  if (p.featured) {
    if (first) await say(page, 'Featured চালু করলে হোমপেজের "বাছাই করা পণ্য"-তে আসবে', 2200)
    await click(page, listing.getByRole('switch', { name: 'Featured' }))
  }
  if (p.compare) {
    if (first) await say(page, 'Compare-at price-এ আগের দাম দিলে দোকানে কাটা দাম আর ছাড় দেখায়', 2400)
    await type(page, listing.getByLabel(/^Compare-at price for/), p.compare)
  }
  await click(page, listing.getByRole('button', { name: 'Save online listing' }))
  await toast(page, 'Online listing saved.')
  if (first) await snap(page, '04-online-listing')
}

async function products(page) {
  await chapter(page, '৩. পণ্য, ছবি, স্টক ও অনলাইনে তোলা')
  for (const [i, p] of PRODUCTS.entries()) await product(page, p, i)
  await go(page, `${ADMIN}/products`)
  await say(page, 'চারটি পণ্য তৈরি — ছবি, স্টক আর অনলাইন লিস্টিংসহ', 2600)
  await snap(page, '05-products')
}

async function settings(page) {
  await chapter(page, '৪. অনলাইন দোকান চালু করা')
  await go(page, `${ADMIN}/storefront`)
  await say(page, 'ONLINE STORE → Settings। প্রথমে দোকানের ওয়েব ঠিকানা (Domain) যোগ করি')
  await type(page, page.getByLabel('New domain'), `${SHOP}.shop.localhost`)
  await say(page, `আসল সার্ভারে নিজের ডোমেইন দেবেন (যেমন nakshighor.com); এখানে টেস্টের ঠিকানা ${SHOP}.shop.localhost`, 2800)
  await click(page, page.getByRole('button', { name: 'Add domain' }))
  await toast(page, `${SHOP}.shop.localhost added.`)

  await say(page, 'Store name-এ ক্রেতারা যে নাম দেখবেন — বাংলায় লেখা যায়')
  await type(page, page.getByLabel('Store name'), STORE_NAME)
  await click(page, page.getByRole('button', { name: 'Save details' }))
  await toast(page, 'Store details saved.')

  await say(page, 'Fulfilment store: অনলাইন অর্ডারের মাল কোন স্টোর থেকে যাবে — এটা না দিলে স্টক শূন্য দেখায়', 3200)
  await choose(page, page.getByRole('combobox', { name: 'Fulfilment store' }), 'Main Store (MAIN)')
  await toast(page, 'Fulfilment store saved.')

  await say(page, 'সব ঠিক থাকলে "Store open to customers" চালু করুন — দোকান খুলে গেল!', 2600)
  await click(page, page.getByRole('switch', { name: 'Store open to customers' }))
  await toast(page, 'The online store is open.')
  await snap(page, '06-store-open')
  await say(page, 'লগইন ছাড়া (অতিথি হিসেবে) অর্ডার — "Allow guest checkout" আগে থেকেই চালু থাকে', 2600)
}

async function theme(page) {
  await chapter(page, '৫. দোকানের চেহারা (থিম)')
  await go(page, `${ADMIN}/storefront/theme`)
  await say(page, 'ONLINE STORE → Theme। হাতের কাজের দোকানের জন্য "Handmade" প্রিসেট বাছি')
  await click(page, page.getByTestId('preset-handmade'))
  await click(page, page.getByRole('button', { name: 'Apply preset' }).first())
  await click(page, page.getByRole('alertdialog').getByRole('button', { name: 'Apply preset' }))
  await page.waitForTimeout(1000)
  await say(page, 'প্রিসেট শুধু খসড়ায় বসে। ক্রেতাদের দেখাতে "Publish" চাপুন', 2400)
  await click(page, page.getByRole('button', { name: 'Publish', exact: true }).first())
  await click(page, page.getByRole('alertdialog').or(page.getByRole('dialog')).getByRole('button', { name: 'Publish', exact: true }))
  await page.waitForTimeout(1500)
  await snap(page, '07-theme')
}

async function banner(page) {
  await chapter(page, '৬. ব্যানার ও হোমপেজ')
  await go(page, `${ADMIN}/storefront/banners`)
  await say(page, 'ONLINE STORE → Banners। হোমপেজের বড় ছবির (Hero slider) জন্য একটা ব্যানার বানাই')
  await click(page, page.getByRole('button', { name: 'Add banner' }).first())
  const dialog = page.getByRole('dialog', { name: 'New banner' })
  await type(page, dialog.getByLabel('Name', { exact: true }), 'Handmade welcome')
  await click(page, dialog.getByRole('button', { name: 'Choose' }).first())
  const media = page.getByRole('dialog', { name: 'Banner image' })
  await say(page, 'ছবি আপলোড করলে নিজেই বাছাই হয়ে যায় → "Use image"', 1800)
  await media.getByLabel('Upload images').setInputFiles(img('banner-artisan.jpg'))
  await click(page, media.getByRole('button', { name: 'Use image' }), 1000)
  await type(page, dialog.getByLabel('Headline', { exact: true }), 'হাতে বানানো, ভালোবাসায় মোড়ানো')
  await type(page, dialog.getByLabel('Link', { exact: true }), '/shop')
  await click(page, dialog.getByRole('button', { name: 'Add banner' }))
  await toast(page, 'Banner added.')

  await go(page, `${ADMIN}/storefront/homepage`)
  await say(page, 'ব্যানার একা দেখায় না — ONLINE STORE → Homepage-এ সেকশন যোগ করতে হয়')
  await click(page, page.getByRole('button', { name: 'Add section' }).first())
  await click(page, page.getByRole('dialog').getByRole('button', { name: 'Hero slider' }))
  const hero = page.getByRole('dialog')
  await choose(page, hero.getByRole('combobox', { name: 'Add a banner' }), 'Handmade welcome')
  await click(page, hero.getByRole('button', { name: 'Add section' }))
  await toast(page, 'Section added')

  await say(page, 'এবার পণ্যের গ্রিড: Featured products — যে পণ্যে Featured চালু করেছিলাম', 2400)
  await click(page, page.getByRole('button', { name: 'Add section' }).first())
  await click(page, page.getByRole('dialog').getByRole('button', { name: 'Product grid' }))
  const grid = page.getByRole('dialog')
  await type(page, grid.getByLabel('Title', { exact: true }), 'বাছাই করা পণ্য')
  await choose(page, grid.getByRole('combobox', { name: 'Products', exact: true }), 'Featured products')
  await click(page, grid.getByRole('button', { name: 'Add section' }))
  await toast(page, 'Section added')

  await click(page, page.getByRole('button', { name: 'Add section' }).first())
  await click(page, page.getByRole('dialog').getByRole('button', { name: 'Product grid' }))
  const fresh = page.getByRole('dialog')
  await type(page, fresh.getByLabel('Title', { exact: true }), 'নতুন এসেছে')
  await choose(page, fresh.getByRole('combobox', { name: 'Products', exact: true }), 'New arrivals')
  await click(page, fresh.getByRole('button', { name: 'Add section' }))
  await toast(page, 'Section added')
  await say(page, 'হোমপেজে তিনটি সেকশন: ব্যানার, বাছাই করা পণ্য, নতুন এসেছে', 2400)
  await snap(page, '08-homepage')
}

async function shipping(page) {
  await chapter(page, '৭. ডেলিভারি চার্জ ও ক্যাশ অন ডেলিভারি')
  await go(page, `${ADMIN}/storefront/shipping`)
  await say(page, 'ONLINE STORE → Shipping। জেলা অনুযায়ী এলাকা (Zone) আর চার্জ ঠিক করি')
  await click(page, page.getByRole('button', { name: 'New zone' }).first())
  let dialog = page.getByRole('dialog')
  await type(page, dialog.getByLabel('Zone name'), 'Inside Dhaka')
  await click(page, dialog.getByRole('checkbox', { name: 'Dhaka', exact: true }))
  await click(page, dialog.getByRole('button', { name: 'Create zone' }))
  await page.waitForTimeout(1200)
  await click(page, page.getByRole('button', { name: 'Add method' }).first())
  dialog = page.getByRole('dialog')
  await type(page, dialog.getByLabel('Name', { exact: true }), 'Home delivery')
  await type(page, dialog.getByLabel('Delivery fee (BDT)'), '60')
  await say(page, 'ঢাকার ভেতরে ৬০ টাকা। "Cash on delivery allowed" চালু থাকলে ক্রেতা হাতে টাকা দিতে পারবেন', 2600)
  await click(page, dialog.getByRole('button', { name: 'Add method' }))
  await page.waitForTimeout(1200)

  await say(page, 'বাকি সব জেলার জন্য আরেকটা Zone: Outside Dhaka — ১২০ টাকা', 2200)
  await click(page, page.getByRole('button', { name: 'New zone' }).first())
  dialog = page.getByRole('dialog')
  await type(page, dialog.getByLabel('Zone name'), 'Outside Dhaka')
  const divisions = dialog.getByRole('checkbox', { name: /^All of .* division$/ })
  for (let i = 0; i < (await divisions.count()); i++) {
    const box = divisions.nth(i)
    if ((await box.getAttribute('aria-label'))?.includes('Dhaka')) continue
    await click(page, box, 250)
  }
  await click(page, dialog.getByRole('button', { name: 'Create zone' }))
  await page.waitForTimeout(1200)
  await click(page, page.getByRole('button', { name: 'Add method' }).last())
  dialog = page.getByRole('dialog')
  await type(page, dialog.getByLabel('Name', { exact: true }), 'Courier delivery')
  await type(page, dialog.getByLabel('Delivery fee (BDT)'), '120')
  await click(page, dialog.getByRole('button', { name: 'Add method' }))
  await page.waitForTimeout(1500)

  await go(page, `${ADMIN}/storefront/payments`)
  await snap(page, '09-payments')
  await say(page, 'ONLINE STORE → Payments: "Cash on delivery" নতুন দোকানে আগে থেকেই চালু। bKash/কার্ড পরে যোগ করা যায়', 3400)
}

async function shopper(page) {
  await chapter(page, '৮. ক্রেতা হিসেবে অর্ডার দেওয়া')
  await go(page, `${STORE}/`)
  await say(page, `এবার ক্রেতার চোখে: ${SHOP}.shop.localhost — ব্যানার আর পণ্যগুলো দেখা যাচ্ছে`, 3200)
  await snap(page, '10-store-home')
  await page.mouse.wheel(0, 500)
  await page.waitForTimeout(1500)
  await click(page, page.getByRole('link', { name: PRODUCTS[0].name }).first(), 1200)
  await page.waitForLoadState('networkidle').catch(() => {})
  await say(page, 'পণ্যের পাতায় ছবি, দাম, কাটা আগের দাম। "Add to cart"', 2400)
  await snap(page, '11-product-page')
  await click(page, page.getByRole('button', { name: 'Add to cart', exact: true }).first(), 1200)
  await say(page, 'কার্টে চলে গেল → "Checkout"', 1500)
  await click(page, page.getByRole('link', { name: 'Checkout' }).first(), 1500)
  await page.waitForLoadState('networkidle').catch(() => {})
  await say(page, 'চেকআউট: নাম, মোবাইল নম্বর, ঠিকানা দিন — লগইন লাগে না', 2200)
  const form = page.getByRole('form', { name: 'Checkout' })
  await type(page, form.getByLabel('Full name'), CUSTOMER.name)
  await type(page, form.getByLabel('Mobile number', { exact: true }), CUSTOMER.phone)
  await type(page, form.getByLabel('Recipient name'), CUSTOMER.name)
  await type(page, form.getByLabel('Recipient mobile number'), CUSTOMER.phone)
  const division = form.getByLabel('Division')
  await pointAt(page, division)
  await pickByText(division, 'Dhaka (')
  await page.waitForTimeout(700)
  const district = form.getByLabel('District')
  await pointAt(page, district)
  await pickByText(district, 'Dhaka (')
  await page.waitForTimeout(900)
  await type(page, form.getByLabel('Area / thana'), CUSTOMER.area)
  await type(page, form.getByLabel('Street address'), CUSTOMER.street)
  await page.waitForLoadState('networkidle').catch(() => {})
  await say(page, 'ঢাকা জেলা বাছায় "Home delivery — ৳60" নিজে থেকেই বসল। পেমেন্ট: Cash on delivery', 2800)
  await snap(page, '12-checkout')
  await click(page, form.getByRole('radio', { name: /Cash on delivery/ }))
  await page.waitForTimeout(1000)
  await click(page, form.getByRole('button', { name: 'Place order' }))
  await page.waitForURL(/\/order\//, { timeout: 30_000 })
  await page.waitForLoadState('networkidle').catch(() => {})
  await say(page, 'অর্ডার হয়ে গেছে! ক্রেতা অর্ডার নম্বর পেলেন', 3200)
  await snap(page, '13-order-placed')
}

async function orders(page) {
  await chapter(page, '৯. দোকানদারের কাছে অর্ডার')
  await go(page, `${ADMIN}/web-orders`)
  await say(page, 'অ্যাডমিনে WEB ORDERS-এ নতুন অর্ডার এসেছে — ক্যাশ অন ডেলিভারি, সাথে সাথে Confirmed', 3200)
  await snap(page, '14-web-orders')
  await click(page, page.getByRole('link', { name: /^[A-Z0-9-]*\d+$/ }).first(), 1500)
  await page.waitForLoadState('networkidle').catch(() => {})
  await say(page, 'এখান থেকে প্যাক → শিপ → ডেলিভারি আর COD-র টাকা মেলানো হয়। স্টকও এক কমে গেছে', 3600)
  await snap(page, '15-order-detail')
  await say(page, 'ব্যস! শূন্য থেকে অনলাইন দোকান তৈরি, সাজানো আর প্রথম অর্ডার — সব এই সফটওয়্যারে', 3600)
}

// ---- run -----------------------------------------------------------------------------------------

mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch({ headless: !HEADED })
const context = await browser.newContext({
  viewport: SIZE,
  locale: 'en-US',
  recordVideo: { dir: OUT, size: SIZE },
  // Returning builder user: no first-visit tour over the pages.
  storageState: { cookies: [], origins: [{ origin: `http://localhost:${PORT}`, localStorage: [{ name: 'pos.builder.commands.recent', value: '[]' }] }] },
})
await context.addInitScript(CURSOR)
const page = await context.newPage()
page.setDefaultTimeout(20_000)
page.on('load', () => void paint(page))
started = Date.now()

/** Debug re-runs (ONLY=theme,banner …) sign in to the shop an earlier run registered. */
async function signIn(page) {
  await go(page, `${ADMIN}/login`)
  await page.getByLabel('E-mail').fill(OWNER.email)
  await page.getByLabel('Password').fill(OWNER.password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await page.waitForURL(/\/admin\/(?!login)/)
}

let failed = null
try {
  if (process.env.ONLY && !process.env.ONLY.split(',').includes('register')) await signIn(page)
  for (const step of [register, catalog, products, settings, theme, banner, shipping, shopper, orders]) {
    if (process.env.ONLY && !process.env.ONLY.split(',').includes(step.name)) continue
    await step(page)
  }
} catch (error) {
  failed = error
  await page.screenshot({ path: join(OUT, `failed-${SHOP}.png`) }).catch(() => {})
  console.error(error)
}
const video = page.video()
await context.close()
const target = join(OUT, failed ? `failed-${SHOP}.webm` : 'online-store-setup.webm')
if (video) await video.saveAs(target)
await video?.delete().catch(() => {})
await browser.close()
writeFileSync(join(OUT, failed ? `failed-${SHOP}.json` : 'online-store-setup.chapters.json'), JSON.stringify({ shop: SHOP, store: STORE, chapters }, null, 2))
console.log(failed ? `FAILED - partial video ${target}` : `Saved ${target}`)
process.exit(failed ? 1 : 0)
