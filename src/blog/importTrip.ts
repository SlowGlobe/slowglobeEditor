import { fromTripFiles, ImportError, type ImportResult } from '../core/import/fromTrip'
import { hashTracked, rememberHashes, trackedPaths } from '../core/sync'
import type { MediaId } from '../core/types'
import type { BlogSource } from './types'

export interface TripImport extends ImportResult {
  /** Where each photo or video lives in the blog, for the caller to fetch. */
  mediaPaths: Map<MediaId, string>
}

/** Find a trip's `(Trip…).vue`: the name follows a rule, but a hand-made one is still found. */
export function findVuePath(paths: string[], tripId: string) {
  const re = new RegExp(`^trips/${tripId}/\\(Trip[^/]*\\)\\.vue$`)
  return paths.find((p) => re.test(p))
}

/**
 * Read one trip out of a blog and turn it into a draft. Photos are looked up by bare name, the way
 * the blog's build does: this trip's own folder first, then any other trip's.
 */
export async function readTrip(
  source: BlogSource,
  tripId: string,
  options: { paths?: string[]; engine?: string } = {}
): Promise<TripImport> {
  const paths = options.paths ?? (await source.listPaths())
  const vuePath = findVuePath(paths, tripId)
  if (!vuePath) throw new ImportError(`No (Trip…).vue found for ${tripId}`)
  const tsPath = `trips/${tripId}/${tripId}.ts`
  const geoPath = `trips/${tripId}/geometry.geojson`
  const [ts, vue, geojson] = await Promise.all([
    source.readText(tsPath),
    source.readText(vuePath),
    source.readText(geoPath)
  ])
  if (ts === undefined) throw new ImportError(`${tsPath} not found`)
  if (vue === undefined) throw new ImportError(`${vuePath} not found`)

  const own = `trips/${tripId}/`
  const byName = new Map<string, string>()
  for (const p of paths) {
    const m = /^trips\/[^/]+\/(?:images|videos)\/([^/]+)$/.exec(p)
    if (!m) continue
    const have = byName.get(m[1]!)
    if (!have || (!have.startsWith(own) && p.startsWith(own))) byName.set(m[1]!, p)
  }

  const result = fromTripFiles({
    tripId,
    ts,
    vue,
    geojson,
    engine: options.engine,
    availableFiles: byName.keys()
  })
  const mediaPaths = new Map<MediaId, string>()
  for (const [id, item] of Object.entries(result.post.media))
    mediaPaths.set(id, byName.get(item.file)!)

  // Remember what the blog held now, so a later export can tell if someone edited it meanwhile.
  const texts = new Map<string, string | undefined>([
    [tsPath, ts],
    [vuePath, vue],
    [geoPath, geojson]
  ])
  const tracked = hashTracked(tripId, texts)
  // The vue file may carry a non-standard name; track it under the name the exporter will write.
  const vueTracked = trackedPaths(tripId)[1]!
  if (vuePath !== vueTracked) {
    tracked[vueTracked] = hashTracked(tripId, new Map([[vueTracked, vue]]))[vueTracked]!
    result.warnings.push(
      `The post file is ${vuePath.split('/').pop()}; the editor will write it as ${vueTracked.split('/').pop()}`
    )
  }
  result.post.sync = { files: rememberHashes(undefined, tracked) }
  return { ...result, mediaPaths }
}
