import { expect as baseExpect, test, type Page } from '@playwright/test'

// Full-stack against one `php -S` process (one request at a time): give the storefront room after a change.
const expect = baseExpect.configure({ timeout: 15_000 })

/**
 * Full-stack checks of Port & Pixel, the demo store of the Computer & IT Store look (theme preset
 * `computers`), against a real backend seeded with
 * `php artisan migrate:fresh --seed && php artisan db:seed --class=DemoThemesSeeder`, run with
 * TRUSTED_PROXIES=127.0.0.1, STOREFRONT_DEMO_GALLERY=true, `*.shop.localhost:<port>` in
 * SANCTUM_STATEFUL_DOMAINS (the Vite dev proxy forwards the demo host) and the raised limits of
 * docs/TESTING_GUIDE.md (POS_API_RATE_LIMIT=1000 and the others): at the default 120 requests a
 * minute the store answers 429 half-way through.
 * Opt-in, like demo-stores.spec.ts: E2E_BACKEND=1 E2E_DEMOS=1 npx playwright test e2e/demo-computers.spec.ts
 *
 * The figures come from backend/database/seeders/demo-themes/computers.php. One test places an order
 * (one tower PC leaves stock); it reads the stock first, so the file can run again on the same
 * database while the three-day "Upgrade week" of the seed is still on.
 */
test.skip(!process.env.E2E_BACKEND || !process.env.E2E_DEMOS, 'Set E2E_BACKEND=1 E2E_DEMOS=1 and VITE_BACKEND_ORIGIN to a backend seeded with the demo stores')
test.describe.configure({ mode: 'serial' })

const port = Number(process.env.E2E_PORT ?? 5173)
const origin = (host: string) => `http://${host}:${port}`
const BASE = origin('computers.shop.localhost')
const OWNER = 'owner@computers.test'

