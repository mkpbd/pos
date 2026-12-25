// Draws the ten Port & Pixel product pictures of the computers demo look and saves them as 900 x 900 JPG.
// They are original drawings (no outside source); this file is their source.
// usage, from frontend/: node scripts/draw-computers-pictures.mjs [output folder]
import fs from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'

const outDir = path.resolve(process.argv[2] ?? '../backend/database/seeders/demo-themes/images/computers')

const INK = '#1e293b'
const INK2 = '#0f172a'
const TEAL = '#0f766e'
const TEAL2 = '#14b8a6'
const SILVER = '#cbd5e1'
const SILVER2 = '#94a3b8'
const GOLD = '#d4a017'

const defs = `
<defs>
  <linearGradient id="silver" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f1f5f9"/><stop offset="1" stop-color="${SILVER}"/></linearGradient>
  <linearGradient id="silverH" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#e2e8f0"/><stop offset=".5" stop-color="#f8fafc"/><stop offset="1" stop-color="${SILVER}"/></linearGradient>
  <linearGradient id="ink" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#334155"/><stop offset="1" stop-color="${INK2}"/></linearGradient>
  <linearGradient id="inkH" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#334155"/><stop offset="1" stop-color="${INK}"/></linearGradient>
  <linearGradient id="teal" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${TEAL2}"/><stop offset="1" stop-color="${TEAL}"/></linearGradient>
  <linearGradient id="screen" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#134e4a"/><stop offset=".55" stop-color="${TEAL}"/><stop offset="1" stop-color="#5eead4"/></linearGradient>
  <linearGradient id="sunset" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1e293b"/><stop offset=".55" stop-color="#b45309"/><stop offset="1" stop-color="#fbbf24"/></linearGradient>
  <linearGradient id="gold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#facc15"/><stop offset="1" stop-color="${GOLD}"/></linearGradient>
  <radialGradient id="shadow"><stop offset="0" stop-color="#0f172a" stop-opacity=".28"/><stop offset="1" stop-color="#0f172a" stop-opacity="0"/></radialGradient>
</defs>`

const bg = (a, b) => `<linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>
<rect width="900" height="900" fill="url(#bg)"/>`
const shadow = (cx, cy, rx, ry = 26) => `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="url(#shadow)"/>`
const r = (x, y, w, h, rx, fill, extra = '') => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}" ${extra}/>`

function fan(cx, cy, rad, ring = TEAL2) {
  let blades = ''
  for (let i = 0; i < 9; i++) {
    blades += `<path d="M0 ${-rad * 0.2} C ${rad * 0.42} ${-rad * 0.42}, ${rad * 0.5} ${-rad * 0.8}, ${rad * 0.16} ${-rad * 0.9} C ${-rad * 0.1} ${-rad * 0.72}, ${-rad * 0.14} ${-rad * 0.42}, 0 ${-rad * 0.2}Z" fill="#475569" transform="rotate(${i * 40})"/>`
  }
  return `<g transform="translate(${cx} ${cy})">
    <circle r="${rad + 8}" fill="${INK2}"/><circle r="${rad}" fill="#111827" stroke="${ring}" stroke-width="5"/>
    ${blades}<circle r="${rad * 0.22}" fill="#1f2937" stroke="#64748b" stroke-width="3"/><circle r="${rad * 0.08}" fill="${ring}"/></g>`
}

function keys(x, y, w, h, cols, rows, fill) {
  let s = ''
  const gw = w / cols
  const gh = h / rows
  for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) s += r(x + j * gw + 2, y + i * gh + 2, gw - 4, gh - 4, 2.5, fill)
  return s
}

function laptop({ body, bodyStroke, key, screenArt, y = 0 }) {
  return `<g transform="translate(0 ${y})">
    ${shadow(450, 668, 380, 30)}
    ${r(170, 190, 560, 372, 18, 'url(#ink)')}
    ${r(188, 208, 524, 322, 6, '#0b1220')}
    <g>${screenArt}</g>
    <circle cx="450" cy="199" r="3.5" fill="#475569"/>
    <path d="M118 562 H782 L836 640 Q842 656 824 656 H76 Q58 656 64 640Z" fill="${body}" stroke="${bodyStroke}" stroke-width="2"/>
    <path d="M150 574 H750 L776 618 H124Z" fill="${key === '#1f2937' ? '#0b1220' : '#e2e8f0'}" opacity=".9"/>
    <g transform="translate(450 596) scale(1 .62) translate(-450 -596)">${keys(150, 562, 600, 68, 15, 4, key)}</g>
    ${r(380, 624, 140, 24, 5, key, 'opacity=".55"')}
    <path d="M76 656 H824 Q820 668 800 668 H100 Q80 668 76 656Z" fill="${bodyStroke}"/>
  </g>`
}

