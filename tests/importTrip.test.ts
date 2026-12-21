import { describe, expect, it } from 'vitest'
import { readTrip } from '../src/blog/importTrip'
import type { BlogSource } from '../src/blog/types'
import { findConflicts, hashTracked, rememberHashes } from '../src/core/sync'
import { toTripFiles } from '../src/core/transpile'
import { loadFixture } from './helpers'

async function fakeBlog() {
  const { post, geojson } = loadFixture()
  const { files } = await toTripFiles(post, geojson, {
    getMedia: async () => new Uint8Array([1, 2, 3])
  })
  const text = new Map<string, string>()
  const paths: string[] = []
  for (const [p, f] of files) {
    paths.push(p)
    if (typeof f === 'string') text.set(p, f)
  }
  // A photo that only exists in another trip's folder still resolves by bare name.
  paths.push('trips/elsewhere/images/20240906_104119.jpg')
  const source: BlogSource = {
    readText: async (p) => text.get(p),
    readBinary: async (p) => (paths.includes(p) ? new Blob(['x']) : undefined),
    engineCommit: async () => 'abc',
    listPaths: async () => paths
  }
  return { source, text, paths, files }
}

describe('readTrip', () => {
  it('imports a trip from a blog source with photo locations and a sync baseline', async () => {
    const { source, text } = await fakeBlog()
    const r = await readTrip(source, 'demoTrip')
    expect(r.post.blocks.length).toBeGreaterThan(10)
    expect(r.mediaPaths.size).toBe(Object.keys(r.post.media).length)
    for (const p of r.mediaPaths.values()) expect(p).toMatch(/^trips\/.+\/images\//)
    expect(Object.keys(r.post.sync!.files)).toHaveLength(3)
    // Nothing changed in the blog yet, so exporting the draft raises no conflicts.
    const out = await toTripFiles(r.post, r.geojson)
    expect(findConflicts('demoTrip', out.files, text, r.post.sync!.files)).toEqual([])
  })

  it('reports hand edits made in the blog after the import', async () => {
    const { source, text } = await fakeBlog()
    const r = await readTrip(source, 'demoTrip')
    const vuePath = 'trips/demoTrip/(TripDemotrip).vue'
    text.set(vuePath, text.get(vuePath)!.replace('An Example Trip', 'Edited by hand'))
    const out = await toTripFiles(r.post, r.geojson)
    expect(findConflicts('demoTrip', out.files, text, r.post.sync!.files)).toEqual([
      { path: vuePath, reason: 'edited' }
    ])
  })

  it('flags files the draft never synced, but not ones identical to the export', async () => {
    const { source, text } = await fakeBlog()
    const r = await readTrip(source, 'demoTrip')
    const out = await toTripFiles(r.post, r.geojson)
    expect(findConflicts('demoTrip', out.files, text, undefined).map((c) => c.reason)).toEqual([])
    const tsPath = 'trips/demoTrip/demoTrip.ts'
    const edited = new Map(text).set(tsPath, text.get(tsPath)! + '// hand\n')
    expect(findConflicts('demoTrip', out.files, edited, undefined)).toEqual([
      { path: tsPath, reason: 'untracked' }
    ])
  })

  it('ignores line-ending differences', () => {
    const a = hashTracked('t', new Map([['trips/t/t.ts', 'a\nb\n']]))
    const b = hashTracked('t', new Map([['trips/t/t.ts', 'a\r\nb\r\n']]))
    expect(a).toEqual(b)
  })
})

describe('sync history', () => {
  it('accepts either the imported or the exported copy, and warns about anything else', async () => {
    const { source, text } = await fakeBlog()
    const r = await readTrip(source, 'demoTrip')
    const out = await toTripFiles(r.post, r.geojson)
    const vuePath = 'trips/demoTrip/(TripDemotrip).vue'
    // Exported but not yet copied into the blog: still the imported copy there, no conflict.
    r.post.sync!.files = rememberHashes(
      r.post.sync!.files,
      hashTracked('demoTrip', new Map([[vuePath, out.files.get(vuePath) as string]]))
    )
    expect(findConflicts('demoTrip', out.files, text, r.post.sync!.files)).toEqual([])
    // The exported copy was applied, then edited by hand.
    const applied = new Map(text).set(vuePath, (out.files.get(vuePath) as string) + '\n<!-- x -->')
    expect(findConflicts('demoTrip', out.files, applied, r.post.sync!.files)).toEqual([
      { path: vuePath, reason: 'edited' }
    ])
  })
})
