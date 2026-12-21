// Phase 4: open an existing trip from a (faked) GitHub blog, overwrite warning, timeline block.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { unzipSync, strFromU8 } from 'fflate'
import { allPassed, check, ignoreErrors, launch, base, root } from './lib.mjs'

const demo = join(root, 'trips/demoTrip')
const blog = new Map() // path -> Buffer
const put = (p, buf) => blog.set(p, Buffer.isBuffer(buf) ? buf : Buffer.from(buf))
put('trips/allTrips.ts', readFileSync(join(root, 'trips/allTrips.ts')))
for (const f of ['demoTrip.ts', '(TripDemotrip).vue', 'geometry.geojson'])
  put(`trips/demoTrip/${f}`, readFileSync(join(demo, f)))
for (const f of readdirSync(join(demo, 'images')))
  put(`trips/demoTrip/images/${f}`, readFileSync(join(demo, 'images', f)))

const writes = []
const cors = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': 'GET, OPTIONS'
}

const { browser, page, errors } = await launch()
const dialogs = []
let answer = true
page.on('dialog', (d) => {
  dialogs.push(d.message())
  return answer ? d.accept() : d.dismiss()
})

await page.route('https://api.github.com/**', async (route) => {
  const req = route.request()
  if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
  const url = new URL(req.url())
  const m = /^\/repos\/me\/blog\/(.*)$/.exec(url.pathname)
  const rest = m ? decodeURIComponent(m[1]) : ''
  if (req.method() !== 'GET') {
    writes.push(`${req.method()} ${rest}`)
    const j = (json, status = 201) => route.fulfill({ status, headers: cors, json })
    if (rest === 'git/blobs') return j({ sha: 'blob' + writes.length })
    if (rest === 'git/trees') return j({ sha: 'tree1' })
    if (rest === 'git/commits') return j({ sha: 'commit1', html_url: 'https://example.test/c/1' })
    if (rest === 'git/refs') return j({})
    if (rest === 'pulls') return j({ html_url: 'https://example.test/pull/7' })
    return j({})
  }
  if (rest === 'git/ref/heads/main')
    return route.fulfill({ status: 200, headers: cors, json: { object: { sha: 'base1' } } })
  if (rest === 'git/commits/base1')
    return route.fulfill({ status: 200, headers: cors, json: { tree: { sha: 'tree0' } } })
  if (rest.startsWith('git/ref/heads/editor/'))
    return route.fulfill({ status: 404, headers: cors, json: {} })
  if (rest.startsWith('pulls')) return route.fulfill({ status: 200, headers: cors, json: [] })
  if (rest.startsWith('git/trees/'))
    return route.fulfill({
      status: 200,
      headers: cors,
      json: { tree: [...blog.keys()].map((path) => ({ path, type: 'blob' })) }
    })
  if (rest.startsWith('contents/')) {
    const body = blog.get(rest.slice('contents/'.length))
    if (!body) return route.fulfill({ status: 404, headers: cors, json: {} })
    return route.fulfill({ status: 200, headers: cors, body })
  }
  return route.fulfill({ status: 404, headers: cors, json: {} })
})

await page.goto(base)
await page.click('text=Connect GitHub repo')
await page.fill('input[placeholder="your-github-username"]', 'me')
await page.fill('input[placeholder="slowglobe"]', 'blog')
await page.fill('input[placeholder^="github_pat"]', 'token')
await page.click('form button.primary')
await page.waitForSelector('[data-test=import-select]')
check(
  'blog trips are listed for import',
  (await page.locator('[data-test=import-select] option').allTextContents()).includes('demoTrip')
)

await page.selectOption('[data-test=import-select]', 'demoTrip')
await page.click('[data-test=import-trip]')
await page.waitForSelector('[data-test=import-report]', { timeout: 30000 })
check(
  'import opens the trip',
  (await page.locator('h2').first().textContent()).includes('An Example Trip')
)
const blockTypes = await page.locator('.editor .block strong').allTextContents()
check(
  'blocks arrive as editable blocks',
  blockTypes.filter((t) => /^Map/.test(t)).length >= 4,
  blockTypes.join('|')
)
check(
  'all photos fetched',
  (await page.locator('[data-test=import-report]').textContent()).includes('Could not fetch') ===
    false
)

