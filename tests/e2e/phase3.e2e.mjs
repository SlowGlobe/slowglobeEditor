// Map data: import, merge, trim, simplify, points, photo locations, map blocks, export.
import { readFileSync } from 'node:fs'
import { unzipSync, strFromU8 } from 'fflate'
import { allPassed, check, createPost, demoImages, ignoreErrors, launch } from './lib.mjs'

const gpx = (name, pts) => ({
  name: `${name}.gpx`,
  mimeType: 'application/gpx+xml',
  buffer: Buffer.from(
    `<?xml version="1.0"?><gpx version="1.1" creator="t" xmlns="http://www.topografix.com/GPX/1/1"><trk><name>${name}</name><trkseg>${pts
      .map(([lat, lon, t]) => `<trkpt lat="${lat}" lon="${lon}"><time>${t}</time></trkpt>`)
      .join('')}</trkseg></trk></gpx>`
  )
})
// Tbilisi is UTC+4: the demo photo was taken 10:41 local, which is 06:41 UTC.
const mm = (n) => String(n).padStart(2, '0')
const walkA = gpx(
  'Walk A',
  Array.from({ length: 6 }, (_, i) => [
    41.7 + i * 0.001,
    44.8 + i * 0.001,
    `2024-09-06T06:${mm(30 + i * 5)}:00Z`
  ])
)
const walkB = gpx(
  'Walk B',
  Array.from({ length: 6 }, (_, i) => [
    41.705 + i * 0.001,
    44.805 + i * 0.001,
    `2024-09-06T07:${mm(i * 5)}:00Z`
  ])
)

const { browser, page, errors } = await launch()
const id = 'geo' + Date.now().toString(36)
await createPost(page, id, 'Geo Trip')
await page.setInputFiles('[data-test=pick-files]', demoImages)
await page.waitForFunction(() => document.querySelectorAll('[data-test=tray-item]').length === 3)

await page.click('[data-test=tab-map]')
await page.setInputFiles('[data-test=pick-geo]', [walkA, walkB])
await page.waitForFunction(() => document.querySelectorAll('[data-test=layer]').length === 2)
check('two GPX tracks imported as layers', true)
await page.locator('[data-test=geo-map] canvas').first().waitFor({ timeout: 20000 })
check('basemap canvas drawn', true)
const lat = Number(await page.inputValue('input[aria-label="Overview latitude"]'))
check('overview centred on the imported data automatically', lat > 41 && lat < 42, `lat ${lat}`)
await page.fill('input[aria-label="Overview zoom"]', '9')
await page.click('[data-test=overview-from-data]')
check(
  '"Centre on my data" resets the zoom',
  (await page.inputValue('input[aria-label="Overview zoom"]')) !== '9'
)
await page.fill('input[aria-label="Overview zoom"]', '8')

// type + order
const first = page.locator('[data-test=layer]').first()
await first.locator('select[aria-label=Type]').selectOption('walk')
await first.locator('input.num').fill('1')
await first.locator('input.num').blur()

// Photo locations from tracks
const sug = page.locator('[data-test=suggestions]')
await sug.waitFor()
check(
  'photos can be placed from track times',
  (await sug.innerText()).includes('can be placed'),
  (await sug.innerText()).trim()
)
await page.click('[data-test=accept-suggestions]')
await page.waitForFunction(() => !document.querySelector('[data-test=suggestions]'))
check('suggestions accepted', true)

// Trim first (a straight test line would simplify down to two points), then preview simplify
await first.locator('[data-test=trim]').click()
await page.locator('.tool input[type=range]').nth(1).fill('3')
await page.click('[data-test=apply-tool]')
const firstText = (await first.innerText()).replace(/\s+/g, ' ')
check('trim applied', firstText.includes('4 pts'), firstText.slice(0, 120))
await first.locator('[data-test=simplify]').click()
check(
  'simplify shows point counts',
  /\d+ → \d+ points/.test(await page.locator('[data-test=simplify-preview]').innerText())
)
await first.locator('[data-test=simplify]').click()

// Merge
await page.locator('[data-test=layer] .head input[type=checkbox]').nth(0).check()
await page.locator('[data-test=layer] .head input[type=checkbox]').nth(1).check()
await page.click('[data-test=merge-tracks]')
await page.waitForFunction(() => document.querySelectorAll('[data-test=layer]').length === 1)
check('merge makes one track', true)

// Add a named point + paste GeoJSON
await page.fill('input[aria-label="Point name"]', 'Base camp')
await page.fill('input[aria-label=Longitude]', '42.4')
await page.fill('input[aria-label=Latitude]', '41.41')
await page.click('[data-test=add-point]')
await page.waitForFunction(() => document.querySelectorAll('[data-test=layer]').length === 2)
// Place a point by clicking the map
await page.click('[data-test=place-point]')
await page
  .locator('[data-test=geo-map] canvas')
  .first()
  .click({ position: { x: 200, y: 120 } })
