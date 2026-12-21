import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { toTripFiles } from '../src/core/transpile'
import { fromTripFiles, ImportError, isEditableTextHtml } from '../src/core/import/fromTrip'
import { parseLiteral, tryParseLiteral } from '../src/core/import/parseLiteral'
import type { MapFollowBlock, RawBlock, SgPost, TextBlock } from '../src/core/types'
import { loadFixture, root, semanticVue } from './helpers'

const demoDir = resolve(root, 'trips/demoTrip')
const read = (p: string) => readFileSync(resolve(demoDir, p), 'utf8')

async function exportDemo() {
  const { post, geojson } = loadFixture()
  const { files } = await toTripFiles(post, geojson)
  return {
    post,
    geojson,
    ts: files.get('trips/demoTrip/demoTrip.ts') as string,
    vue: files.get('trips/demoTrip/(TripDemotrip).vue') as string,
    geo: files.get('trips/demoTrip/geometry.geojson') as string
  }
}

describe('parseLiteral', () => {
  it('reads plain JS literals', () => {
    expect(parseLiteral(`[1, -2.5, 'a\\'b', "c", true, null,]`)).toEqual([
      1,
      -2.5,
      "a'b",
      'c',
      true,
      null
    ])
    expect(parseLiteral(`{ a: 1, 'b-c': [2], d: { e: false } } // note`)).toEqual({
      a: 1,
      'b-c': [2],
      d: { e: false }
    })
  })
  it('refuses anything that would need evaluating', () => {
    expect(tryParseLiteral('foo')).toBeUndefined()
    expect(tryParseLiteral('1 + 2')).toBeUndefined()
    expect(tryParseLiteral('`a${b}`')).toBeUndefined()
    expect(tryParseLiteral('fn()')).toBeUndefined()
  })
  it('can return identifiers', () => {
    expect(parseLiteral('{ headerImage: imgUrl }', { identifiers: true })).toEqual({
      headerImage: { ident: 'imgUrl' }
    })
  })
})

describe('isEditableTextHtml', () => {
  it('accepts what the text editor produces', () => {
    expect(
      isEditableTextHtml(
        '<p>Hi <em>there</em> <a href="https://x.org">x</a></p><ul><li>a</li></ul>'
      )
    ).toBe(true)
  })
  it('rejects markup the editor would change', () => {
    expect(isEditableTextHtml('<p class="big">Hi</p>')).toBe(false)
    expect(isEditableTextHtml('<p>Hi</p><h2>No</h2>')).toBe(false)
    expect(isEditableTextHtml('Just text')).toBe(false)
    expect(isEditableTextHtml('<p>{{ now }}</p>')).toBe(false)
    expect(isEditableTextHtml('<p>a</p>between<p>b</p>')).toBe(false)
  })
})

describe('fromTripFiles round trip on the demo trip', () => {
  it('recovers the draft the editor exported, ids included', async () => {
    const { post, geojson, ts, vue, geo } = await exportDemo()
    const imported = fromTripFiles({ tripId: 'demoTrip', ts, vue, geojson: geo })
    expect(imported.warnings).toEqual([])
    const { headerImage: wantHeader, ...wantTrip } = post.trip
    const { headerImage: gotHeader, ...gotTrip } = imported.post.trip
    expect(gotTrip).toEqual(wantTrip)
    expect(imported.post.media[gotHeader!]!.file).toBe(post.media[wantHeader!]!.file)
    expect(imported.post.blocks.map((b) => [b.id, b.type])).toEqual(
      post.blocks.map((b) => [b.id, b.type])
    )
    // Feature ids are regenerated, but the blocks that point at features must still hit the same ones.
    expect(imported.geojson.features.length).toBe(geojson.features.length)
    const cutout = imported.post.blocks.find((b) => b.id === 'b_ma06') as {
      fit: { features: string[] }
    }
    expect(cutout.fit).toEqual({
      features: [imported.geojson.features[1]!.id as string]
    })
    const follow = imported.post.blocks.find((b) => b.type === 'mapFollow') as MapFollowBlock
    expect(follow.feature).toBe(imported.geojson.features[2]!.id)
  })

  it('exports the imported draft to the same post', async () => {
    const { ts, vue, geo } = await exportDemo()
    const imported = fromTripFiles({ tripId: 'demoTrip', ts, vue, geojson: geo })
    const again = await toTripFiles(imported.post, imported.geojson)
    expect(semanticVue(again.files.get('trips/demoTrip/(TripDemotrip).vue') as string)).toEqual(
      semanticVue(vue)
    )
    const tsAgain = again.files.get('trips/demoTrip/demoTrip.ts') as string
    expect(tsAgain).toBe(ts)
  })

  it('imports the hand-written demo trip without losing anything', async () => {
    const handVue = read('(TripDemotrip).vue')
    const imported = fromTripFiles({
      tripId: 'demoTrip',
      ts: read('demoTrip.ts'),
      vue: handVue,
      geojson: read('geometry.geojson')
    })
    expect(imported.post.blocks.every((b) => b.type !== 'raw')).toBe(true)
    const again = await toTripFiles(imported.post, imported.geojson)
    expect(semanticVue(again.files.get('trips/demoTrip/(TripDemotrip).vue') as string)).toEqual(
      semanticVue(handVue)
    )
  })

  it('drops images that are not in the blog and says so', async () => {
    const { ts, vue, geo } = await exportDemo()
    const imported = fromTripFiles({
      tripId: 'demoTrip',
      ts,
      vue,
      geojson: geo,
      availableFiles: ['20240906_112409.jpg', '20240922_172726-3.jpg']
    })
    const gallery = imported.post.blocks.find((b) => b.type === 'gallery') as { items: unknown[] }
    expect(gallery.items).toHaveLength(1)
    expect(imported.warnings.join()).toContain('20240906_104119.jpg')
  })
})

