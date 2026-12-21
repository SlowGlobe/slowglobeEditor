import { describe, expect, it } from 'vitest'
import { GithubError, GithubSource } from '../src/blog/github'
import { readBlogInfo, type BlogSource } from '../src/blog/types'
import { loadConnections, removeConnection, saveConnection } from '../src/blog/connections'

function fakeFetch(routes: Record<string, { status?: number; body: unknown }>) {
  const calls: { url: string; headers: Record<string, string> }[] = []
  const impl = (async (url: string, init: RequestInit) => {
    calls.push({ url, headers: init.headers as Record<string, string> })
    const hit = Object.entries(routes).find(([k]) => url.includes(k))
    const { status = 200, body } = hit?.[1] ?? { status: 404, body: {} }
    return {
      ok: status < 400,
      status,
      text: async () => String(body),
      json: async () => body
    } as Response
  }) as unknown as typeof fetch
  return { impl, calls }
}

const conn = { owner: 'me', repo: 'blog', branch: 'main', token: 'secret' }

describe('GithubSource', () => {
  it('reads raw files with the token and branch', async () => {
    const { impl, calls } = fakeFetch({ 'contents/trips/allTrips.ts': { body: 'export const x' } })
    const src = new GithubSource(conn, impl)
    expect(await src.readText('trips/allTrips.ts')).toBe('export const x')
    expect(calls[0]!.url).toBe(
      'https://api.github.com/repos/me/blog/contents/trips/allTrips.ts?ref=main'
    )
    expect(calls[0]!.headers.Authorization).toBe('Bearer secret')
    expect(calls[0]!.headers.Accept).toBe('application/vnd.github.raw+json')
  })

  it('returns undefined for missing files, throws a hint for bad tokens', async () => {
    expect(await new GithubSource(conn, fakeFetch({}).impl).readText('nope')).toBeUndefined()
    const bad = new GithubSource(conn, fakeFetch({ contents: { status: 401, body: {} } }).impl)
    await expect(bad.readText('x')).rejects.toBeInstanceOf(GithubError)
    await expect(bad.readText('x')).rejects.toThrow('check the token')
  })

  it('reads the engine submodule commit', async () => {
    const ok = fakeFetch({ 'contents/engine': { body: { type: 'submodule', sha: '4dd5939abc' } } })
    expect(await new GithubSource(conn, ok.impl).engineCommit()).toBe('4dd5939abc')
    const notSub = fakeFetch({ 'contents/engine': { body: { type: 'dir' } } })
    expect(await new GithubSource(conn, notSub.impl).engineCommit()).toBeUndefined()
  })

  it('lists blobs and refuses truncated trees', async () => {
    const ok = fakeFetch({
      'git/trees/main': {
        body: {
          tree: [
            { path: 'a', type: 'blob' },
            { path: 'trips', type: 'tree' }
          ]
        }
      }
    })
    expect(await new GithubSource(conn, ok.impl).listPaths()).toEqual(['a'])
    const big = fakeFetch({ 'git/trees/main': { body: { truncated: true, tree: [] } } })
    await expect(new GithubSource(conn, big.impl).listPaths()).rejects.toThrow('too large')
  })
})

describe('readBlogInfo', () => {
  it('collects trip ids, taken file names, allTrips and the engine commit', async () => {
    const source: BlogSource = {
      readText: async () => 'allTrips text',
      readBinary: async () => undefined,
      engineCommit: async () => 'abc1234',
      listPaths: async () => [
        'trips/allTrips.ts',
        'trips/demoTrip/demoTrip.ts',
        'trips/demoTrip/(TripDemotrip).vue',
        'trips/demoTrip/images/a.jpg',
        'trips/other/videos/o_b.m4v',
        'trips/other/images/source_files/skip.jpg',
        'src/main.ts'
      ]
    }
    expect(await readBlogInfo(source)).toEqual({
      allTripsSource: 'allTrips text',
      engineCommit: 'abc1234',
      existingFileNames: ['a.jpg', 'o_b.m4v'],
      existingTripIds: ['demoTrip', 'other'],
      importableTripIds: ['demoTrip']
    })
  })
})

describe('connections', () => {
  it('persists, replaces and removes by id', () => {
    const mem = new Map<string, string>()
    const storage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
      removeItem: (k: string) => void mem.delete(k)
    } as Storage
    saveConnection({ id: 'a', label: 'A', kind: 'standalone' }, storage)
    saveConnection({ id: 'a', label: 'A2', kind: 'standalone' }, storage)
    saveConnection({ id: 'b', label: 'B', kind: 'standalone' }, storage)
    expect(loadConnections(storage).map((c) => c.label)).toEqual(['A2', 'B'])
    removeConnection('a', storage)
    expect(loadConnections(storage).map((c) => c.id)).toEqual(['b'])
  })
})
