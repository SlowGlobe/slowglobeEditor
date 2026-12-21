// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import type { Feature, FeatureCollection, LineString } from 'geojson'
import { guessTrackType, parseGeoFile, GeoImportError } from '../src/core/geo/import'
import {
  lineStats,
  lineTimes,
  mergeLines,
  previewSimplify,
  simplifyLine,
  simplifyIndices,
  trimLine,
  trimLineByTime,
  type LineFeature
} from '../src/core/geo/lines'
import {
  addPoint,
  boundsOf,
  DEFAULT_OVERVIEW,
  isDefaultOverview,
  suggestOverview,
  moveFeature,
  removeFeature,
  revealWarnings,
  setFeatureProps
} from '../src/core/geo/features'
import { applySuggestions, suggestCoordsFromTracks } from '../src/core/geo/photoCoords'
import { projectToSvg } from '../src/core/geo/project'
import { loadFixture } from './helpers'

// 5 points a minute apart along the equator in Stockholm's winter (UTC+1), so UTC 09:00 = 10:00 local.
const GPX = `<?xml version="1.0"?><gpx version="1.1" creator="t" xmlns="http://www.topografix.com/GPX/1/1">
<wpt lat="59.33" lon="18.07"><name>Cafe</name></wpt>
<trk><name>Morning walk</name>
<trkseg><trkpt lat="59.0" lon="18.0"><ele>5</ele><time>2025-01-10T09:00:00Z</time></trkpt>
<trkpt lat="59.0" lon="18.01"><ele>6</ele><time>2025-01-10T09:01:00Z</time></trkpt></trkseg>
<trkseg><trkpt lat="59.0" lon="18.02"><ele>7</ele><time>2025-01-10T09:02:00Z</time></trkpt>
<trkpt lat="59.0" lon="18.03"><ele>8</ele><time>2025-01-10T09:03:00Z</time></trkpt></trkseg></trk></gpx>`

const KML = `<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document>
<Placemark><name>Flight</name><LineString><coordinates>10,50,0 20,50,0 30,50,0</coordinates></LineString></Placemark></Document></kml>`

function line(id: string, coords: [number, number][], times?: string[]): LineFeature {
  return {
    type: 'Feature',
    id,
    properties: times ? { coordinateProperties: { times } } : {},
    geometry: { type: 'LineString', coordinates: coords }
  }
}
const fcOf = (...f: Feature[]): FeatureCollection => ({ type: 'FeatureCollection', features: f })

describe('parseGeoFile', () => {
  it('reads GPX: joins segments, localises UTC times, adds ids and metadata', () => {
    const fs = parseGeoFile('walk.gpx', GPX, new Date('2025-02-01T12:00:00Z'))
    const track = fs.find((f) => f.geometry.type === 'LineString') as LineFeature
    expect(track.geometry.coordinates).toHaveLength(4)
    expect(lineTimes(track)).toEqual([
      '2025-01-10T10:00:00',
      '2025-01-10T10:01:00',
      '2025-01-10T10:02:00',
      '2025-01-10T10:03:00'
    ])
    expect(track.id).toMatch(/^f_/)
    expect(track.properties?.sg).toEqual({
      source: 'walk.gpx',
      imported: '2025-02-01',
      label: 'Morning walk'
    })
    const wpt = fs.find((f) => f.geometry.type === 'Point')!
    expect(wpt.properties?.name).toBe('Cafe')
    expect(new Set(fs.map((f) => f.id)).size).toBe(fs.length)
  })

  it('reads KML', () => {
    const [f] = parseGeoFile('flight.kml', KML)
    expect(f!.geometry.type).toBe('LineString')
    expect(f!.properties?.sg).toMatchObject({ label: 'Flight' })
  })

  it('reads GeoJSON as collection, feature or bare geometry, keeping engine properties', () => {
    const fc = fcOf({
      ...line('f_keep1', [
        [0, 0],
        [1, 1]
      ]),
      properties: { type: 'train', order: 3, junk: 1 }
    })
    const [a] = parseGeoFile('x.geojson', JSON.stringify(fc))
    expect(a!.id).toBe('f_keep1')
    expect(a!.properties).toMatchObject({ type: 'train', order: 3 })
    expect(a!.properties).not.toHaveProperty('junk')
    expect(parseGeoFile('x.json', JSON.stringify(fc.features[0]))).toHaveLength(1)
    expect(
      parseGeoFile('x.json', JSON.stringify({ type: 'Point', coordinates: [1, 2] }))
    ).toHaveLength(1)
  })

  it('rejects junk with a readable error', () => {
    expect(() => parseGeoFile('x.geojson', '{"nope":1}')).toThrow(GeoImportError)
    expect(() => parseGeoFile('x.geojson', 'not json')).toThrow('Could not read')
    expect(() => parseGeoFile('x.gpx', '<gpx')).toThrow('XML')
  })

  it('guesses a mode of travel from speed, only as a starting point', () => {
    const t = (min: number) => `2025-01-01T00:${String(min).padStart(2, '0')}:00`
    expect(
      guessTrackType(
        line(
          'f_a',
          [
            [0, 0],
            [0, 0.01]
          ],
          [t(0), t(10)]
        )
      )
    ).toBe('walk') // ~6.7 km/h
    expect(
      guessTrackType(
        line(
          'f_b',
          [
            [0, 0],
            [0, 0.1]
          ],
          [t(0), t(10)]
        )
      )
    ).toBe('drive') // ~67 km/h
    expect(
      guessTrackType(
        line(
          'f_c',
          [
            [0, 0],
            [0, 1]
          ],
          [t(0), t(10)]
        )
      )
    ).toBe('flight') // ~668 km/h
    expect(
      guessTrackType(
        line('f_d', [
          [0, 0],
          [1, 1]
        ])
      )
    ).toBeUndefined()
  })
})