const TS = `import type { Trip } from '@/functions/trips'
import imgUrl from './images/cover.jpg?w=600&gallery'
export const trip1: Trip = {
  id: 'trip1',
  name: "Hand written",
  headerImage: imgUrl,
  date: '2025-03-7',
  locationText: 'Somewhere',
  extra: 1,
  geography: { overview: { center: [10, 20], zoom: 4 } }
}
`

function vueWith(body: string, script = '') {
  return `<script setup lang="ts">
import DetailView from '@/components/DetailView.vue'
import SGText from '@/components/SGText.vue'
${script}
</script>
<template>
  <DetailView>
${body}
  </DetailView>
</template>
`
}

describe('fromTripFiles on hand-written posts', () => {
  const imp = (
    body: string,
    script = '',
    extra: Partial<Parameters<typeof fromTripFiles>[0]> = {}
  ) => fromTripFiles({ tripId: 'trip1', ts: TS, vue: vueWith(body, script), ...extra })

  it('reads trip metadata, fixes the date and flags unmanaged fields', () => {
    const r = imp('<SGText><p>Hi</p></SGText>')
    expect(r.post.trip).toMatchObject({
      id: 'trip1',
      name: 'Hand written',
      date: '2025-03-07',
      overview: { center: [10, 20], zoom: 4 }
    })
    expect(r.post.media[r.post.trip.headerImage!]!.file).toBe('cover.jpg')
    expect(r.warnings.join('\n')).toMatch(/2025-03-7/)
    expect(r.warnings.join('\n')).toMatch(/extra/)
  })

  it('keeps anything it cannot model as raw blocks, with their components', () => {
    const r = imp(
      `<SGText class="big"><p>Styled</p></SGText>
       <SGTimeline class="wide"><TLNote :span="2" date="1 May">Hello</TLNote></SGTimeline>
       <!-- a plain comment -->
       <div v-if="true">custom</div>`,
      `import SGTimeline from '@/components/timeline/SGTimeline.vue'
import TLNote from '@/components/timeline/TLNote.vue'`
    )
    expect(r.post.blocks.map((b) => b.type)).toEqual(['raw', 'raw', 'raw', 'raw'])
    const tl = r.post.blocks[1] as RawBlock
    expect(tl.imports).toEqual(['SGTimeline', 'TLNote'])
    expect(tl.vue).toContain('<TLNote :span="2" date="1 May">Hello</TLNote>')
  })

  it('treats static and bound attributes alike', () => {
    const r = imp(
      `<SGMapOrbit :center="[1, 2]" zoom="12" />
       <SGMapOrbit :center="[1, 2]" :zoom="12" hide-marker satellite />`
    )
    // A static zoom="12" is a string, which the engine prop (number) would not take: stays raw.
    expect(r.post.blocks[0]!.type).toBe('raw')
    expect(r.post.blocks[1]).toMatchObject({
      type: 'mapOrbit',
      center: [1, 2],
      zoom: 12,
      hideMarker: true,
      satellite: true
    })
  })

  it('maps reveal and camera options on a cutout', () => {
    const geojson = JSON.stringify({
      type: 'FeatureCollection',
      features: [0, 1].map((n) => ({
        type: 'Feature',
        properties: { order: n },
        geometry: { type: 'Point', coordinates: [n, n] }
      }))
    })
    const r = imp(
      `<SGMapCutout :fit-bounds-geometry="geom" :fit-only-to-indexes="[1]" :reveal="{ index: 2, onlyCurrent: true }" :center="[3, 4]" :zoom="5" />
       <SGMapCutout :fit-bounds-geometry="geom" :fit-only-to-indexes="[9]" />`,
      '',
      { geojson }
    )
    expect(r.post.blocks[0]).toMatchObject({
      type: 'mapCutout',
      fit: { features: [r.geojson.features[1]!.id] },
      reveal: { order: 2, onlyCurrent: true },
      camera: { center: [3, 4], zoom: 5 }
    })
    // Index 9 does not exist, so it can't be a feature reference.
    expect(r.post.blocks[1]!.type).toBe('raw')
  })

  it('keeps unrelated script code and unresolved follow consts', async () => {
    const geojson = JSON.stringify({
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: {},
          geometry: {
            type: 'LineString',
            coordinates: [
              [0, 0],
              [1, 1]
            ]
          }
        }
      ]
    })
    const r = imp(
      `<SGMapFollow :geometry="walk" :follow="true" />
       <SGMapFollow :geometry="other" />`,
      `import { ref } from 'vue'
const walk = geom.value?.features[0] as Feature<LineString>
const count = ref(1)`,
      { geojson }
    )
    const follow = r.post.blocks[0] as MapFollowBlock
    expect(follow.feature).toBe(r.geojson.features[0]!.id)
    // `other` has no const, so that block is raw; the extra code rides along on a raw block.
    expect(r.post.blocks[1]!.type).toBe('raw')
    const script = (r.post.blocks[1] as RawBlock).script!.join('\n')
    expect(script).toContain("import { ref } from 'vue'")
    expect(script).toContain('const count = ref(1)')
    const out = await toTripFiles(r.post, r.geojson)
    const vue = out.files.get('trips/trip1/(TripTrip1).vue') as string
    expect(vue).toContain('const count = ref(1)')
    expect(vue).toContain("import { ref } from 'vue'")
  })

  it('reads text, galleries and captions', () => {
    const r = imp(
      `<SGText>
        <p>
          One <em>two</em>
          three
        </p>
        <p>Four</p>
      </SGText>
      <SGGallery :list="['a.jpg', { img: 'b.jpg', caption: 'Hi', coords: [1, 2] }]" add-photos-to-map />`
    )
    expect((r.post.blocks[0] as TextBlock).html).toBe('<p>One <em>two</em> three</p><p>Four</p>')
    const g = r.post.blocks[1] as { items: unknown[]; addPhotosToMap: boolean }
    expect(g.addPhotosToMap).toBe(true)
    expect(g.items[1]).toMatchObject({ caption: 'Hi', coords: [1, 2] })
    expect(Object.values(r.post.media).map((m) => m.file)).toContain('b.jpg')
  })

  it('reports posts that are not editable at all', () => {
    expect(() =>
      fromTripFiles({
        tripId: 'trip1',
        ts: TS,
        vue: '<template><div>no detail view</div></template>'
      })
    ).toThrow(ImportError)
    expect(() => fromTripFiles({ tripId: 'other', ts: TS, vue: vueWith('') })).toThrow(ImportError)
  })

  it('produces a valid draft', () => {
    const r: { post: SgPost } = imp('<SGText><p>x</p></SGText>')
    expect(r.post.format).toBe('sgpost')
  })
})