const cents = (amount: string) => Math.round(Number(amount) * 100)
const money = (c: number) => (c / 100).toFixed(2)
const display = (amount: string) => Number(amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const percentOff = (amount: string, percent: number) => money(Math.round((cents(amount) * (100 - percent)) / 100))

/** Category name → slug, in menu order. */
const DEPARTMENTS: Record<string, string> = { Laptops: 'laptops', 'Desktop PCs': 'desktops', Monitors: 'monitors', 'PC parts': 'components', Networking: 'networking', 'Printers & power': 'office' }
/** "Upgrade week": 8% off these four for three days. */
const FLASH_SALE = { name: 'Upgrade week', percent: 8, products: ['12 GB Graphics Card', 'NVMe M.2 SSD', 'DDR5 Desktop Memory Kit', 'Dual-band Wi-Fi 6 Router'] }
/** 10% off orders over ৳20,000. */
const COUPON = { code: 'BUILD10', percent: 10 }
const FREE_DELIVERY_OVER = '10000.00'

type StoreVariant = { id: string; price: string; compare_at_price: string | null; option_values: Record<string, string>; in_stock: boolean }
type StoreProduct = { name: string; price: string; in_stock: boolean; images: unknown[]; promotion: { name: string; type: string; value: string; price: string } | null; variants: StoreVariant[] }
type StoreCart = {
  subtotal: string
  discount_total: string
  total: string
  coupon: { code: string; applied: boolean } | null
  promotions: { name: string; kind: string; amount: string }[]
  free_delivery?: { zones: string[]; free_over: string; remaining: string; percent: number } | null
}

/** The order placed below: the other store's owner must not see it. */
let placedOrder: { id: string; customer: string } | null = null

/** GET JSON from inside the page (same origin, its cookies): Node's resolver can't resolve *.localhost on every OS. */
async function getJson<T>(page: Page, url: string): Promise<{ status: number; body: T }> {
  const result = await page.evaluate(async (u) => {
    const res = await fetch(u, { headers: { Accept: 'application/json' }, credentials: 'include' })
    return { status: res.status, body: (await res.json().catch(() => null)) as unknown }
  }, url)
  return result as { status: number; body: T }
}

/** The `data` of a 200 answer (a refusal, a rate limit or a missing page fails here, with its status). */
async function data<T>(page: Page, url: string): Promise<T> {
  const res = await getJson<{ data: T }>(page, url)
  expect(res.status, url).toBe(200)
  return res.body.data
}

const storeProduct = (page: Page, slug: string) => data<StoreProduct>(page, `/api/v1/store/products/${slug}`)
const storeCart = (page: Page) => data<StoreCart>(page, '/api/v1/store/cart')

async function signIn(page: Page, base: string, email: string) {
  await page.goto(`${base}/admin/login`)
  await page.getByLabel('E-mail').fill(email)
  await page.getByLabel('Password').fill('password')
  const [login] = await Promise.all([
    page.waitForResponse((res) => res.request().method() === 'POST' && res.url().endsWith('/api/v1/auth/login'), { timeout: 30_000 }),
    page.getByRole('button', { name: 'Sign in' }).click(),
  ])
  expect(login.status()).toBe(200)
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible({ timeout: 30_000 })
}

/**
 * Walks down the page so lazy pictures load, then names every picture that is missing. A lazy picture
 * the walk never brought into view (a slide further along a carousel) is fetched instead.
 */
async function brokenPictures(page: Page): Promise<string[]> {
  // Page code is passed as text: the e2e TypeScript project has no DOM types.
  const height = (await page.evaluate('document.documentElement.scrollHeight')) as number
  for (let y = 0; y < height + 900; y += 700) {
    await page.evaluate(`window.scrollTo(0, ${y})`)
    await page.waitForTimeout(150)
  }
  await page.waitForLoadState('networkidle')
  const pending = (await page.evaluate("[...document.images].filter((img) => !(img.complete && img.naturalWidth > 0)).map((img) => img.currentSrc || img.src || '')")) as string[]
  expect(pending, 'a picture without an address').not.toContain('')
  const broken: string[] = []
  for (const src of new Set(pending)) {
    const res = await page.evaluate(async (url) => {
      const r = await fetch(url)
      return { ok: r.ok, status: r.status, type: r.headers.get('content-type') ?? '' }
    }, src)
    if (!res.ok || !res.type.startsWith('image/')) broken.push(`${res.status} ${src}`)
  }
  return broken
}

test('Port & Pixel opens on its own host in the Computer & IT Store look, with every home section and no missing picture', async ({ page }, testInfo) => {
  test.setTimeout(120_000)
  const phone = testInfo.project.name === 'mobile-chromium'

  await page.goto('/demos')
  const tile = page.getByRole('article', { name: 'Port & Pixel' })
  await expect(tile.getByRole('link', { name: 'Open store: Port & Pixel' })).toHaveAttribute('href', `${BASE}/`)
  await expect(tile.getByText('12 products')).toBeVisible()

  await page.goto(`${BASE}/`)
  await expect(page.locator('html')).toHaveAttribute('data-sf-preset', 'computers', { timeout: 30_000 })
  await expect(page).toHaveTitle(/Port & Pixel/)

  // The look: teal primary, slate accent, red sale labels and Jost headings (ThemePresets::computers).
  const colour = (name: string) => page.evaluate(`getComputedStyle(document.documentElement).getPropertyValue('${name}').trim().toLowerCase()`)
  expect({ primary: await colour('--sf-primary'), accent: await colour('--sf-accent'), sale: await colour('--sf-sale') }).toEqual({ primary: '#0f766e', accent: '#1e293b', sale: '#b91c1c' })
  await expect(page.getByRole('heading', { level: 2, name: 'Shop by department' })).toHaveCSS('font-family', /Jost/)

  // The ten home sections, in the seeded order: these headings follow one another down the page.
  const headings = ['Laptops from ৳68,990', 'Warranty handled by us', 'Shop by department', 'Popular this week', 'New life for an old PC', 'Upgrade week', 'Lower prices', 'What customers say', 'Buying guides', 'New stock and price cuts']
  for (const name of headings) {
    const heading = page.getByRole('main').getByRole('heading', { name, exact: true })
    await heading.scrollIntoViewIfNeeded()
    await expect(heading).toBeVisible()
  }
  const onPage = (await page.evaluate("[...document.querySelectorAll('main h2, main h3')].map((h) => h.textContent.trim())")) as string[]
  expect(onPage.filter((text) => headings.includes(text))).toEqual(headings)
  await expect(page.getByTestId('hero-tile')).toHaveCount(3)
  for (const text of ['Warranty handled by us', 'Free setup', 'Free delivery', 'Ask a technician']) await expect(page.getByRole('heading', { level: 3, name: text })).toBeVisible()
  for (const banner of ['New life for an old PC', 'Wi-Fi that reaches every room']) await expect(page.getByRole('heading', { level: 3, name: banner })).toBeVisible()

  // Shop by department lists the six categories.
  const departments = page.getByRole('region', { name: 'Shop by department' })
  for (const [name, slug] of Object.entries(DEPARTMENTS)) await expect(departments.locator(`a[href="/category/${slug}"]`)).toContainText(name)

  expect(await brokenPictures(page)).toEqual([])
  // Nothing pushes the page wider than the screen (phones too).
  expect(await page.evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth')).toBeLessThanOrEqual(1)

  if (!phone) {
    await expect(page.getByTestId('announcement-bar')).toContainText('free delivery over ৳10,000')
    const menu = page.getByTestId('site-header')
    for (const [name, slug] of Object.entries(DEPARTMENTS)) await expect(menu.getByRole('link', { name, exact: true }).first()).toHaveAttribute('href', `/category/${slug}`)
  }
})

test('the store reads in Bangla: banners, categories and products switch, and switch back', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-chromium', 'The language switch sits in the header on computers')
  test.setTimeout(90_000)
  await page.goto(`${BASE}/`)
  const languages = page.getByTestId('language-switcher').first()
  await languages.getByRole('button', { name: 'বাংলা' }).click()
  await expect(page.locator('html')).toHaveAttribute('lang', 'bn')
  await expect(page.getByRole('heading', { level: 2, name: '৳৬৮,৯৯০ থেকে ল্যাপটপ' })).toBeVisible()
  await expect(page.getByTestId('site-header').getByRole('link', { name: 'পিসি পার্টস', exact: true }).first()).toBeVisible()

  await page.goto(`${BASE}/product/nvme-ssd-1tb`)
  await expect(page.getByRole('heading', { level: 1, name: 'এনভিএমই এম.২ এসএসডি' })).toBeVisible()

  await page.getByTestId('language-switcher').first().getByRole('button', { name: 'English' }).click()
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await expect(page.getByRole('heading', { level: 1, name: 'NVMe M.2 SSD' })).toBeVisible()
})

test('Upgrade week: 8% off four products with a countdown; the cart charges the offer price, counts down to free delivery and holds BUILD10 back under ৳20,000', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-chromium', 'One cart flow is enough; it runs on desktop')
  test.setTimeout(120_000)
  await page.goto(`${BASE}/`)

  // The deals section: the four products, each with its −8 % label, and one countdown for the sale.
  const deals = page.getByTestId('hot-deals')
  await deals.scrollIntoViewIfNeeded()
  await expect(deals.getByRole('heading', { level: 2, name: FLASH_SALE.name })).toBeVisible()
  await expect(deals.getByTestId('product-card')).toHaveCount(FLASH_SALE.products.length)
  for (const name of FLASH_SALE.products) {
    const card = deals.getByTestId('product-card').filter({ hasText: name })
    await expect(card).toHaveCount(1)
    await expect(card.getByTestId('sale-badge')).toHaveText(/−8\s?%/)
  }
  await expect(deals.getByTestId('countdown-time').first()).toHaveAttribute('data-remaining', /^(?:[1-3]d )?\d\d:\d\d:\d\d$/)

  // The server works out the offer price: exactly 8% off, to the paisa.
  const router = await storeProduct(page, 'wifi6-router')
  expect(router.promotion).toMatchObject({ name: FLASH_SALE.name, type: 'percent', value: '8.00', price: percentOff(router.price, FLASH_SALE.percent) })
  expect(router.promotion!.price).toBe('6430.80')
  const ssd = await storeProduct(page, 'nvme-ssd-1tb')
  expect(ssd.promotion!.price).toBe(percentOff(ssd.variants[0].price, FLASH_SALE.percent))
  // A product outside the sale has no offer.
  expect((await storeProduct(page, 'laser-printer')).promotion).toBeNull()

  // The product page shows the offer price over the struck list price.
  await page.goto(`${BASE}/product/wifi6-router`)
  const productPage = page.getByTestId('product-page')
  await expect(page.getByRole('heading', { level: 1, name: 'Dual-band Wi-Fi 6 Router' })).toBeVisible()
  await expect(productPage.getByTestId('price').first()).toContainText('6,430.80')
  await expect(productPage.getByTestId('compare-price').first()).toContainText('6,990.00')
  await productPage.getByRole('form', { name: 'Add to cart' }).getByRole('button', { name: 'Add to cart' }).click()
  await expect(page.getByTestId('mini-cart').getByTestId('cart-line')).toHaveCount(1)
  await page.keyboard.press('Escape')

  // The cart: the list price less the offer, and how far the total is from free delivery (over ৳10,000 inside Dhaka).
  await page.goto(`${BASE}/cart`)
  const cartPage = page.getByTestId('cart-page')
  await expect(cartPage.getByTestId('cart-line')).toHaveCount(1)
  let cart = await storeCart(page)
  const offer = cents(router.price) - cents(router.promotion!.price)
  expect(cart).toMatchObject({ subtotal: router.price, discount_total: money(offer), total: '6430.80' })
  expect(cart.promotions).toEqual([expect.objectContaining({ name: FLASH_SALE.name, kind: 'product', amount: '559.20' })])
  expect(cart.free_delivery).toMatchObject({ zones: ['Inside Dhaka'], free_over: FREE_DELIVERY_OVER, remaining: money(cents(FREE_DELIVERY_OVER) - cents(cart.total)) })
  await expect(cartPage.getByTestId('free-delivery-progress')).toContainText('Add ৳3,569.20 more for free delivery (Inside Dhaka).')
  await expect(cartPage).toContainText('Discount (Upgrade week): −৳559.20')

  // BUILD10 needs ৳20,000: the store says so and takes nothing off.
  const coupon = cartPage.getByRole('form', { name: 'Coupon' })
  await coupon.getByLabel('Coupon code').fill(COUPON.code.toLowerCase())
  await coupon.getByRole('button', { name: 'Apply' }).click()
  await expect(cartPage.getByTestId('coupon-error')).toHaveText('Spend at least ৳20,000 to use this coupon.')
  cart = await storeCart(page)
  expect(cart).toMatchObject({ discount_total: money(offer), total: '6430.80', coupon: null })
})