const pictures = {
  'office-laptop-15': () => bg('#eef6f4', '#d6e7e3') + laptop({
    body: 'url(#silver)', bodyStroke: SILVER2, key: '#64748b',
    screenArt: `${r(188, 208, 524, 322, 6, 'url(#screen)')}
      ${r(228, 250, 250, 170, 8, '#ffffff', 'opacity=".95"')}${r(228, 250, 250, 26, 8, '#e2e8f0')}
      ${r(246, 296, 150, 10, 5, SILVER2)}${r(246, 320, 200, 10, 5, SILVER)}${r(246, 344, 170, 10, 5, SILVER)}${r(246, 372, 90, 26, 4, TEAL)}
      ${r(504, 290, 170, 200, 8, '#ffffff', 'opacity=".9"')}
      ${r(524, 430, 22, 40, 3, TEAL)}${r(556, 400, 22, 70, 3, TEAL2)}${r(588, 360, 22, 110, 3, TEAL)}${r(620, 320, 22, 150, 3, '#b45309')}`,
  }),

  'creator-laptop-16': () => bg('#f6efe6', '#ead9c4') + laptop({
    body: 'url(#ink)', bodyStroke: INK2, key: '#1f2937', y: 6,
    screenArt: `${r(188, 208, 524, 322, 6, 'url(#sunset)')}
      <circle cx="560" cy="330" r="46" fill="#fde68a"/>
      <path d="M188 530 V430 L300 330 L390 420 L470 350 L600 470 L712 400 V530Z" fill="#0f172a" opacity=".85"/>
      <path d="M188 530 V480 L290 420 L400 490 L520 430 L712 500 V530Z" fill="#134e4a"/>
      ${r(204, 222, 34, 292, 4, '#0b1220', 'opacity=".7"')}
      ${[0, 1, 2, 3, 4, 5].map((i) => `<circle cx="221" cy="${246 + i * 34}" r="8" fill="${['#f87171', '#fbbf24', '#34d399', '#38bdf8', '#a78bfa', '#f472b6'][i]}"/>`).join('')}`,
  }),

  'tower-pc': () => bg('#eaf0f4', '#d3dee6') + `
    ${shadow(450, 770, 240, 30)}
    ${r(292, 150, 316, 608, 16, 'url(#ink)')}
    ${r(292, 150, 70, 608, 16, '#0b1220')}${r(340, 150, 22, 608, 0, '#0b1220')}
    ${r(318, 190, 20, 20, 10, TEAL2)}${r(316, 232, 24, 8, 3, '#475569')}${r(316, 250, 24, 8, 3, '#475569')}${r(316, 268, 24, 14, 3, '#64748b')}
    ${r(322, 330, 12, 380, 6, TEAL, 'opacity=".9"')}
    ${r(376, 172, 212, 564, 8, '#16213a', 'stroke="#475569" stroke-width="2"')}
    ${fan(482, 250, 54)}${fan(482, 392, 54)}
    ${r(396, 480, 172, 74, 6, '#0b1220', 'stroke="#334155" stroke-width="2"')}${r(408, 492, 148, 12, 3, TEAL2)}${r(408, 516, 60, 26, 3, '#334155')}${r(476, 516, 80, 26, 3, '#1f2937')}
    ${r(396, 580, 172, 132, 6, '#111827', 'stroke="#334155" stroke-width="2"')}${[0, 1, 2, 3, 4].map((i) => r(410, 596 + i * 22, 144, 8, 4, '#334155')).join('')}
    <path d="M388 184 L470 184 L400 300 L388 300Z" fill="#ffffff" opacity=".06"/>
    ${r(310, 758, 60, 14, 4, INK2)}${r(530, 758, 60, 14, 4, INK2)}`,

  'mini-pc': () => bg('#eef2f7', '#d9e1ec') + `
    ${shadow(450, 640, 300, 28)}
    <path d="M250 400 L330 330 H650 L650 400Z" fill="#f8fafc" stroke="${SILVER2}" stroke-width="2"/>
    <path d="M650 330 L650 400 L650 620 L720 540 V330Z" fill="${SILVER2}"/>
    <path d="M650 400 L720 330 V540 L650 620Z" fill="#94a3b8"/>
    <path d="M250 400 L330 330 H720 L650 400Z" fill="url(#silverH)" stroke="${SILVER2}" stroke-width="2"/>
    ${r(250, 400, 400, 220, 14, 'url(#silver)', `stroke="${SILVER2}" stroke-width="2"`)}
    ${r(250, 400, 400, 54, 14, INK)}${r(250, 430, 400, 24, 0, INK)}
    <circle cx="290" cy="427" r="11" fill="${INK2}" stroke="${TEAL2}" stroke-width="3"/>
    ${r(330, 420, 110, 14, 7, '#334155')}
    ${r(288, 492, 52, 22, 4, INK)}${r(294, 498, 40, 6, 2, '#38bdf8')}
    ${r(356, 492, 52, 22, 4, INK)}${r(362, 498, 40, 6, 2, '#38bdf8')}
    ${r(426, 494, 40, 18, 9, INK)}
    <circle cx="500" cy="503" r="11" fill="${INK}"/><circle cx="500" cy="503" r="5" fill="#64748b"/>
    ${[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => r(288 + i * 38, 560, 24, 8, 4, SILVER2)).join('')}
    ${[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => r(288 + i * 38, 580, 24, 8, 4, SILVER2)).join('')}`,

  'monitor-27': () => bg('#eef6f4', '#d4e6e2') + `
    ${shadow(450, 760, 260, 26)}
    <path d="M410 590 H490 L504 730 H396Z" fill="url(#silver)" stroke="${SILVER2}" stroke-width="2"/>
    ${r(300, 722, 300, 26, 13, 'url(#silverH)', `stroke="${SILVER2}" stroke-width="2"`)}
    ${r(96, 170, 708, 436, 16, 'url(#ink)')}
    ${r(110, 184, 680, 386, 6, 'url(#screen)')}
    <path d="M110 570 V440 Q260 360 420 450 T790 380 V570Z" fill="#0f172a" opacity=".28"/>
    <path d="M110 570 V500 Q300 420 470 500 T790 470 V570Z" fill="#042f2e" opacity=".5"/>
    ${r(150, 224, 300, 200, 8, '#ffffff', 'opacity=".96"')}${r(150, 224, 300, 28, 8, '#e2e8f0')}
    <circle cx="168" cy="238" r="5" fill="#f87171"/><circle cx="186" cy="238" r="5" fill="#fbbf24"/><circle cx="204" cy="238" r="5" fill="#34d399"/>
    ${r(172, 274, 120, 12, 6, INK)}${r(172, 300, 250, 9, 4, SILVER)}${r(172, 320, 220, 9, 4, SILVER)}${r(172, 340, 236, 9, 4, SILVER)}${r(172, 372, 96, 30, 4, TEAL)}
    ${r(500, 260, 240, 150, 8, '#0b1220', 'opacity=".82"')}
    <path d="M520 386 L570 330 L610 360 L660 296 L720 340" fill="none" stroke="${TEAL2}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="450" cy="588" r="5" fill="${TEAL2}"/>`,

  'graphics-card': () => bg('#f1eef7', '#ddd6ec') + `
    ${shadow(460, 670, 360, 26)}
    <g transform="rotate(-6 450 450)">
    ${r(96, 300, 26, 320, 4, 'url(#silverH)', `stroke="${SILVER2}" stroke-width="2"`)}
    ${r(102, 340, 14, 46, 3, INK)}${r(102, 400, 14, 46, 3, INK)}${r(102, 460, 14, 30, 3, INK)}
    ${r(122, 318, 690, 250, 18, 'url(#ink)')}
    ${r(122, 318, 690, 34, 18, '#0b1220')}${r(122, 336, 690, 16, 0, '#0b1220')}
    ${r(150, 327, 150, 8, 4, TEAL2)}
    <path d="M122 568 H812 V556 Q812 550 806 550 H128 Q122 550 122 556Z" fill="${TEAL}"/>
    ${fan(246, 452, 84)}${fan(468, 452, 84)}${fan(690, 452, 84)}
    ${r(170, 568, 300, 30, 0, '#14532d')}${r(180, 574, 280, 24, 2, 'url(#gold)')}
    ${[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21].map((i) => r(186 + i * 12.4, 574, 3, 24, 0, '#a16207')).join('')}
    ${r(640, 300, 96, 20, 4, '#0b1220')}${[0, 1, 2, 3].map((i) => r(648 + i * 21, 304, 14, 12, 2, '#475569')).join('')}
    </g>`,

  'nvme-ssd-1tb': () => bg('#eef2f7', '#d7e0ec') + `
    ${shadow(450, 640, 330, 24)}
    <g transform="rotate(-14 450 450)">
    ${r(130, 372, 640, 158, 8, '#111827', 'stroke="#334155" stroke-width="2"')}
    ${r(130, 392, 34, 118, 0, 'url(#gold)')}${[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => r(130, 396 + i * 13, 34, 4, 0, '#a16207')).join('')}
    ${r(130, 478, 40, 16, 0, '#d7e0ec')}
    <circle cx="770" cy="451" r="22" fill="#d7e0ec"/><circle cx="770" cy="451" r="30" fill="none" stroke="${GOLD}" stroke-width="5"/>
    ${r(190, 386, 470, 130, 6, '#f8fafc')}
    ${r(190, 386, 130, 130, 6, 'url(#teal)')}${r(300, 386, 20, 130, 0, TEAL)}
    <text x="255" y="445" font-family="Arial, Helvetica, sans-serif" font-size="40" font-weight="700" fill="#ffffff" text-anchor="middle">1TB</text>
    <text x="255" y="486" font-family="Arial, Helvetica, sans-serif" font-size="22" font-weight="700" fill="#ccfbf1" text-anchor="middle">NVMe</text>
    ${r(346, 412, 190, 16, 8, INK)}${r(346, 442, 280, 10, 5, SILVER)}${r(346, 462, 240, 10, 5, SILVER)}${r(346, 482, 150, 10, 5, SILVER)}
    ${r(680, 396, 50, 50, 4, '#1f2937', 'stroke="#475569" stroke-width="2"')}${r(680, 462, 22, 14, 2, '#475569')}${r(708, 462, 22, 14, 2, '#475569')}${r(680, 484, 22, 14, 2, '#475569')}
    </g>`,

  'ddr5-ram-kit': () => bg('#f6efe6', '#ecdcc8') + `
    ${shadow(450, 690, 340, 26)}
    ${[{ x: 0, y: 0, c: 'url(#ink)', a: TEAL2 }, { x: 40, y: 210, c: 'url(#inkH)', a: '#f59e0b' }].map((s) => `
    <g transform="translate(${s.x} ${s.y}) rotate(-5 450 330)">
      ${r(120, 300, 660, 150, 4, '#14532d')}
      ${r(140, 438, 300, 22, 0, 'url(#gold)')}${r(462, 438, 300, 22, 0, 'url(#gold)')}
      ${Array.from({ length: 24 }, (_, i) => r(146 + i * 12.3, 438, 3, 22, 0, '#a16207')).join('')}${Array.from({ length: 24 }, (_, i) => r(468 + i * 12.3, 438, 3, 22, 0, '#a16207')).join('')}
      <path d="M112 300 L150 262 H250 L270 240 H630 L650 262 H750 L788 300 V424 H112Z" fill="${s.c}" stroke="#0b1220" stroke-width="2"/>
      <path d="M150 262 H250 L270 240 H630 L650 262 H750 L770 282 H130Z" fill="#ffffff" opacity=".07"/>
      ${r(150, 300, 600, 8, 4, s.a)}
      ${[0, 1, 2, 3, 4, 5].map((i) => `<path d="M${176 + i * 30} 330 l16 0 l-22 76 l-16 0Z" fill="#ffffff" opacity=".1"/>`).join('')}
      ${r(400, 336, 230, 62, 6, '#0b1220', 'opacity=".7"')}
      <text x="515" y="379" font-family="Arial, Helvetica, sans-serif" font-size="34" font-weight="700" fill="#f8fafc" text-anchor="middle">DDR5 16GB</text>
      ${r(670, 340, 60, 54, 6, s.a, 'opacity=".9"')}
    </g>`).join('')}`,

  'wifi6-router': () => bg('#eaf3f7', '#d2e3ec') + `
    ${shadow(450, 700, 340, 26)}
    ${[230, 370, 530, 670].map((x, i) => `<g transform="rotate(${[-14, -5, 5, 14][i]} ${x} 560)">${r(x - 13, 250, 26, 320, 13, 'url(#inkH)')}${r(x - 13, 520, 26, 50, 6, '#0b1220')}</g>`).join('')}
    <path d="M160 560 H740 L790 660 Q796 684 770 684 H130 Q104 684 110 660Z" fill="url(#ink)"/>
    <path d="M160 560 H740 L752 584 H148Z" fill="#ffffff" opacity=".08"/>
    <path d="M110 660 Q104 684 130 684 H770 Q796 684 790 660Z" fill="#0b1220"/>
    ${[0, 1, 2, 3, 4].map((i) => `<circle cx="${250 + i * 34}" cy="640" r="7" fill="${i < 4 ? TEAL2 : '#f59e0b'}"/>`).join('')}
    ${r(520, 630, 150, 20, 10, '#0b1220')}${[0, 1, 2, 3, 4, 5, 6].map((i) => r(530 + i * 19, 636, 10, 8, 4, '#475569')).join('')}
    <g fill="none" stroke="${TEAL}" stroke-width="14" stroke-linecap="round">
      <path d="M406 238 Q450 206 494 238"/><path d="M376 214 Q450 156 524 214" opacity=".7"/><path d="M346 190 Q450 110 554 190" opacity=".4"/>
    </g>
    <circle cx="450" cy="264" r="13" fill="${TEAL}"/>`,

  'laser-printer': () => bg('#f1f5f2', '#dbe6df') + `
    ${shadow(450, 730, 350, 28)}
    <path d="M300 250 H600 L590 150 Q588 136 574 136 H326 Q312 136 310 150Z" fill="#ffffff" stroke="${SILVER}" stroke-width="2"/>
    ${r(340, 168, 220, 10, 5, SILVER)}${r(340, 192, 180, 10, 5, SILVER)}${r(340, 216, 200, 10, 5, SILVER)}
    <path d="M190 330 Q190 250 270 250 H630 Q710 250 710 330 V420 H190Z" fill="url(#silver)" stroke="${SILVER2}" stroke-width="2"/>
    ${r(260, 262, 380, 26, 13, INK2)}
    ${r(160, 400, 580, 230, 20, 'url(#silver)', `stroke="${SILVER2}" stroke-width="2"`)}
    ${r(160, 400, 580, 62, 20, INK)}${r(160, 430, 580, 32, 0, INK)}
    ${r(540, 414, 130, 34, 5, '#0b1220')}${r(550, 422, 70, 8, 4, TEAL2)}${r(550, 434, 44, 6, 3, '#475569')}
    <circle cx="700" cy="431" r="13" fill="${TEAL2}"/><circle cx="216" cy="431" r="7" fill="#34d399"/>
    ${r(220, 520, 460, 22, 6, INK2)}
    <path d="M232 540 H668 L700 690 Q704 706 688 706 H212 Q196 706 200 690Z" fill="#f8fafc" stroke="${SILVER2}" stroke-width="2"/>
    <path d="M250 540 H650 L672 660 H228Z" fill="#ffffff" stroke="${SILVER}" stroke-width="2"/>
    ${r(280, 574, 250, 10, 5, SILVER)}${r(280, 598, 330, 10, 5, SILVER)}${r(280, 622, 290, 10, 5, SILVER)}
    ${r(200, 630, 500, 0, 0, 'none')}`,
}