await page.waitForFunction(
  () => document.querySelector('input[aria-label=Longitude]')?.value !== ''
)
check('map click fills the coordinates', true)
await page.fill('input[aria-label="Point name"]', 'Clicked spot')
await page.click('[data-test=add-point]')
await page.waitForFunction(() => document.querySelectorAll('[data-test=layer]').length === 3)
check('point added from a map click', true)
await page.locator('[data-test=layer]').nth(2).locator('button[title=Delete]').click()
await page.waitForFunction(() => document.querySelectorAll('[data-test=layer]').length === 2)

await page.locator('summary', { hasText: 'Paste GeoJSON' }).click()
await page.fill(
  '[data-test=paste-geo]',
  JSON.stringify({
    type: 'Feature',
    properties: { name: 'Train' },
    geometry: {
      type: 'LineString',
      coordinates: [
        [42.0, 41.0],
        [42.2, 41.2]
      ]
    }
  })
)
await page.click('[data-test=paste-import]')
await page.waitForFunction(() => document.querySelectorAll('[data-test=layer]').length === 3)
check('point and pasted GeoJSON added', true)
await page.fill('[data-test=paste-geo]', 'nonsense')
await page.click('[data-test=paste-import]')
check('bad paste shows an error', await page.locator('[data-test=geo-error]').isVisible())

// Map blocks
const insertEnd = page.locator('[data-test=insert]').last()
await insertEnd.selectOption('mapCutout')
const cut = page.locator('[data-test=block-mapCutout]')
await cut.locator('[data-test=fit-mode]').selectOption('some')
await cut.locator('[data-test=fit-list] input').nth(2).check() // the pasted "Train" line is the 3rd layer
await insertEnd.selectOption('mapFollow')
await insertEnd.selectOption('mapOrbit')
await page.locator('[data-test=orbit-source]').selectOption({ label: 'Base camp' })
await insertEnd.selectOption('embed')
await page.fill(
  '[data-test=embed-url]',
  'https://open.spotify.com/track/54h1RKrrFJDsNOfhwmqu9o?si=zzz'
)
await page.locator('[data-test=embed-url]').blur()
check(
  'spotify link cut down',
  (await page.locator('[data-test=block-embed]').innerText()).includes(
    'track/54h1RKrrFJDsNOfhwmqu9o'
  )
)

// Map picker without a token explains itself
await cut.locator('[data-test=toggle-picker]').click()

// Reload keeps geometry
await page.waitForTimeout(1500)
await page.reload()
await page.click('text=Geo Trip')
await page.click('[data-test=tab-map]')
await page.waitForFunction(() => document.querySelectorAll('[data-test=layer]').length === 3)
check('reload keeps geometry', true)

// A gallery that shows its photos on the map, so the placed coordinates reach the export
await page.click('text=Photos')
await page.click('[data-test=tray-item]:nth-child(1)')
await page.click('[data-test=tray-item]:nth-child(3)', { modifiers: ['Shift'] })
await page.click('[data-test=new-gallery]')
await page
  .locator('[data-test=gallery] label', { hasText: 'Show photos on the map' })
  .locator('input')
  .check()

// Export and inspect the files
const [download] = await Promise.all([
  page.waitForEvent('download'),
  page.click('[data-test=export]')
])
const files = unzipSync(new Uint8Array(readFileSync(await download.path())))
const vue = strFromU8(
  files[`trips/${id}/(Trip${id[0].toUpperCase()}${id.slice(1).toLowerCase()}).vue`]
)
const geo = JSON.parse(strFromU8(files[`trips/${id}/geometry.geojson`]))
const tripTs = strFromU8(files[`trips/${id}/${id}.ts`])
check(
  'overview exported',
  /center: \[44\.\d+, 41\.\d+\]/.test(tripTs) && tripTs.includes('zoom: 8'),
  tripTs.match(/overview: \{[^}]*\}/s)?.[0].replace(/\s+/g, ' ')
)
check(
  'geometry exported with ids',
  geo.features.length === 3 && geo.features.every((f) => /^f_/.test(f.id))
)
check(
  'cutout fits only the chosen index',
  vue.includes(':fit-only-to-indexes="[2]"'),
  vue.match(/<SGMapCutout[^>]*>/)?.[0]
)
check('orbit uses the point coordinates', vue.includes(':center="[42.4, 41.41]"'))
check(
  'follow const written',
  /const \w+ = geom\.value\?\.features\[0\] as Feature<LineString>/.test(vue)
)
check('spotify embed written', vue.includes('<SpotifyEmbed url="track/54h1RKrrFJDsNOfhwmqu9o"'))
check(
  'track-matched photo coordinates exported',
  /coords: \[44\.8/.test(vue),
  vue.match(/coords: \[[^\]]*\]/)?.[0]
)
check(
  'export contains images',
  Object.keys(files).some((k) => k.includes('/images/'))
)

const real = ignoreErrors(errors)
check('no page errors', real.length === 0, real.join(' | ').slice(0, 300))
await page.screenshot({ path: 'tests/e2e/phase3.png' })
await browser.close()
process.exit(allPassed() ? 0 : 1)
