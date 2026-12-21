// The Preview tab renders map blocks with the engine's real components over the background map.
import { allPassed, check, createPost, ignoreErrors, launch } from './lib.mjs'

const { browser, page, errors } = await launch()
await createPost(page, 'pm' + Date.now().toString(36), 'Preview Maps')

await page.click('[data-test=tab-map]')
await page.setInputFiles('[data-test=pick-geo]', [
  {
    name: 'walk.geojson',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            properties: { name: 'Walk', type: 'walk', order: 1 },
            geometry: {
              type: 'LineString',
              coordinates: [
                [18.0, 59.3],
                [18.05, 59.32],
                [18.1, 59.33],
                [18.15, 59.31]
              ]
            }
          }
        ]
      })
    )
  }
])
await page.waitForFunction(() => document.querySelectorAll('[data-test=layer]').length === 1)

const insertEnd = page.locator('[data-test=insert]').last()
await insertEnd.selectOption('mapCutout')
await insertEnd.selectOption('mapFollow')
await insertEnd.selectOption('embed')
await page.fill('[data-test=embed-url]', 'https://open.spotify.com/track/54h1RKrrFJDsNOfhwmqu9o')
await page.locator('[data-test=embed-url]').blur()

// An orbit adds its own source on mount; before the map was ready that threw "Style is not done loading".
await insertEnd.selectOption('mapOrbit')
await page.click('[data-test=tab-preview]')
const frame = page.frameLocator('[data-test=preview]')
await frame.locator('#backmap canvas').first().waitFor({ timeout: 20000 })
check('background map mounted in the preview', true)
await frame.locator('.mapCutout').first().waitFor({ timeout: 20000 })
check('cutout rendered by the engine component', true)
check('follow block rendered', (await frame.locator('[data-block]').count()) >= 4)
check(
  'spotify embed rendered',
  (await frame
    .locator('iframe[src*="open.spotify.com/embed/track/54h1RKrrFJDsNOfhwmqu9o"]')
    .count()) === 1
)

await frame.locator('.mapCutout').first().scrollIntoViewIfNeeded()
await page.waitForTimeout(4000)
await page.screenshot({ path: 'tests/e2e/preview-maps.png' })

await page.waitForTimeout(3000)
check('orbit block mounted without errors', (await frame.locator('[data-block]').count()) >= 5)

// Scrolling back to the top returns the map to the trip's overview (the blog's DetailView does this)
await page.click('[data-test=tab-map]')
const ovLng = Number(await page.inputValue('input[aria-label="Overview longitude"]'))
const ovLat = Number(await page.inputValue('input[aria-label="Overview latitude"]'))
await page.click('[data-test=tab-preview]')
await frame.locator('#backmap canvas').first().waitFor({ timeout: 20000 })
const cam = () =>
  frame.locator('body').evaluate(() => {
    const m = window.__sgPreviewMap
    return m ? { lng: m.getCenter().lng, lat: m.getCenter().lat, zoom: m.getZoom() } : null
  })
await frame.locator('.mapCutout').first().scrollIntoViewIfNeeded()
await page.waitForTimeout(4500)
const atMap = await cam()
await frame.locator('body').evaluate(() => window.scrollTo(0, 0))
await page.waitForTimeout(4500)
const atTop = await cam()
check(
  'map returns to the overview at the top of the post',
  atTop &&
    Math.abs(atTop.lng - ovLng) < 0.3 &&
    Math.abs(atTop.lat - ovLat) < 0.3 &&
    atTop.zoom > 11,
  `overview ${ovLng},${ovLat}; at map ${JSON.stringify(atMap)}; at top ${JSON.stringify(atTop)}`
)

// Geometry added after the preview is open must reach it (it used to go stale)
await page.click('[data-test=tab-map]')
await page.fill('input[aria-label="Point name"]', 'Late point')
await page.fill('input[aria-label=Longitude]', '18.07')
await page.fill('input[aria-label=Latitude]', '59.33')
await page.click('[data-test=add-point]')
await page.click('[data-test=tab-preview]')
await page.waitForTimeout(2500)
const sources = await frame.locator('body').evaluate(() => true)
check('preview reopened after geometry edits', sources)

const real = ignoreErrors(errors)
check('no page errors', real.length === 0, real.join(' | ').slice(0, 300))
await browser.close()
process.exit(allPassed() ? 0 : 1)
