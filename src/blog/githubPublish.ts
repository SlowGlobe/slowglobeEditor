import type { OutputFile } from '../core/types'
import { GithubError } from './github'
import type { GithubConnection } from './types'

type Fetch = typeof fetch

/** `pr`: new branch plus pull request. `branch`: new branch only. `direct`: straight onto the blog's branch. */
export type PublishMode = 'pr' | 'branch' | 'direct'

export interface PublishRequest {
  tripId: string
  tripName: string
  /** Everything to write, keyed by repo path. */
  files: Map<string, OutputFile>
  /** Paths to leave alone, e.g. photos already in the repo. */
  skip?: Set<string>
  mode: PublishMode
  /** Shown in the pull request body. */
  notes?: string[]
  isNewTrip: boolean
}

export interface PublishResult {
  mode: PublishMode
  branch: string
  commitSha: string
  commitUrl: string
  prUrl?: string
  written: string[]
}

async function toBase64(
  file: OutputFile
): Promise<{ content: string; encoding: 'base64' | 'utf-8' }> {
  if (typeof file === 'string') return { content: file, encoding: 'utf-8' }
  const bytes = file instanceof Uint8Array ? file : new Uint8Array(await file.arrayBuffer())
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return { content: btoa(binary), encoding: 'base64' }
}

/**
 * Commits a trip to a GitHub repo through the git data API, so every file lands in one commit.
 * The token needs Contents: read and write (and Pull requests: write to open a PR).
 */
export class GithubPublisher {
  constructor(
    private conn: Pick<GithubConnection, 'owner' | 'repo' | 'branch' | 'token'>,
    private fetchImpl: Fetch = (...a) => fetch(...a)
  ) {}

  private async api<T>(method: string, path: string, body?: unknown, allow404 = false) {
    const { owner, repo, token } = this.conn
    const res = await this.fetchImpl(`https://api.github.com/repos/${owner}/${repo}/${path}`, {
      method,
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: `Bearer ${token}`,
        'X-GitHub-Api-Version': '2022-11-28',
        ...(body !== undefined && { 'Content-Type': 'application/json' })
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    })
    if (allow404 && res.status === 404) return undefined
    if (!res.ok) {
      let detail = ''
      try {
        const body = (await res.json()) as {
          message?: string
          errors?: ({ message?: string; code?: string; field?: string } | string)[]
        }
        // 422 "Validation Failed" hides the real reason in errors[].
        const reasons = (body.errors ?? []).map((e) =>
          typeof e === 'string' ? e : (e.message ?? [e.field, e.code].filter(Boolean).join(' '))
        )
        detail = [body.message, ...reasons].filter(Boolean).join(': ')
      } catch {
        // no JSON body
      }
      const hint =
        res.status === 401 || res.status === 403 || res.status === 404
          ? ' (the token needs Contents: read and write on this repo, and Pull requests: write to open a PR)'
          : ''
      throw new GithubError(
        `GitHub ${res.status} on ${method} ${path}: ${detail}${hint}`,
        res.status
      )
    }
    return (await res.json()) as T
  }

  /** The open pull request from `branch`, if any. Matches on the branch name, not the owner prefix. */
  private async findOpenPr(branch: string): Promise<string | undefined> {
    const prs = await this.api<{ html_url: string; head: { ref: string } }[]>(
      'GET',
      `pulls?state=open&per_page=100&base=${encodeURIComponent(this.conn.branch)}`
    )
    return prs?.find((p) => p.head?.ref === branch)?.html_url
  }

  async publish(req: PublishRequest): Promise<PublishResult> {
    const { branch: base } = this.conn
    const written = [...req.files.keys()].filter((p) => !req.skip?.has(p))
    if (!written.length) throw new Error('Nothing to publish')

    const baseRef = await this.api<{ object: { sha: string } }>(
      'GET',
      `git/ref/heads/${encodeURIComponent(base)}`
    )
    const baseSha = baseRef!.object.sha
    const baseCommit = await this.api<{ tree: { sha: string } }>('GET', `git/commits/${baseSha}`)

    // Blobs first, a few at a time: photos are big and GitHub is slow to accept them in bulk.
    const entries: { path: string; mode: '100644'; type: 'blob'; sha: string }[] = []
    const queue = [...written]
    const worker = async () => {
      for (let path = queue.shift(); path; path = queue.shift()) {
        const blob = await this.api<{ sha: string }>(
          'POST',
          'git/blobs',
          await toBase64(req.files.get(path)!)
        )
        entries.push({ path, mode: '100644', type: 'blob', sha: blob!.sha })
      }
    }
    await Promise.all([worker(), worker(), worker(), worker()])
    entries.sort((a, b) => a.path.localeCompare(b.path))

    const tree = await this.api<{ sha: string }>('POST', 'git/trees', {
      base_tree: baseCommit!.tree.sha,
      tree: entries
    })
    // GitHub refuses a pull request whose branch has no changes, so say so instead.
    if (tree!.sha === baseCommit!.tree.sha)
      throw new Error(
        `The ${base} branch already contains exactly these files, so there is nothing to publish`
      )
    const verb = req.isNewTrip ? 'Add' : 'Update'
    const message = `${verb} trip ${req.tripId} from the Slow Globe editor`
    const commit = await this.api<{ sha: string; html_url: string }>('POST', 'git/commits', {
      message,
      tree: tree!.sha,
      parents: [baseSha]
    })

    const branch = req.mode === 'direct' ? base : `editor/${req.tripId}`
    if (req.mode === 'direct') {
      await this.api('PATCH', `git/refs/heads/${encodeURIComponent(base)}`, { sha: commit!.sha })
    } else {
      const existing = await this.api(
        'GET',
        `git/ref/heads/${encodeURIComponent(branch).replace('%2F', '/')}`,
        undefined,
        true
      )
      // The editor's own branch is replaced each time, so republishing never piles up commits.
      if (existing)
        await this.api('PATCH', `git/refs/heads/${branch}`, { sha: commit!.sha, force: true })
      else await this.api('POST', 'git/refs', { ref: `refs/heads/${branch}`, sha: commit!.sha })
    }

    const result: PublishResult = {
      mode: req.mode,
      branch,
      commitSha: commit!.sha,
      commitUrl: commit!.html_url,
      written
    }
    if (req.mode === 'pr') {
      const open = await this.findOpenPr(branch)
      if (open) result.prUrl = open
      else {
        const body = [
          `${verb === 'Add' ? 'New' : 'Updated'} trip **${req.tripName}** (\`${req.tripId}\`), ${written.length} files.`,
          ...(req.notes?.length
            ? ['', 'Notes from the export:', ...req.notes.map((n) => `- ${n}`)]
            : []),
          '',
          'Published from the Slow Globe editor.'
        ].join('\n')
        try {
          const pr = await this.api<{ html_url: string }>('POST', 'pulls', {
            title: `${verb} trip: ${req.tripName}`,
            head: branch,
            base,
            body
          })
          result.prUrl = pr!.html_url
        } catch (e) {
          // The lookup above can miss a PR (it was opened another way, or listing lagged); GitHub knows.
          const again =
            e instanceof GithubError && e.status === 422 ? await this.findOpenPr(branch) : undefined
          if (!again) throw e
          result.prUrl = again
        }
      }
    }
    return result
  }
}