describe('timeline blocks', () => {
  async function withTimeline() {
    const { post, geojson } = loadFixture()
    const [a, b] = Object.keys(post.media)
    post.blocks.push({
      id: 'b_tl01',
      type: 'timeline',
      items: [
        {
          kind: 'photo',
          media: a!,
          span: 3,
          aspect: 'landscape',
          caption: 'A "quoted" view',
          attachment: 'taped'
        },
        { kind: 'pin', media: b!, span: 2, aspect: 'portrait', coords: [1.5, 2.5] },
        { kind: 'note', text: 'Rain <again> & more', span: 2, date: '1 May' },
        { kind: 'map', span: 4, fit: 'all', satellite: true }
      ]
    })
    const { files, warnings } = await toTripFiles(post, geojson)
    return {
      post,
      geojson,
      warnings,
      ts: files.get('trips/demoTrip/demoTrip.ts') as string,
      vue: files.get('trips/demoTrip/(TripDemotrip).vue') as string,
      geo: files.get('trips/demoTrip/geometry.geojson') as string
    }
  }

  it('exports SGTimeline with its children and imports them back', async () => {
    const { post, ts, vue, geo, warnings } = await withTimeline()
    expect(warnings).toEqual([])
    expect(vue).toContain('<SGTimeline>')
    expect(vue).toContain('import TLMapWindow from')
    const r = fromTripFiles({ tripId: 'demoTrip', ts, vue, geojson: geo })
    const block = r.post.blocks.find((x) => x.id === 'b_tl01') as {
      type: string
      items: { kind: string; media?: string; text?: string }[]
    }
    expect(block.type).toBe('timeline')
    expect(block.items.map((i) => i.kind)).toEqual(['photo', 'pin', 'note', 'map'])
    expect(r.post.media[block.items[0]!.media!]!.file).toBe(
      post.media[(post.blocks.at(-1) as unknown as { items: { media: string }[] }).items[0]!.media]!
        .file
    )
    expect(block.items[2]).toMatchObject({ text: 'Rain <again> & more', date: '1 May', span: 2 })
    expect(block.items[3]).toMatchObject({ fit: 'all', satellite: true, span: 4 })
    expect(r.warnings).toEqual([])
  })

  it('keeps a timeline with something unusual as raw, with its imports', () => {
    const vue = vueWith(
      `<SGTimeline><TLNote :span="2">Hi <b>there</b></TLNote></SGTimeline>`,
      `import SGTimeline from '@/components/timeline/SGTimeline.vue'
import TLNote from '@/components/timeline/TLNote.vue'`
    )
    const r = fromTripFiles({ tripId: 'trip1', ts: TS, vue })
    expect(r.post.blocks[0]).toMatchObject({ type: 'raw', imports: ['SGTimeline', 'TLNote'] })
  })
})