test('a tower PC order: the on-sale filter, the Office build at its sale price, BUILD10, free delivery and cash on delivery; the owner sees it and stock goes down', async ({ page, browser }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-chromium', 'The admin flow runs on desktop')
  test.setTimeout(180_000)

  await page.goto(`${BASE}/`, { waitUntil: 'networkidle' })
  const product = await storeProduct(page, 'tower-pc')
  const variant = product.variants.find((v) => v.option_values.Build === 'Office')!
  expect(variant).toMatchObject({ price: '69990.00', compare_at_price: '74990.00', in_stock: true })

  // The owner's stock of that build before the order.
  const adminContext = await browser.newContext()
  const admin = await adminContext.newPage()
  await signIn(admin, BASE, OWNER)
  const stock = async () => (await data<{ quantity: string | number }[]>(admin, `/api/v1/inventory/stock?variant_id=${variant.id}`)).reduce((sum, row) => sum + Number(row.quantity), 0)
  const before = await stock()
  expect(before).toBeGreaterThanOrEqual(1)

  // Browse: the main menu opens the category; "On sale" keeps the tower PC with its discount label.
  await page.getByTestId('site-header').getByRole('link', { name: 'Desktop PCs', exact: true }).first().click()
  await expect(page.getByRole('heading', { level: 1, name: 'Desktop PCs' })).toBeVisible()
  await expect(page.getByTestId('product-card')).toHaveCount(2)
  await page.getByRole('checkbox', { name: /On sale/ }).click()
  await expect(page).toHaveURL(/on_sale=1/)
  const card = page.getByTestId('product-card').filter({ hasText: 'Ready-built Tower PC' })
  await expect(page.getByTestId('product-card')).toHaveCount(1)
  // 74,990 → 69,990 is 6.67%: the label rounds down.
  await expect(card.getByTestId('sale-badge')).toHaveText(/−6\s?%/)
  await card.getByRole('link', { name: /Ready-built Tower PC/ }).first().click()

  // The Office build shows its sale price, the Creator build its own.
  const productPage = page.getByTestId('product-page')
  await expect(page.getByRole('heading', { level: 1, name: 'Ready-built Tower PC' })).toBeVisible()
  const choose = async (option: string) => {
    const radio = productPage.getByRole('radio', { name: option, exact: true })
    await productPage.locator(`label[for="${await radio.getAttribute('id')}"]`).click()
    await expect(radio).toBeChecked()
  }
  await choose('Creator')
  await expect(productPage.getByTestId('price').first()).toContainText('124,990.00')
  await choose('Office')
  await expect(productPage.getByTestId('price').first()).toContainText(display(variant.price))
  await expect(productPage.getByTestId('compare-price').first()).toContainText('74,990.00')
  await productPage.getByRole('form', { name: 'Add to cart' }).getByRole('button', { name: 'Add to cart' }).click()
  await expect(page.getByTestId('mini-cart').getByTestId('cart-line')).toHaveCount(1)
  await page.keyboard.press('Escape')

  // BUILD10: over ৳20,000, so the server takes exactly 10% off; the order also qualifies for free delivery.
  await page.goto(`${BASE}/cart`)
  const cartPage = page.getByTestId('cart-page')
  const coupon = cartPage.getByRole('form', { name: 'Coupon' })
  await coupon.getByLabel('Coupon code').fill(COUPON.code)
  await coupon.getByRole('button', { name: 'Apply' }).click()
  await expect(cartPage.getByTestId('coupon-applied')).toBeVisible()
  const cart = await storeCart(page)
  const subtotal = cents(variant.price)
  const discount = Math.round((subtotal * COUPON.percent) / 100)
  expect(cart.subtotal).toBe(money(subtotal))
  expect(cart.discount_total).toBe(money(discount))
  expect(cart.total).toBe(money(subtotal - discount))
  expect(cart.coupon).toMatchObject({ code: COUPON.code, applied: true })
  expect(cart.free_delivery).toMatchObject({ zones: ['Inside Dhaka'], free_over: FREE_DELIVERY_OVER, remaining: '0.00', percent: 100 })
  await expect(cartPage.getByTestId('free-delivery-progress')).toContainText('Your order qualifies for free delivery (Inside Dhaka).')
  expect((await cartPage.getByTestId('cart-total').innerText()).replace(/[^\d.]/g, '')).toBe(cart.total)

  // Checkout as a guest with cash on delivery: no delivery fee, the total is the cart's.
  const customer = 'Rezwan'
  await page.goto(`${BASE}/checkout`)
  const checkout = page.getByRole('form', { name: 'Checkout' })
  await checkout.getByLabel('Full name').fill(`${customer} Karim`)
  await checkout.getByLabel('E-mail').fill('rezwan@example.test')
  await checkout.getByLabel('Mobile number', { exact: true }).fill('01711000410')
  await checkout.getByLabel('Division').selectOption({ label: 'Dhaka (ঢাকা)' })
  await checkout.getByLabel('District').selectOption({ label: 'Dhaka (ঢাকা)' })
  await checkout.getByLabel('Area / thana').fill('Agargaon')
  await checkout.getByLabel('Street address').fill('House 14, Road 3')
  await checkout.getByRole('radio', { name: /Home delivery/ }).check()
  await checkout.getByRole('radio', { name: /Cash on delivery/ }).check()
  await expect(page.getByTestId('summary-coupon').first()).toContainText(COUPON.code)
  await expect(checkout.getByRole('radio', { name: /Home delivery Free/ })).toBeChecked()
  await expect(page.getByTestId('summary-shipping').first()).toHaveText('Free')
  expect((await page.getByTestId('summary-total').first().innerText()).replace(/[^\d.]/g, '')).toBe(money(subtotal - discount))
  await checkout.getByRole('button', { name: 'Place order' }).click()

  await expect(page.getByRole('heading', { level: 1, name: `Thank you, ${customer}!` })).toBeVisible({ timeout: 30_000 })
  const number = (await page.getByText(/^WEB-\d{6}$/).first().innerText()).trim()
  const order = (await data<{ id: string; number: string; contact_name: string; total: string }[]>(admin, '/api/v1/web-orders?per_page=100')).find((o) => o.number === number && o.contact_name === `${customer} Karim`)!
  expect(order).toMatchObject({ total: money(subtotal - discount) })
  placedOrder = { id: order.id, customer: `${customer} Karim` }

  // The owner sees the order with its coupon and total; the build's stock went down by one.
  await admin.getByRole('link', { name: 'Web orders' }).first().click()
  const row = admin.getByRole('row').filter({ hasText: number })
  await expect(row).toHaveCount(1)
  await expect(row).toContainText(`${customer} Karim`)
  await row.getByRole('link', { name: number }).click()
  await expect(admin.getByRole('heading', { name: number })).toBeVisible()
  await expect(admin.getByText('Ready-built Tower PC').first()).toBeVisible()
  await expect(admin.getByTestId('order-coupon')).toContainText(COUPON.code)
  await expect(admin.getByText(display(money(subtotal - discount))).first()).toBeVisible()
  await expect.poll(stock).toBe(before - 1)
  await adminContext.close()
})

