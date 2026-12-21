import { contentHash } from './hash'
import { postFileName, tripFolder } from './transpile'
import type { TripFiles } from './types'

/** The files whose contents the editor owns. Photos are skipped: they are only ever added. */
export function trackedPaths(tripId: string): string[] {
  const dir = tripFolder(tripId)
  return [`${dir}/${tripId}.ts`, `${dir}/${postFileName(tripId)}`, `${dir}/geometry.geojson`]
}

/** Hashes of the tracked text files, to remember what the blog held when the editor last synced. */
export function hashTracked(tripId: string, texts: Map<string, string | undefined>) {
  const out: Record<string, string> = {}
  for (const p of trackedPaths(tripId)) {
    const text = texts.get(p)
    if (text !== undefined) out[p] = contentHash(text)
  }
  return out
}

const KEEP = 4

/** Add the hashes of a fresh import or export to what the draft already remembers. */
export function rememberHashes(
  previous: Record<string, string[]> | undefined,
  latest: Record<string, string>
): Record<string, string[]> {
  const out: Record<string, string[]> = { ...previous }
  for (const [path, hash] of Object.entries(latest)) {
    const list = (out[path] ?? []).filter((h) => h !== hash)
    out[path] = [...list, hash].slice(-KEEP)
  }
  return out
}

export interface Conflict {
  path: string
  /** `edited`: changed in the blog since the last sync. `untracked`: there, but never synced by this draft. */
  reason: 'edited' | 'untracked'
}

/**
 * Which files would an export overwrite that hold changes the draft doesn't know about?
 * A file identical to what we're about to write is never a conflict.
 */
export function findConflicts(
  tripId: string,
  generated: TripFiles,
  remote: Map<string, string | undefined>,
  baseline: Record<string, string[]> | undefined
): Conflict[] {
  const out: Conflict[] = []
  for (const path of trackedPaths(tripId)) {
    const theirs = remote.get(path)
    const ours = generated.get(path)
    if (theirs === undefined || typeof ours !== 'string') continue
    const theirHash = contentHash(theirs)
    if (theirHash === contentHash(ours)) continue
    const known = baseline?.[path]
    if (!known?.length) out.push({ path, reason: 'untracked' })
    else if (!known.includes(theirHash)) out.push({ path, reason: 'edited' })
  }
  return out
}