describe('line operations', () => {
  const times = [
    '2025-01-01T10:00:00',
    '2025-01-01T10:01:00',
    '2025-01-01T10:02:00',
    '2025-01-01T10:03:00'
  ]
  const mk = () =>
    line(
      'f_t',
      [
        [0, 0],
        [1, 0],
        [2, 0],
        [3, 0]
      ],
      [...times]
    )

  it('trims by index and by time, keeping times in step', () => {
    const a = mk()
    trimLine(a, 1, 2)
    expect(a.geometry.coordinates).toEqual([
      [1, 0],
      [2, 0]
    ])
    expect(lineTimes(a)).toEqual(times.slice(1, 3))
    const b = mk()
    trimLineByTime(b, '2025-01-01T10:01:00', '2025-01-01T10:03:00')
    expect(b.geometry.coordinates).toHaveLength(3)
    expect(() => trimLineByTime(mk(), '2030-01-01T00:00:00', '2031-01-01T00:00:00')).toThrow(
      'Fewer than two'
    )
    expect(() => trimLine(mk(), 2, 2)).toThrow('two points')
    expect(() =>
      trimLineByTime(
        line('f_n', [
          [0, 0],
          [1, 1]
        ]),
        'a',
        'b'
      )
    ).toThrow('no times')
  })

  it('simplifies, keeping ends and times', () => {
    const coords: [number, number][] = [
      [0, 0],
      [0.001, 0.00001],
      [0.002, 0],
      [0.003, 0.01],
      [0.004, 0]
    ]
    const f = line(
      'f_s',
      coords,
      coords.map((_, i) => `2025-01-01T10:0${i}:00`)
    )
    expect(previewSimplify(f, 50)).toEqual({ before: 5, after: 4 })
    expect(f.geometry.coordinates).toHaveLength(5) // preview doesn't change anything
    expect(simplifyLine(f, 50)).toEqual({ before: 5, after: 4 })
    expect(f.geometry.coordinates[0]).toEqual([0, 0])
    expect(f.geometry.coordinates.at(-1)).toEqual([0.004, 0])
    expect(lineTimes(f)).toHaveLength(4)
    expect(
      simplifyIndices(
        [
          [0, 0],
          [1, 1]
        ],
        100
      )
    ).toEqual([0, 1])
    expect(simplifyIndices(coords, 0)).toEqual([0, 1, 2, 3, 4])
  })

  it('merges end to start in place, keeping the first track props and joining times only if all have them', () => {
    const a = line(
      'f_a',
      [
        [0, 0],
        [1, 0]
      ],
      ['2025-01-01T10:00:00', '2025-01-01T10:01:00']
    )
    a.properties = { ...a.properties, type: 'walk', order: 1, sg: { label: 'A' } }
    const b = line(
      'f_b',
      [
        [1, 0],
        [2, 0]
      ],
      ['2025-01-01T10:02:00', '2025-01-01T10:03:00']
    )
    b.properties = { ...b.properties, sg: { label: 'B' } }
    const mid = addPointFeature()
    const fc = fcOf(a, mid, b)
    const merged = mergeLines(fc, ['f_a', 'f_b'])
    expect(fc.features.map((f) => f.id)).toEqual(['f_a', mid.id])
    expect(merged.geometry.coordinates).toHaveLength(4)
    expect(lineTimes(merged)).toHaveLength(4)
    expect(merged.properties).toMatchObject({ type: 'walk', order: 1 })
    expect((merged.properties!.sg as { label: string }).label).toBe('A + B')

    const c = line('f_c', [
      [0, 0],
      [1, 0]
    ])
    const d = line(
      'f_d',
      [
        [1, 0],
        [2, 0]
      ],
      ['2025-01-01T10:02:00', '2025-01-01T10:03:00']
    )
    expect(lineTimes(mergeLines(fcOf(c, d), ['f_c', 'f_d']))).toBeUndefined()
    expect(() => mergeLines(fcOf(c), ['f_c'])).toThrow('at least two')
    expect(() => mergeLines(fcOf(c, mid), ['f_c', mid.id as string])).toThrow('not a track')
  })

  it('reports stats', () => {
    const s = lineStats(mk())
    expect(s.points).toBe(4)
    expect(s.km).toBeGreaterThan(300)
    expect(s.start).toBe(times[0])
  })
})

