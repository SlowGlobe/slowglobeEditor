import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { unzipSync, strFromU8 } from 'fflate'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LocalStore } from '../src/storage/LocalStore'
import { MemoryBlobStore } from '../src/storage/blobStore'
import { createAutosaver } from '../src/storage/autosave'
import { NotFoundError, RevisionConflictError } from '../src/storage/types'
import { zipTripFiles } from '../src/export/zip'
import { toTripFiles } from '../src/core/transpile'
import { loadFixture } from './helpers'

function makeStore(blogId = 'blogA', indexedDB = new IDBFactory()) {
  return new LocalStore({ blogId, blobs: new MemoryBlobStore(), indexedDB })
}

describe('LocalStore', () => {
  it('saves, lists and loads posts with a revision counter', async () => {
    const store = makeStore()
    const { post, geojson } = loadFixture()
    expect(await store.listPosts()).toEqual([])
    expect(await store.savePost('demoTrip', post, geojson)).toBe(1)
    expect(await store.savePost('demoTrip', post, geojson)).toBe(2)
    const loaded = await store.loadPost('demoTrip')
    expect(loaded.rev).toBe(2)
    expect(loaded.post).toEqual(post)
    expect(loaded.geojson).toEqual(geojson)
    const [summary] = await store.listPosts()
    expect(summary).toMatchObject({ id: 'demoTrip', name: 'An Example Trip', rev: 2 })
  })

  it('refuses to overwrite a newer revision', async () => {
    const store = makeStore()
    const { post, geojson } = loadFixture()
    await store.savePost('a', post, geojson)
    await store.savePost('a', post, geojson, 1)
    await expect(store.savePost('a', post, geojson, 1)).rejects.toBeInstanceOf(
      RevisionConflictError
    )
    expect((await store.loadPost('a')).rev).toBe(2)
  })

  it('keeps unknown blocks and properties intact', async () => {
    const store = makeStore()
    const { post, geojson } = loadFixture()
    post.blocks.push({ id: 'b_futr01', type: 'hologram', nested: { a: [1, 2] } })
    await store.savePost('a', post, geojson)
    expect((await store.loadPost('a')).post.blocks.at(-1)).toEqual({
      id: 'b_futr01',
      type: 'hologram',
      nested: { a: [1, 2] }
    })
  })

  it('keeps blogs apart', async () => {
    const idb = new IDBFactory()
    const a = makeStore('blogA', idb)
    const b = makeStore('blogB', idb)
    const { post, geojson } = loadFixture()
    await a.savePost('demoTrip', post, geojson)
    expect(await b.listPosts()).toEqual([])
  })

  it('throws NotFoundError and deletes', async () => {
    const store = makeStore()
    await expect(store.loadPost('nope')).rejects.toBeInstanceOf(NotFoundError)
    const { post, geojson } = loadFixture()
    await store.savePost('a', post, geojson)
    await store.deletePost('a')
    expect(await store.listPosts()).toEqual([])
  })

  it('stores media and falls back to the original when there is no thumbnail', async () => {
    const store = makeStore()
    const blob = new Blob(['hello'])
    await store.putMedia('m_one001', blob)
    expect(await (await store.getMedia('m_one001', 'thumb')).text()).toBe('hello')
    await store.deleteMedia('m_one001')
    await expect(store.getMedia('m_one001', 'original')).rejects.toBeInstanceOf(NotFoundError)
  })

  it('makes thumbnails when given a maker', async () => {
    const store = new LocalStore({
      blogId: 'x',
      blobs: new MemoryBlobStore(),
      indexedDB: new IDBFactory(),
      makeThumbnail: async () => new Blob(['small'])
    })
    await store.putMedia('m_one001', new Blob(['big']))
    expect(await (await store.getMedia('m_one001', 'thumb')).text()).toBe('small')
    expect(await (await store.getMedia('m_one001', 'original')).text()).toBe('big')
  })
})

describe('createAutosaver', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('debounces bursts into one save and flushes on demand', async () => {
    const save = vi.fn(async () => {})
    const saver = createAutosaver(save, 500)
    saver.schedule()
    saver.schedule()
    vi.advanceTimersByTime(300)
    saver.schedule()
    vi.advanceTimersByTime(499)
    expect(save).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(save).toHaveBeenCalledTimes(1)
    saver.schedule()
    await saver.flush()
    expect(save).toHaveBeenCalledTimes(2)
    await saver.flush()
    expect(save).toHaveBeenCalledTimes(2)
  })
})

describe('zipTripFiles', () => {
  it('keeps trips/ paths and round-trips text and binary files', async () => {
    const { post, geojson } = loadFixture()
    const { files } = await toTripFiles(post, geojson, {
      getMedia: async () => new Blob([new Uint8Array([0xff, 0xd8, 0xff])]),
      allTripsSource: ''
    })
    const unzipped = unzipSync(await zipTripFiles(files))
    expect(Object.keys(unzipped).sort()).toEqual([...files.keys()].sort())
    expect(strFromU8(unzipped['trips/demoTrip/demoTrip.ts']!)).toBe(
      files.get('trips/demoTrip/demoTrip.ts')
    )
    expect([...unzipped['trips/demoTrip/images/20240906_112409.jpg']!]).toEqual([0xff, 0xd8, 0xff])
  })
})