test('a sold-out product without a picture: no way to buy it, a way to be told when it is back', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-chromium', 'Same page on phones; it runs on desktop')
  test.setTimeout(60_000)
  await page.goto(`${BASE}/product/usb-c-dock`)
  const dock = await storeProduct(page, 'usb-c-dock')
  expect(dock).toMatchObject({ name: '9-in-1 USB-C Dock', in_stock: false, images: [] })

  const productPage = page.getByTestId('product-page')
  await expect(page.getByRole('heading', { level: 1, name: '9-in-1 USB-C Dock' })).toBeVisible()
  const buy = productPage.getByTestId('buy-area')
  await expect(buy).toContainText('9-in-1 USB-C Dock is sold out right now.')
  await expect(buy.getByRole('button', { name: 'Add to cart' })).toHaveCount(0)
  await expect(buy.getByRole('button', { name: 'Buy now' })).toHaveCount(0)
  await expect(buy.getByRole('button', { name: /Notify me/ })).toBeVisible()
  // No picture is not a broken picture.
  expect(await brokenPictures(page)).toEqual([])
})

test('buying guides, questions and the about page are there', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-chromium', 'Same pages on phones; it runs on desktop')
  test.setTimeout(90_000)
  await page.goto(`${BASE}/blog`)
  for (const title of ['The cheapest way to speed up an old PC', 'Laptop or desktop for the office?', 'Where to put the router']) await expect(page.getByRole('heading', { name: title })).toBeVisible()
  await page.getByRole('link', { name: 'Laptop or desktop for the office?' }).first().click()
  await expect(page.getByRole('heading', { level: 1, name: 'Laptop or desktop for the office?' })).toBeVisible()
  await expect(page.getByText('For a fixed desk and heavy work, choose the desktop.')).toBeVisible()
  expect(await brokenPictures(page)).toEqual([])

  await page.goto(`${BASE}/pages/faq`)
  await expect(page.getByRole('heading', { level: 1, name: 'Frequently asked questions' })).toBeVisible()
  for (const question of ['How do I claim warranty?', 'Can you build a PC to my budget?', 'How much is delivery?', 'Do you give quotations to offices?']) await expect(page.getByText(question)).toBeVisible()

  await page.goto(`${BASE}/pages/about-us`)
  await expect(page.getByRole('heading', { level: 1, name: 'About us' })).toBeVisible()
  await expect(page.getByRole('heading', { level: 2, name: 'Computers that work on day one' })).toBeVisible()
})