// Exporting what was just imported must not raise an overwrite warning.
async function exportZip() {
  const before = dialogs.length
  const dl = page.waitForEvent('download', { timeout: 8000 }).catch(() => undefined)
  await page.click('[data-test=export]')
  const download = await dl
  return { download, dialogs: dialogs.slice(before) }
}
let out = await exportZip()
check(
  'no overwrite warning when the blog is unchanged',
  out.dialogs.length === 0 && !!out.download,
  out.dialogs.join('|')
)
const path = await out.download.path()
const files = unzipSync(new Uint8Array(readFileSync(path)))
const vue = strFromU8(files['trips/demoTrip/(TripDemotrip).vue'])
check(
  're-export keeps the map follow',
  vue.includes('<SGMapFollow') && vue.includes('<SGMapCutout')
)

// Someone edits the post in the blog: the next export has to warn.
const vuePath = 'trips/demoTrip/(TripDemotrip).vue'
put(vuePath, blog.get(vuePath).toString().replace('An Example Trip', 'Edited in the blog'))
answer = false
out = await exportZip()
check(
  'overwrite warning names the edited file',
  out.dialogs.length === 1 &&
    out.dialogs[0].includes('(TripDemotrip).vue') &&
    out.dialogs[0].includes('edited in the blog'),
  out.dialogs.join('|')
)
check('declining the warning cancels the export', !out.download)
answer = true
out = await exportZip()
check('accepting the warning exports', !!out.download)
out = await exportZip()
check('still warns while the blog copy differs from what was exported', out.dialogs.length === 1)

// Timeline block.
const insertEnd = page.locator('[data-test=insert]').last()
await insertEnd.selectOption('timeline')
const tl = page.locator('[data-test=tl-add]').last()
await tl.selectOption('photo')
await tl.selectOption('note')
await page.locator('.timeline-editor textarea').fill('Rain all day')
await tl.selectOption('map')
check('timeline items appear', (await page.locator('[data-test=tl-item]').count()) === 3)
answer = true
put(vuePath, blog.get(vuePath)) // keep remote as is; the dialog is accepted
out = await exportZip()
const zip2 = unzipSync(new Uint8Array(readFileSync(await out.download.path())))
const vue2 = strFromU8(zip2['trips/demoTrip/(TripDemotrip).vue'])
check(
  'timeline exports SGTimeline with its items',
  vue2.includes('<SGTimeline>') &&
    vue2.includes('<TLPhoto') &&
    vue2.includes('Rain all day') &&
    vue2.includes('<TLMapWindow')
)

// Publish: one commit on a new branch, then a pull request.
put(vuePath, readFileSync(join(demo, '(TripDemotrip).vue'))) // blog back to what was imported
out = undefined
await page.click('[data-test=publish]')
await page.waitForSelector('[data-test=published]', { timeout: 20000 })
const pubText = await page.locator('[data-test=published]').textContent()
check('publish reports the branch', pubText.includes('editor/demoTrip'), pubText)
check(
  'publish links the pull request',
  (await page.locator('[data-test=published] a').getAttribute('href')) ===
    'https://example.test/pull/7'
)
check(
  'publish makes one commit and one pull request',
  writes.filter((w) => w === 'POST git/commits').length === 1 && writes.includes('POST pulls')
)
check(
  'photos already in the blog are not uploaded again',
  writes.filter((w) => w === 'POST git/blobs').length < 6,
  String(writes.filter((w) => w === 'POST git/blobs').length)
)
const bad = ignoreErrors(errors)
check('no page errors', bad.length === 0, bad.join(' | '))
await browser.close()
process.exit(allPassed() ? 0 : 1)
