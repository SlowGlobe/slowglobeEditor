import type { FeatureCollection } from 'geojson'
import type { Map as MapboxMap } from 'mapbox-gl'

// The same style and public token the engine's background map uses (engine/src/functions/map.ts),
// so the editor's maps look like the blog. A token saved in the editor overrides the default.
export const ENGINE_MAPBOX_TOKEN =
  'pk.eyJ1IjoiZGxiczAiLCJhIjoiY20wdGlpMmc2MHJqaDJsczVtNXRvN2ZneCJ9.47aVkXUGN8JNldnZUjj-nA'
export const ENGINE_STYLE = 'mapbox://styles/dlbs0/cm0zbvi4501a501pj3rkd5sls'
export const SATELLITE_STYLE = 'mapbox://styles/mapbox/satellite-streets-v12'

const MAROON = 'rgb(110, 25, 25)'
const TAN = '#aa8c53'

/** Marker images the engine ships; registered under both the file name and the engine's own alias. */
const ICONS: [string, string][] = [
  ['campsite', 'campsite'],
  ['mountain', 'mountain'],
  ['picnic-site', 'picnic'],
  ['plane', 'plane'],
  ['racetrack', 'flag'],
  ['target', 'target'],
  ['diamond', 'diamond'],
  ['circle', 'circle'],
  ['dot', 'dot']
]

function loadImage(map: MapboxMap, url: string) {
  return new Promise<ImageBitmap | HTMLImageElement | ImageData | undefined>((resolve) =>
    map.loadImage(url, (err, img) => resolve(err ? undefined : (img ?? undefined)))
  )
}

/** Features with their id copied into a property, so layers can filter on it. */
export function withIdProps(fc: FeatureCollection): FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: fc.features.map((f) => ({
      ...f,
      properties: { ...f.properties, sgid: String(f.id ?? '') }
    }))
  }
}

const LINE_LAYOUT = { 'line-cap': 'round', 'line-join': 'round' } as const

/** Draft tracks and points, styled like the engine's detail layers (walk dotted, train dashed, flights doubled). */
export async function addDraftLayers(map: MapboxMap, data: FeatureCollection) {
  map.addSource('draft', { type: 'geojson', data: withIdProps(data) })
  const is = (t: string) => ['==', ['get', 'type'], t]
  const other = ['!', ['in', ['get', 'type'], ['literal', ['walk', 'flight', 'boat']]]]
  const lines = ['==', ['geometry-type'], 'LineString']

  map.addLayer({
    id: 'draft-selected',
    type: 'line',
    source: 'draft',
    filter: ['==', ['get', 'sgid'], ''],
    layout: LINE_LAYOUT,
    paint: { 'line-color': '#ffd24a', 'line-width': 14, 'line-opacity': 0.8 }
  })
  map.addLayer({
    id: 'draft-walk',
    type: 'line',
    source: 'draft',
    filter: ['all', lines, is('walk')],
    layout: LINE_LAYOUT,
    paint: { 'line-color': MAROON, 'line-width': 5, 'line-dasharray': [0, 2] }
  })
  map.addLayer({
    id: 'draft-line',
    type: 'line',
    source: 'draft',
    filter: ['all', lines, ['any', other, is('boat')]],
    layout: LINE_LAYOUT,
    paint: { 'line-color': ['case', is('boat'), TAN, MAROON], 'line-width': 5 }
  })
  map.addLayer({
    id: 'draft-dashes',
    type: 'line',
    source: 'draft',
    filter: ['all', lines, ['in', ['get', 'type'], ['literal', ['train', 'bus']]]],
    layout: LINE_LAYOUT,
    paint: { 'line-color': TAN, 'line-width': 3, 'line-dasharray': [0, 2, 2] }
  })
  map.addLayer({
    id: 'draft-flight',
    type: 'line',
    source: 'draft',
    filter: ['all', lines, is('flight')],
    paint: { 'line-color': MAROON, 'line-width': 1.5, 'line-gap-width': 3 }
  })
  // Lines with no type yet get the default colour so freshly imported tracks are visible.
  map.addLayer({
    id: 'draft-untyped',
    type: 'line',
    source: 'draft',
    filter: ['all', lines, ['!', ['has', 'type']]],
    layout: LINE_LAYOUT,
    paint: { 'line-color': MAROON, 'line-width': 4 }
  })
  map.addLayer({
    id: 'draft-points',
    type: 'circle',
    source: 'draft',
    filter: ['all', ['==', ['geometry-type'], 'Point'], ['!', ['has', 'icon']]],
    paint: {
      'circle-color': MAROON,
      'circle-radius': 6,
      'circle-stroke-color': '#fff',
      'circle-stroke-width': 2
    }
  })

  for (const [file, alias] of ICONS) {
    const img = await loadImage(map, `/images/${file}.png`)
    if (!img) continue
    for (const name of new Set([file, alias])) if (!map.hasImage(name)) map.addImage(name, img)
  }
  map.addLayer({
    id: 'draft-icons',
    type: 'symbol',
    source: 'draft',
    filter: ['all', ['==', ['geometry-type'], 'Point'], ['has', 'icon']],
    layout: {
      'icon-image': ['get', 'icon'],
      'icon-size': 0.5,
      'icon-allow-overlap': true,
      'text-field': ['get', 'name'],
      'text-offset': [0, 1.4],
      'text-size': 12,
      'text-optional': true
    },
    paint: { 'text-color': MAROON, 'text-halo-color': '#fff', 'text-halo-width': 1.5 }
  })
}

export const CLICK_LAYERS = [
  'draft-walk',
  'draft-line',
  'draft-dashes',
  'draft-flight',
  'draft-untyped',
  'draft-points',
  'draft-icons'
]