test("the owner's admin: Computer & IT Store is the current look of eleven, and its templates are in the builder", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-chromium', 'The admin flow runs on desktop')
  test.setTimeout(120_000)
  await signIn(page, BASE, OWNER)

  await page.goto(`${BASE}/admin/storefront/theme`)
  const looks = page.getByRole('radiogroup').filter({ has: page.getByRole('radio', { name: 'Computer & IT Store' }) })
  await expect(looks.getByRole('radio')).toHaveCount(11, { timeout: 30_000 })
  await expect(looks.getByRole('radio', { name: 'Computer & IT Store' })).toBeChecked()
  await expect(page.getByTestId('preset-computers').getByText('Current')).toBeVisible()

  // The published theme is the preset's.
  const { settings } = await data<{ settings: { preset: string; colors: Record<string, string>; typography: Record<string, string>; shape: Record<string, unknown> } }>(page, '/api/v1/storefront/theme')
  expect(settings.preset).toBe('computers')
  expect(settings.colors).toMatchObject({ primary: '#0f766e', accent: '#1e293b', link: '#1e293b', highlight: '#b45309', sale: '#b91c1c' })
  expect(settings.typography).toMatchObject({ heading_font: 'jost', body_font: 'system' })
  expect(settings.shape).toEqual({ button_style: 'square', card_radius: 6 })

  // The builder's library: the site template, with its small and full-page picture, and the eight section templates.
  const templates = await data<{ id: string; scope: string; preset: string | null; source: string }[]>(page, '/api/v1/storefront/builder/templates')
  const sections = ['computers-hero-tiles', 'computers-service-strip', 'computers-departments', 'computers-popular-tabs', 'computers-promo-pair', 'computers-upgrade-deals', 'computers-build-cta', 'computers-reviews']
  const own = templates.filter((t) => t.preset === 'computers')
  expect(own.map((t) => t.id).sort()).toEqual([...sections, 'site-computers'].sort())
  expect(own.every((t) => t.source === 'builtin')).toBe(true)
  expect(own.filter((t) => t.scope === 'section').map((t) => t.id).sort()).toEqual([...sections].sort())
  for (const file of ['site-computers.png', 'site-computers-full.jpg']) {
    const picture = await page.evaluate(async (url) => {
      const res = await fetch(url)
      return { status: res.status, type: res.headers.get('content-type'), bytes: (await res.arrayBuffer()).byteLength }
    }, `/builder-templates/${file}`)
    expect(picture.status).toBe(200)
    expect(picture.type).toMatch(/^image\//)
    expect(picture.bytes).toBeGreaterThan(10_000)
  }
})

test("another demo store's owner sees nothing of Port & Pixel's order", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'mobile-chromium', 'The admin flow runs on desktop')
  test.skip(!placedOrder, 'Runs after the tower PC order')
  test.setTimeout(90_000)
  const other = origin('furniture.shop.localhost')
  await signIn(page, other, 'owner@furniture.test')
  await page.getByRole('link', { name: 'Web orders' }).first().click()
  await expect(page.getByRole('heading', { level: 1, name: 'Web orders' })).toBeVisible()
  // The list has loaded (that store's own seeded orders) before looking for a name that must not be in it.
  await expect(page.getByRole('row').nth(1)).toBeVisible()
  await expect(page.getByText(placedOrder!.customer)).toHaveCount(0)
  const orders = await data<{ id: string; contact_name: string }[]>(page, '/api/v1/web-orders?per_page=100')
  expect(orders.length).toBeGreaterThan(0)
  expect(orders.map((o) => o.id)).not.toContain(placedOrder!.id)
  expect(orders.map((o) => o.contact_name)).not.toContain(placedOrder!.customer)
  // Asking for it by id is refused as if it did not exist.
  expect((await getJson(page, `/api/v1/web-orders/${placedOrder!.id}`)).status).toBe(404)
})
