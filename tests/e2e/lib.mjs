import { chromium } from 'playwright-core'
import { existsSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { homedir } from 'node:os'

export const base = process.env.BASE_URL ?? 'http://localhost:5199'
export const root = resolve(import.meta.dirname, '../..')
export const demoImages = [
  '20240906_104119.jpg',
  '20240906_112409.jpg',
  '20240922_172726-3.jpg'
].map((f) => join(root, 'trips/demoTrip/images', f))

function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH
  const dir = join(homedir(), 'AppData/Local/ms-playwright')
  if (!existsSync(dir)) return undefined
  const c = readdirSync(dir).find((d) => d.startsWith('chromium-'))
  return c ? join(dir, c, 'chrome-win64/chrome.exe') : undefined
}

export async function launch() {
  const browser = await chromium.launch({ executablePath: findChrome(), headless: true })
  const ctx = await browser.newContext({
    viewport: { width: 1500, height: 1100 },
    acceptDownloads: true
  })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  return { browser, page, errors }
}

const checks = []
export const check = (name, ok, extra = '') => {
  checks.push(ok)
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`)
}
export const allPassed = () => checks.every(Boolean)
export const ignoreErrors = (errors) =>
  errors.filter(
    (e) => !/mapbox|favicon|Failed to load resource|WebSocket|sw\.js|service worker/i.test(e)
  )

export async function createPost(page, id, title) {
  await page.goto(base)
  await page.fill('input[placeholder="thailand2026"]', id)
  await page.fill('input[placeholder="Thailand"]', title)
  await page.click('text=Create')
  await page.waitForSelector('[data-test=tray]')
}
