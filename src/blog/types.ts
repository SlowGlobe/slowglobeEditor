/** A SlowGlobe blog repo the editor is working against. Stored per device; tokens never leave it. */
export type BlogConnection = GithubConnection | FolderConnection | StandaloneConnection

interface ConnectionBase {
  /** Local id; namespaces drafts, settings and the Mapbox token. */
  id: string
  label: string
}
export interface GithubConnection extends ConnectionBase {
  kind: 'github'
  owner: string
  repo: string
  branch: string
  /** Fine-grained token with contents read (and later write) on this repo only. */
  token: string
}
export interface FolderConnection extends ConnectionBase {
  kind: 'folder'
  /** The directory handle itself lives in IndexedDB; this just flags the mode. */
  handleKey: string
}
/** No repo attached: drafts and zip export only. */
export interface StandaloneConnection extends ConnectionBase {
  kind: 'standalone'
}

/** Read-only view of a blog checkout, enough to export a trip into it correctly. */
export interface BlogSource {
  readText(path: string): Promise<string | undefined>
  readBinary(path: string): Promise<Blob | undefined>
  /** Commit of the blog's `engine` submodule. */
  engineCommit(): Promise<string | undefined>
  /** Every file path in the repo, `/`-separated, no leading slash. */
  listPaths(): Promise<string[]>
}

/** A source the editor can also write trip files into (a local checkout). */
export interface BlogWriter {
  writeFile(path: string, data: string | Uint8Array | Blob): Promise<void>
}
export const isWriter = (s: BlogSource): s is BlogSource & BlogWriter => 'writeFile' in s

export interface BlogInfo {
  allTripsSource?: string
  engineCommit?: string
  /** Bare image/video names already used by existing trips. */
  existingFileNames: string[]
  existingTripIds: string[]
  /** Trips whose .ts and .vue are both there, so the editor can open them. */
  importableTripIds: string[]
}

export async function readBlogInfo(source: BlogSource): Promise<BlogInfo> {
  const [allTripsSource, engineCommit, paths] = await Promise.all([
    source.readText('trips/allTrips.ts'),
    source.engineCommit(),
    source.listPaths()
  ])
  const names = new Set<string>()
  const ids = new Set<string>()
  const withTs = new Set<string>()
  const withVue = new Set<string>()
  for (const p of paths) {
    const m = /^trips\/([^/]+)\/(images|videos)\/([^/]+)$/.exec(p)
    if (m) {
      names.add(m[3]!)
      ids.add(m[1]!)
    }
    const t = /^trips\/([^/]+)\/\1\.ts$/.exec(p)
    if (t) {
      ids.add(t[1]!)
      withTs.add(t[1]!)
    }
    const v = /^trips\/([^/]+)\/\(Trip[^/]*\)\.vue$/.exec(p)
    if (v) withVue.add(v[1]!)
  }
  return {
    allTripsSource,
    engineCommit,
    existingFileNames: [...names],
    existingTripIds: [...ids],
    importableTripIds: [...withTs].filter((id) => withVue.has(id)).sort()
  }
}
