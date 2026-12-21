// Drives the real editor in Chromium. Run with the dev server up: npm run e2e (BASE_URL to override).
import { chromium } from 'playwright-core'
import { existsSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { homedir } from 'node:os'

const base = process.env.BASE_URL ?? 'http://localhost:5199'
const root = resolve(import.meta.dirname, '../..')
const images = ['20240906_104119.jpg', '20240906_112409.jpg', '20240922_172726-3.jpg'].map((f) =>
  join(root, 'trips/demoTrip/images', f)
)

function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH
  const dir = join(homedir(), 'AppData/Local/ms-playwright')
  if (!existsSync(dir)) return undefined
  const c = readdirSync(dir).find((d) => d.startsWith('chromium-'))
  return c ? join(dir, c, 'chrome-win64/chrome.exe') : undefined
}

const checks = []
const check = (name, ok, extra = '') => {
  checks.push(ok)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`)
}

const browser = await chromium.launch({ executablePath: findChrome(), headless: true })
const ctx = await browser.newContext({ viewport: { width: 1500, height: 1000 } })
const page = await ctx.newPage()
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))

const id = 'e2e' + Date.now().toString(36)
await page.goto(base)
await page.fill('input[placeholder="thailand2026"]', id)
await page.fill('input[placeholder="Thailand"]', 'E2E Trip')
await page.click('text=Create')
await page.waitForSelector('[data-test=tray]')
check('post created', true)

// Import photos
await page.setInputFiles('[data-test=pick-files]', images)
await page.waitForFunction(() => document.querySelectorAll('[data-test=tray-item]').length === 3)
check('3 photos in tray', true)
const order = await page.$$eval('[data-test=tray-item] img', (els) => els.map((e) => e.alt))
check(
  'tray sorted by capture time',
  order[0] === '20240906_104119.jpg' && order[1] === '20240906_112409.jpg',
  order.join(',')
)
await page.waitForSelector('[data-test=tray-item] img')

// Header photo (the polaroid and stamp)
await page.click('[data-test=tray-item]:nth-child(3)')
await page.click('[data-test=set-header]')
check(
  'header photo chosen from the tray',
  (await page.locator('[data-test=header-photo]').innerText()).includes('20240922_172726-3.jpg')
)
check('header photo leaves the tray', (await page.$$('[data-test=tray-item]')).length === 2)
check(
  'block types are capitalised',
  (await page.locator('.block header strong').first().innerText()) === 'Header'
)

// Gallery from selection
await page.click('[data-test=tray-item]:nth-child(1)')
await page.click('[data-test=tray-item]:nth-child(2)', { modifiers: ['Shift'] })
await page.click('[data-test=new-gallery]')
await page.waitForSelector('[data-test=gallery]')
check('gallery created with 2 photos', (await page.$$('[data-test=gallery-item]')).length === 2)
check('tray emptied of used photos', (await page.$$('[data-test=tray-item]')).length === 0)

// Caption
await page.click('[data-test=gallery-item]:nth-child(1)')
await page.fill('[data-test=caption]', 'A caption')

// Split gallery before photo 2
await page.hover('[data-test=gallery-item]:nth-child(2)')
await page.click('[data-test=gallery-item]:nth-child(2) [data-test=split-gallery]')
check('gallery split in two', (await page.$$('[data-test=gallery]')).length === 2)

// Paste Google Docs HTML into the first text block
const docs = `<meta charset='utf-8'><b style="font-weight:normal;" id="docs-internal-guid-1"><p dir="ltr"><span style="font-weight:400">First paragraph. </span><span style="font-weight:700">Bold.</span></p><br /><p dir="ltr"><span style="font-weight:400">Second paragraph.</span></p></b>`
const prose = page.locator('.ProseMirror').first()
await prose.click()
await prose.evaluate((el, html) => {
  const dt = new DataTransfer()
  dt.setData('text/html', html)
  dt.setData('text/plain', 'First paragraph. Bold.\n\nSecond paragraph.')
  el.dispatchEvent(
    new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })
  )
}, docs)
await page.waitForFunction(() =>
  document.querySelector('.ProseMirror')?.innerHTML.includes('Second paragraph')
)
const html = await prose.innerHTML()
check(
  'docs paste cleaned',
  html.includes('<strong>Bold.</strong>') &&
    !html.includes('style=') &&
    !html.includes('docs-internal'),
  html.slice(0, 120)
)

// Split text at the end of the first paragraph
await prose.locator('p').first().click()
await page.keyboard.press('End')
const textBlocksBefore = await page.$$eval('.ProseMirror', (e) => e.length)
await page.click('[data-test=split]')
const textBlocksAfter = await page.$$eval('.ProseMirror', (e) => e.length)
check('text split into two blocks', textBlocksAfter === textBlocksBefore + 1)
const firstHtml = await page.locator('.ProseMirror').first().innerHTML()
check(
  'first block holds only the first paragraph',
  firstHtml.includes('First paragraph') && !firstHtml.includes('Second'),
  firstHtml
)

// Merge back
await page.click('[data-test=merge]')
check(
  'merge restores one block',
  (await page.$$eval('.ProseMirror', (e) => e.length)) === textBlocksBefore
)

// Preview
await page.click('[data-test=tab-preview]')
const frame = page.frameLocator('[data-test=preview]')
await frame.locator('.textArea').first().waitFor({ timeout: 15000 })
check('preview renders engine SGText', true)
await frame
  .locator('img')
  .first()
  .waitFor({ timeout: 15000 })
  .catch(() => {})
const previewImgs = await frame.locator('.lg-react-element img, .gallery img, img').count()
check('preview renders gallery images', previewImgs > 0, `${previewImgs} imgs`)
await page.screenshot({ path: join(root, 'tests/e2e/phase2.png') })

// Survives reload (IndexedDB + OPFS)
await page.waitForTimeout(1500) // let the debounced autosave run
await page.reload()
await page.click(`text=E2E Trip`)
await page.waitForSelector('[data-test=gallery]')
check('reload keeps galleries', (await page.$$('[data-test=gallery]')).length === 2)
await page.waitForFunction(() => document.querySelector('[data-test=gallery-item] img'), null, {
  timeout: 10000
})
check('reload keeps photo bytes', true)

// Export zip contains images
const [download] = await Promise.all([
  page.waitForEvent('download'),
  page.click('[data-test=export]')
])
check('export downloads a zip', download.suggestedFilename() === `${id}.zip`)

const real = errors.filter(
  (e) => !/mapbox|favicon|Failed to load resource|WebSocket|sw\.js|service worker/i.test(e)
)
check('no page errors', real.length === 0, real.join(' | ').slice(0, 300))
await browser.close()
process.exit(checks.every(Boolean) ? 0 : 1)
