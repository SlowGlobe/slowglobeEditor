import { describe, expect, it } from 'vitest'
import { GithubPublisher } from '../src/blog/githubPublish'

function fakeGithub(opts: { branchExists?: boolean; openPr?: boolean; status?: number } = {}) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const calls: { method: string; path: string; body?: any }[] = []
  const impl = (async (url: string, init: RequestInit) => {
    const path = url.replace('https://api.github.com/repos/me/blog/', '')
    const method = init.method ?? 'GET'
    const body = init.body ? JSON.parse(init.body as string) : undefined
    calls.push({ method, path, body })
    const json = (data: unknown, status = 200) =>
      ({ ok: status < 400, status, json: async () => data }) as Response
    if (opts.status) return json({ message: 'nope' }, opts.status)
    if (path === 'git/ref/heads/main') return json({ object: { sha: 'base1' } })
    if (path === 'git/commits/base1') return json({ tree: { sha: 'tree0' } })
    if (path === 'git/blobs') return json({ sha: `blob${calls.length}` })
    if (path === 'git/trees') return json({ sha: 'tree1' })
    if (path === 'git/commits') return json({ sha: 'commit1', html_url: 'https://x/commit1' })
    if (path.startsWith('git/ref/heads/editor/'))
      return opts.branchExists ? json({ object: { sha: 'old' } }) : json({}, 404)
    if (path.startsWith('git/refs')) return json({})
    if (path.startsWith('pulls?'))
      return json(opts.openPr ? [{ html_url: 'https://x/pr/1', head: { ref: 'editor/a' } }] : [])
    if (path === 'pulls') return json({ html_url: 'https://x/pr/2' })
    return json({}, 404)
  }) as unknown as typeof fetch
  return { calls, impl }
}

const conn = { owner: 'me', repo: 'blog', branch: 'main', token: 't' }
const files = new Map<string, string | Uint8Array>([
  ['trips/a/a.ts', 'export const a = 1'],
  ['trips/a/images/p.jpg', new Uint8Array([1, 2, 3])],
  ['trips/a/images/old.jpg', new Uint8Array([9])]
])
const req = {
  tripId: 'a',
  tripName: 'Trip A',
  files,
  skip: new Set(['trips/a/images/old.jpg']),
  isNewTrip: true
}

describe('GithubPublisher', () => {
  it('commits every file in one commit to a new branch and opens a PR', async () => {
    const { calls, impl } = fakeGithub()
    const r = await new GithubPublisher(conn, impl).publish({
      ...req,
      mode: 'pr',
      notes: ['careful']
    })
    expect(r).toMatchObject({ branch: 'editor/a', commitSha: 'commit1', prUrl: 'https://x/pr/2' })
    expect(r.written).toEqual(['trips/a/a.ts', 'trips/a/images/p.jpg'])
    const blobs = calls.filter((c) => c.path === 'git/blobs')
    expect(blobs.map((b) => b.body.encoding).sort()).toEqual(['base64', 'utf-8'])
    expect(blobs.find((b) => b.body.encoding === 'base64')!.body.content).toBe('AQID')
    expect(calls.find((c) => c.path === 'git/trees')!.body.base_tree).toBe('tree0')
    expect(calls.find((c) => c.path === 'git/commits')!.body.parents).toEqual(['base1'])
    expect(calls.find((c) => c.path === 'git/refs')!.body.ref).toBe('refs/heads/editor/a')
    expect(calls.find((c) => c.path === 'pulls')!.body.body).toContain('careful')
  })

  it('replaces its own branch and reuses an open PR when republishing', async () => {
    const { calls, impl } = fakeGithub({ branchExists: true, openPr: true })
    const r = await new GithubPublisher(conn, impl).publish({
      ...req,
      mode: 'pr',
      isNewTrip: false
    })
    expect(r.prUrl).toBe('https://x/pr/1')
    const patch = calls.find((c) => c.method === 'PATCH')!
    expect(patch.path).toBe('git/refs/heads/editor/a')
    expect(patch.body).toEqual({ sha: 'commit1', force: true })
    expect(calls.some((c) => c.path === 'pulls')).toBe(false)
    expect(calls.find((c) => c.path === 'git/commits')!.body.message).toMatch(/^Update trip a/)
  })

  it('direct mode moves the blog branch without force', async () => {
    const { calls, impl } = fakeGithub()
    const r = await new GithubPublisher(conn, impl).publish({ ...req, mode: 'direct' })
    expect(r.branch).toBe('main')
    expect(r.prUrl).toBeUndefined()
    expect(calls.find((c) => c.method === 'PATCH')).toMatchObject({
      path: 'git/refs/heads/main',
      body: { sha: 'commit1' }
    })
  })

  it('branch mode makes no PR', async () => {
    const { calls, impl } = fakeGithub()
    await new GithubPublisher(conn, impl).publish({ ...req, mode: 'branch' })
    expect(calls.some((c) => c.path.startsWith('pulls'))).toBe(false)
  })

  it('explains a token without write access', async () => {
    const { impl } = fakeGithub({ status: 403 })
    await expect(new GithubPublisher(conn, impl).publish({ ...req, mode: 'pr' })).rejects.toThrow(
      'read and write'
    )
  })
})

describe('GithubPublisher pull request race', () => {
  it('falls back to the existing PR when GitHub says one already exists', async () => {
    let listed = 0
    const base = fakeGithub()
    const impl = (async (url: string, init: RequestInit) => {
      if (url.includes('pulls?')) {
        // First lookup misses, the one after the 422 finds it.
        return {
          ok: true,
          status: 200,
          json: async () =>
            listed++ ? [{ html_url: 'https://x/pr/9', head: { ref: 'editor/a' } }] : []
        } as Response
      }
      if (url.endsWith('/pulls') && init.method === 'POST')
        return {
          ok: false,
          status: 422,
          json: async () => ({
            message: 'Validation Failed',
            errors: [{ message: 'A pull request already exists' }]
          })
        } as Response
      return base.impl(url, init)
    }) as unknown as typeof fetch
    const r = await new GithubPublisher(conn, impl).publish({ ...req, mode: 'pr' })
    expect(r.prUrl).toBe('https://x/pr/9')
  })
})