function addPointFeature(): Feature {
  const fc = fcOf()
  return addPoint(fc, [5, 5], 'Mid', 'campsite')
}

describe('feature operations', () => {
  it('sets engine props where the engine reads them, and the label under sg', () => {
    const fc = fcOf(
      line('f_a', [
        [0, 0],
        [1, 1]
      ])
    )
    setFeatureProps(fc, 'f_a', { type: 'train', order: 2, overview: false, label: 'Train ride' })
    expect(fc.features[0]!.properties).toEqual({
      type: 'train',
      order: 2,
      overview: false,
      sg: { label: 'Train ride' }
    })
    setFeatureProps(fc, 'f_a', { order: null, label: '' })
    expect(fc.features[0]!.properties).toEqual({ type: 'train', overview: false, sg: {} })
    expect(() => setFeatureProps(fc, 'f_zz', {})).toThrow('not found')
  })

  it('adds points with name and icon, reorders and removes', () => {
    const fc = fcOf(
      line('f_a', [
        [0, 0],
        [1, 1]
      ]),
      line('f_b', [
        [0, 0],
        [1, 1]
      ])
    )
    const p = addPoint(fc, [10, 20], 'Base camp', 'campsite')
    expect(p.properties).toMatchObject({ name: 'Base camp', icon: 'campsite' })
    moveFeature(fc, p.id as string, 0)
    expect(fc.features[0]).toBe(p)
    moveFeature(fc, 'f_a', 99)
    expect(fc.features.map((f) => f.id)).toEqual([p.id, 'f_b', 'f_a'])
    removeFeature(fc, 'f_b')
    expect(fc.features).toHaveLength(2)
  })

  it('computes bounds and warns when order is only on some features', () => {
    const a = line('f_a', [
      [0, 0],
      [2, 3]
    ])
    const b = line('f_b', [
      [5, 5],
      [6, 6]
    ])
    expect(boundsOf(fcOf(a, b))).toEqual([0, 0, 6, 6])
    expect(boundsOf(fcOf(a, b), ['f_a'])).toEqual([0, 0, 2, 3])
    expect(boundsOf(fcOf())).toBeUndefined()
    expect(revealWarnings(fcOf(a, b))).toEqual([])
    a.properties = { order: 1 }
    expect(revealWarnings(fcOf(a, b))).toEqual([expect.stringContaining('f_b')])
  })
})

