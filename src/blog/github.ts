import type { BlogSource, GithubConnection } from './types'

type Fetch = typeof fetch

export class GithubError extends Error {
  constructor(
    message: string,
    public status: number
  ) {
    super(message)
    this.name = 'GithubError'
  }
}

/** Reads a blog repo through the GitHub REST API. Only needs a token with contents:read. */
export class GithubSource implements BlogSource {
  constructor(
    private conn: Pick<GithubConnection, 'owner' | 'repo' | 'branch' | 'token'>,
    private fetchImpl: Fetch = (...a) => fetch(...a)
  ) {}

  private async api(path: string, accept = 'application/vnd.github+json') {
    const { owner, repo, token } = this.conn
    const res = await this.fetchImpl(`https://api.github.com/repos/${owner}/${repo}/${path}`, {
      headers: {
        Accept: accept,
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28'
      }
    })
    if (!res.ok) {
      const hint =
        res.status === 401 || res.status === 403
          ? ' (check the token has contents access to this repo)'
          : ''
      throw new GithubError(`GitHub ${res.status} for ${path}${hint}`, res.status)
    }
    return res
  }

  async readText(path: string) {
    try {
      const res = await this.api(
        `contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(this.conn.branch)}`,
        'application/vnd.github.raw+json'
      )
      return await res.text()
    } catch (e) {
      if (e instanceof GithubError && e.status === 404) return undefined
      throw e
    }
  }

  async readBinary(path: string) {
    try {
      const res = await this.api(
        `contents/${path.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(this.conn.branch)}`,
        'application/vnd.github.raw+json'
      )
      return await res.blob()
    } catch (e) {
      if (e instanceof GithubError && e.status === 404) return undefined
      throw e
    }
  }

  async engineCommit() {
    try {
      const res = await this.api(`contents/engine?ref=${encodeURIComponent(this.conn.branch)}`)
      const body = (await res.json()) as { type?: string; sha?: string }
      return body.type === 'submodule' ? body.sha : undefined
    } catch (e) {
      if (e instanceof GithubError && e.status === 404) return undefined
      throw e
    }
  }

  async listPaths() {
    const res = await this.api(`git/trees/${encodeURIComponent(this.conn.branch)}?recursive=1`)
    const body = (await res.json()) as {
      truncated?: boolean
      tree: { path: string; type: string }[]
    }
    if (body.truncated) throw new GithubError('Repository tree is too large to list', 413)
    return body.tree.filter((t) => t.type === 'blob').map((t) => t.path)
  }
}
