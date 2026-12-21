import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { patchAllTrips, serializeGeojson, toTripFiles } from '../src/core/transpile'
import { formatSource } from '../src/core/format'
import type { SgPost } from '../src/core/types'
import { loadFixture, root, semanticVue } from './helpers'

const demoDir = resolve(root, 'trips/demoTrip')
const allTripsSource = readFileSync(resolve(root, 'trips/allTrips.ts'), 'utf8')

async function transpileDemo(mutate?: (post: SgPost) => void) {
  const { post, geojson } = loadFixture()
  mutate?.(post)
  const result = await toTripFiles(post, geojson, { allTripsSource })
  return { ...result, post, geojson }
}

describe('toTripFiles on the demo trip', () => {
  it('produces the same post as the hand-written (TripDemotrip).vue', async () => {
    const { files, warnings } = await transpileDemo()
    expect(warnings).toEqual([])
    const generated = files.get('trips/demoTrip/(TripDemotrip).vue') as string
    const handWritten = readFileSync(resolve(demoDir, '(TripDemotrip).vue'), 'utf8')
    expect(semanticVue(generated)).toEqual(semanticVue(handWritten))
  })

  it('matches the golden .vue and .ts files', async () => {
    const { files } = await transpileDemo()
    await expect(files.get('trips/demoTrip/(TripDemotrip).vue')).toMatchFileSnapshot(
      './__golden__/(TripDemotrip).vue'
    )
    await expect(files.get('trips/demoTrip/demoTrip.ts')).toMatchFileSnapshot(
      './__golden__/demoTrip.ts'
    )
  })

  it('writes the same trip metadata as demoTrip.ts', async () => {
    const { files } = await transpileDemo()
    const ts = files.get('trips/demoTrip/demoTrip.ts') as string
    expect(ts).toContain("id: 'demoTrip'")
    expect(ts).toContain("name: 'An Example Trip'")
    expect(ts).toContain("date: '2025-01-01'")
    expect(ts).toContain("locationText: 'Stockholm, Sweden'")
    expect(ts).toContain('center: [18.068637908878713, 59.324562372407144]')
    expect(ts).toContain("import overviewGeo from './geometry.geojson?simplify'")
    expect(ts).toContain("import imgUrl from './images/20240922_172726-3.jpg?w=600&gallery'")
  })

  it('keeps feature ids and order in geometry.geojson', async () => {
    const { files, geojson } = await transpileDemo()
    const out = JSON.parse(files.get('trips/demoTrip/geometry.geojson') as string)
    expect(out).toEqual(geojson)
    expect(out.features.map((f: { id: string }) => f.id)).toEqual([
      'f_flight',
      'f_train',
      'f_everest'
    ])
  })

  it('turns feature ids into indexes only in the .vue', async () => {
    const { files } = await transpileDemo()
    const vue = files.get('trips/demoTrip/(TripDemotrip).vue') as string
    expect(vue).toContain(':fit-only-to-indexes="[1]"')
    expect(vue).toContain(':fit-only-to-indexes="[2]"')
    expect(vue).toContain('geom.value?.features[2]')
    expect(vue).not.toMatch(/f_(flight|train|everest)/)
  })

  it('follows reordered features', async () => {
    const { files } = await transpileDemo()
    const { post, geojson } = loadFixture()
    geojson.features.reverse()
    const r = await toTripFiles(post, geojson)
    const vue = r.files.get('trips/demoTrip/(TripDemotrip).vue') as string
    expect(vue).toContain(':fit-only-to-indexes="[1]"') // train: was 1, now 1 (middle)
    expect(vue).toContain('geom.value?.features[0]') // everest moved to the front
    expect(files).toBeDefined()
  })

  it('is stable: formatting the output again changes nothing', async () => {
    const { files } = await transpileDemo()
    const vue = files.get('trips/demoTrip/(TripDemotrip).vue') as string
    expect(await formatSource(vue, 'vue')).toBe(vue)
  })

  it('marks every block with its id and a hash', async () => {
    const { files, post } = await transpileDemo()
    const vue = files.get('trips/demoTrip/(TripDemotrip).vue') as string
    const markers = [...vue.matchAll(/<!-- sg:(b_\w+) #([0-9a-f]{6}) -->/g)].map((m) => m[1])
    expect(markers).toEqual(post.blocks.map((b) => b.id))
  })

  it('patches allTrips.ts idempotently', async () => {
    const { files } = await transpileDemo()
    const patched = files.get('trips/allTrips.ts') as string
    expect(patched.match(/demoTrip/g)?.length).toBe(4) // import name, path twice, array
    expect(await formatSource(patchAllTrips(patched, 'demoTrip'), 'typescript')).toBe(patched)
    const added = patchAllTrips(patched, 'otherTrip')
    expect(added).toContain("import { otherTrip } from './otherTrip/otherTrip'")
    expect(added).toMatch(/allTrips: Trip\[\] = \[demoTrip, otherTrip\]/)
  })

  it('creates allTrips.ts from nothing', () => {
    expect(patchAllTrips('', 'first')).toContain('allTrips: Trip[] = [first]')
  })
})

describe('blocks', () => {
  it('writes raw blocks verbatim with their imports and script lines', async () => {
    const { files, warnings } = await transpileDemo((post) => {
      post.blocks.push({
        id: 'b_raw001',
        type: 'raw',
        vue: '<SGTimeline><TLNote :span="2">Hi</TLNote></SGTimeline>',
        imports: ['SGTimeline', 'TLNote', 'Nope'],
        script: ['const answer = 42']
      })
    })
    const vue = files.get('trips/demoTrip/(TripDemotrip).vue') as string
    expect(vue).toContain("import SGTimeline from '@/components/timeline/SGTimeline.vue'")
    expect(vue).toContain('const answer = 42')
    expect(vue).toContain('<TLNote :span="2">Hi</TLNote>')
    expect(warnings).toEqual(['raw block b_raw001 imports unknown component Nope'])
  })

  it('does not lose unknown block types, and says so', async () => {
    const { files, warnings, post } = await transpileDemo((p) => {
      p.blocks.push({ id: 'b_futr01', type: 'hologram', data: 1 })
    })
    expect(warnings).toEqual([
      'Block b_futr01 has unsupported type "hologram" and was not exported'
    ])
    expect(files.get('trips/demoTrip/(TripDemotrip).vue')).toContain('b_futr01')
    expect(post.blocks.at(-1)).toEqual({ id: 'b_futr01', type: 'hologram', data: 1 })
  })

  it('gallery items: override caption, library caption, quotes survive', async () => {
    const { files } = await transpileDemo((post) => {
      post.media.m_20240906_112409!.caption = `It's "great"`
      post.blocks.push({
        id: 'b_gal002',
        type: 'gallery',
        items: [
          { media: 'm_20240906_104119', caption: 'Override', coords: [1, 2] },
          'm_20240906_112409'
        ]
      })
    })
    const vue = files.get('trips/demoTrip/(TripDemotrip).vue') as string
    const gen = semanticVue(vue).blocks.at(-1)!
    expect(gen).toContain("img:'20240906_104119.jpg'")
    expect(gen).toContain("caption:'Override'")
    expect(gen).toContain("caption:'It\\'s'great''") // semanticVue drops spaces and normalises quotes
  })

  it('does not put library coords on the map unless the gallery asks', async () => {
    const { files } = await transpileDemo((post) => {
      post.blocks.push({ id: 'b_gal003', type: 'gallery', items: ['m_20240906_104119'] })
    })
    const last = semanticVue(files.get('trips/demoTrip/(TripDemotrip).vue') as string).blocks.at(
      -1
    )!
    expect(last).not.toContain('coords:')
  })

  it('reveal variants and camera', async () => {
    const { files } = await transpileDemo((post) => {
      post.blocks.push(
        { id: 'b_cut002', type: 'mapCutout', fit: 'all', reveal: [0, 2] },
        {
          id: 'b_cut003',
          type: 'mapCutout',
          reveal: { order: 1, onlyCurrent: true },
          camera: { center: [1, 2], zoom: 5, pitch: 10, bearing: 20 }
        }
      )
    })
    const vue = files.get('trips/demoTrip/(TripDemotrip).vue') as string
    expect(vue).toContain(':reveal="[0, 2]"')
    expect(vue).toContain(':reveal="{ index: 1, onlyCurrent: true }"')
    expect(vue).toContain(':center="[1, 2]"')
  })

  it('mapOrbit can use a point feature', async () => {
    const { post, geojson } = loadFixture()
    geojson.features.push({
      type: 'Feature',
      id: 'f_camp01',
      properties: { name: 'Camp', icon: 'campsite' },
      geometry: { type: 'Point', coordinates: [10, 20] }
    })
    post.blocks.push({ id: 'b_orb002', type: 'mapOrbit', point: 'f_camp01', zoom: 14 })
    const r = await toTripFiles(post, geojson)
    expect(r.files.get('trips/demoTrip/(TripDemotrip).vue')).toContain(':center="[10, 20]"')
  })

  it('escapes the trip name in the header', async () => {
    const { files } = await transpileDemo((post) => {
      post.trip.name = 'Fish & Chips <3 {{x}}'
    })
    const vue = files.get('trips/demoTrip/(TripDemotrip).vue') as string
    expect(vue).toContain('Fish &amp; Chips &lt;3 &#123;&#123;x}}')
  })

  it('is deterministic', async () => {
    const a = await transpileDemo()
    const b = await transpileDemo()
    expect([...a.files]).toEqual([...b.files])
  })
})

describe('errors and warnings', () => {
  it('warns when reveal is used but some features have no order', async () => {
    const { post, geojson } = loadFixture()
    delete geojson.features[1]!.properties!.order
    const r = await toTripFiles(post, geojson)
    expect(r.warnings).toEqual([expect.stringContaining('f_train')])
  })

  it('fails clearly on a missing feature or media id', async () => {
    await expect(
      transpileDemo((p) =>
        p.blocks.push({ id: 'b_bad001', type: 'mapFollow', feature: 'f_nope01' })
      )
    ).rejects.toThrow('f_nope01')
    await expect(
      transpileDemo((p) => p.blocks.push({ id: 'b_bad002', type: 'photo', items: ['m_nope01'] }))
    ).rejects.toThrow('m_nope01')
  })

  it('refuses other versions and bad trip ids', async () => {
    const { post, geojson } = loadFixture()
    await expect(
      toTripFiles({ ...post, version: 2 } as unknown as SgPost, geojson)
    ).rejects.toThrow('Unsupported')
    post.trip.id = 'my-trip'
    await expect(toTripFiles(post, geojson)).rejects.toThrow('valid identifier')
  })

  it('warns about file name collisions across trips and within the post', async () => {
    const { post, geojson } = loadFixture()
    post.media.m_dup001 = { file: '20240906_112409.jpg', kind: 'image' }
    post.blocks.push({ id: 'b_gal004', type: 'gallery', items: ['m_dup001'] })
    const r = await toTripFiles(post, geojson, { existingFileNames: ['20240922_172726-3.jpg'] })
    expect(r.warnings).toEqual(
      expect.arrayContaining([
        expect.stringContaining('share the file name 20240906_112409.jpg'),
        'File name 20240922_172726-3.jpg is already used by another trip in this blog'
      ])
    )
  })

  it('writes media into images/ and videos/ when bytes are supplied', async () => {
    const { post, geojson } = loadFixture()
    post.media.m_vid001 = { file: 'o_clip.m4v', kind: 'video' }
    post.blocks.push({ id: 'b_gal005', type: 'gallery', items: ['m_vid001'] })
    const bytes = new Uint8Array([1, 2, 3])
    const r = await toTripFiles(post, geojson, { getMedia: async () => bytes })
    expect([...r.files.keys()]).toEqual(
      expect.arrayContaining([
        'trips/demoTrip/images/20240906_112409.jpg',
        'trips/demoTrip/images/20240922_172726-3.jpg',
        'trips/demoTrip/videos/o_clip.m4v'
      ])
    )
  })
})

describe('serializeGeojson', () => {
  it('is valid JSON with one feature per line', () => {
    const { geojson } = loadFixture()
    const text = serializeGeojson(geojson)
    expect(JSON.parse(text)).toEqual(geojson)
    expect(text.split('\n').length).toBe(geojson.features.length + 3)
  })
})

describe('embed helper', () => {
  it('cuts share links down to what SpotifyEmbed wants', async () => {
    const { normalizeSpotifyUrl } = await import('../src/core/embed')
    expect(
      normalizeSpotifyUrl('https://open.spotify.com/track/54h1RKrrFJDsNOfhwmqu9o?si=abc')
    ).toBe('track/54h1RKrrFJDsNOfhwmqu9o')
    expect(normalizeSpotifyUrl('https://open.spotify.com/intl-fr/album/1AbC')).toBe('album/1AbC')
    expect(normalizeSpotifyUrl('playlist/37i9')).toBe('playlist/37i9')
    expect(normalizeSpotifyUrl('https://example.com')).toBeUndefined()
  })

  it('warns that BandcampEmbed ignores its url', async () => {
    const { post, geojson } = loadFixture()
    post.blocks.push({ id: 'b_bc0001', type: 'embed', provider: 'bandcamp', url: 'x' })
    const r = await toTripFiles(post, geojson)
    expect(r.warnings).toEqual([expect.stringContaining('takes no props')])
  })
})