describe('photo coordinates from tracks', () => {
  const track = line(
    'f_trk',
    [
      [10, 50],
      [11, 51],
      [12, 52]
    ],
    ['2025-01-01T10:00:00', '2025-01-01T10:10:00', '2025-01-01T10:20:00']
  )
  const base = () => {
    const { post } = loadFixture()
    post.media = {
      m_mid: { file: 'a.jpg', kind: 'image', takenAt: '2025-01-01T10:05:00' },
      m_end: { file: 'b.jpg', kind: 'image', takenAt: '2025-01-01T10:25:00' },
      m_far: { file: 'c.jpg', kind: 'image', takenAt: '2025-01-01T12:00:00' },
      m_has: { file: 'd.jpg', kind: 'image', takenAt: '2025-01-01T10:05:00', coords: [1, 1] },
      m_none: { file: 'e.jpg', kind: 'image' }
    }
    return post
  }

  it('interpolates inside the track, snaps near the ends, ignores far and located photos', () => {
    const s = suggestCoordsFromTracks(base(), fcOf(track))
    expect(s.map((x) => x.mediaId)).toEqual(['m_mid', 'm_end'])
    expect(s[0]!.coords).toEqual([10.5, 50.5])
    expect(s[0]!.gapSeconds).toBe(0)
    expect(s[1]!.coords).toEqual([12, 52])
    expect(s[1]!.gapSeconds).toBe(300)
  })

  it('honours the gap limit and clock offset', () => {
    expect(
      suggestCoordsFromTracks(base(), fcOf(track), { maxGapSeconds: 60 }).map((x) => x.mediaId)
    ).toEqual(['m_mid'])
    const shifted = suggestCoordsFromTracks(base(), fcOf(track), { offsetMinutes: -5 })
    expect(shifted.find((x) => x.mediaId === 'm_mid')!.coords).toEqual([10, 50])
  })

  it('applies accepted suggestions as track-sourced coordinates, without overwriting', () => {
    const post = base()
    const s = suggestCoordsFromTracks(post, fcOf(track))
    applySuggestions(post, s)
    expect(post.media.m_mid).toMatchObject({ coords: [10.5, 50.5], coordsSource: 'track' })
    expect(post.media.m_has!.coords).toEqual([1, 1])
    expect(suggestCoordsFromTracks(post, fcOf(track)).map((x) => x.mediaId)).toEqual([])
  })
})

describe('projectToSvg', () => {
  it('fits lines and points into the box', () => {
    const fc = fcOf(
      line('f_a', [
        [0, 0],
        [10, 10]
      ]),
      addPointFeature()
    )
    const { layers } = projectToSvg(fc, 200, 100)
    expect(layers[0]!.kind).toBe('line')
    expect(layers[0]!.d).toMatch(/^M[\d. ]+L[\d. ]+$/)
    expect(layers[1]!.kind).toBe('point')
    for (const n of layers[0]!.d!.match(/[\d.]+/g)!.map(Number)) expect(n).toBeLessThanOrEqual(200)
    expect(projectToSvg(fcOf(), 10, 10).layers).toEqual([])
  })
})

// keep the demo fixture honest too: its geometry should merge, trim and project without throwing
describe('on the demo geometry', () => {
  it('handles real tracks', () => {
    const { geojson } = loadFixture()
    const ids = geojson.features.map((f) => f.id as string)
    const everest = geojson.features.find((f) => f.id === 'f_everest') as Feature<LineString>
    const before = everest.geometry.coordinates.length
    expect(simplifyLine(everest as LineFeature, 20).after).toBeLessThan(before)
    expect(projectToSvg(geojson, 400, 300).layers).toHaveLength(ids.length)
  })
})

describe('trip overview', () => {
  it('centres on the data with a zoom that scales with its size', () => {
    const small = suggestOverview(
      fcOf(
        line('f_a', [
          [18, 59],
          [18.1, 59.05]
        ])
      )
    )!
    expect(small.center).toEqual([18.05, 59.025])
    const big = suggestOverview(
      fcOf(
        line('f_b', [
          [0, 0],
          [40, 20]
        ])
      )
    )!
    expect(small.zoom).toBeGreaterThan(big.zoom)
    expect(big.zoom).toBeGreaterThanOrEqual(1)
    expect(suggestOverview(fcOf(addPointFeature()))!.zoom).toBe(12)
    expect(suggestOverview(fcOf())).toBeUndefined()
  })

  it('knows the untouched default', () => {
    expect(isDefaultOverview({ center: [0, 20], zoom: 3 })).toBe(true)
    expect(isDefaultOverview({ center: [0, 20], zoom: 4 })).toBe(false)
    expect(DEFAULT_OVERVIEW.zoom).toBe(3)
  })
})