// The storefront crops these squares: product cards of this look show the middle 75 % of the width
// (3:4), hero tiles 80 % (4:5) and blog covers the middle 56 % of the height (16:9). Wide drawings
// are scaled around the centre so the whole product stays inside those crops.
const SCALE = { 'office-laptop-15': 0.8, 'creator-laptop-16': 0.8, 'graphics-card': 0.8, 'ddr5-ram-kit': 0.8, 'monitor-27': 0.85, 'nvme-ssd-1tb': 0.85, 'wifi6-router': 0.8 }
const BG_END = `<rect width="900" height="900" fill="url(#bg)"/>`
const fit = (slug, svg) => {
  const k = SCALE[slug]
  if (!k) return svg
  const [head, body] = svg.split(BG_END)
  if (body === undefined) throw new Error(`${slug}: background not found`)
  return `${head}${BG_END}<g transform='translate(450 450) scale(${k}) translate(-450 -450)'>${body}</g>`
}

fs.mkdirSync(outDir, { recursive: true })
const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 900, height: 900 }, deviceScaleFactor: 1 })
for (const [slug, draw] of Object.entries(pictures)) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="900" viewBox="0 0 900 900">${defs}${fit(slug, draw())}</svg>`
  await page.setContent(`<!doctype html><html><body style="margin:0;background:#fff">${svg}</body></html>`)
  const file = path.join(outDir, `${slug}.jpg`)
  await page.screenshot({ path: file, type: 'jpeg', quality: 88, clip: { x: 0, y: 0, width: 900, height: 900 } })
  console.log(slug, fs.statSync(file).size)
}
await browser.close()
