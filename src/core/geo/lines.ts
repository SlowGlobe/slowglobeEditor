import type { Feature, FeatureCollection, LineString, Position } from 'geojson'
import { length as turfLength } from '@turf/turf'
import type { SgFeatureMeta } from '../geometry'

export type TrackType = 'walk' | 'drive' | 'boat' | 'train' | 'bus' | 'flight'
export const TRACK_TYPES: TrackType[] = ['walk', 'drive', 'boat', 'train', 'bus', 'flight']

/** Marker icons the engine ships in engine/public/images. */
export const POINT_ICONS = [
  'campsite',
  'mountain',
  'picnic-site',
  'plane',
  'racetrack',
  'target',
  'circle',
  'diamond',
  'dot'
]

export type LineFeature = Feature<LineString>

export const isLine = (f: Feature): f is LineFeature => f.geometry?.type === 'LineString'

export function lineTimes(f: Feature): string[] | undefined {
  const times = (f.properties?.coordinateProperties as { times?: unknown } | undefined)?.times
  const coords = (f.geometry as LineString | undefined)?.coordinates
  return Array.isArray(times) &&
    coords &&
    times.length === coords.length &&
    times.every((t) => typeof t === 'string')
    ? (times as string[])
    : undefined
}

export function setLineTimes(f: Feature, times: string[] | undefined) {
  const props = (f.properties ??= {})
  const cp = (props.coordinateProperties ??= {}) as Record<string, unknown>
  if (times) cp.times = times
  else delete cp.times
  if (!Object.keys(cp).length) delete props.coordinateProperties
}

export function sgMeta(f: Feature): SgFeatureMeta {
  const props = (f.properties ??= {})
  return (props.sg ??= {}) as SgFeatureMeta
}

export interface LineStats {
  points: number
  km: number
  start?: string
  end?: string
}

export function lineStats(f: LineFeature): LineStats {
  const times = lineTimes(f)
  return {
    points: f.geometry.coordinates.length,
    km: f.geometry.coordinates.length > 1 ? turfLength(f, { units: 'kilometers' }) : 0,
    start: times?.[0],
    end: times?.at(-1)
  }
}

function withLine(f: LineFeature, coords: Position[], times?: string[]) {
  f.geometry = { type: 'LineString', coordinates: coords }
  setLineTimes(f, times)
}

/** Keep points [from, to] inclusive. */
export function trimLine(f: LineFeature, from: number, to: number) {
  const n = f.geometry.coordinates.length
  const a = Math.max(0, Math.min(from, to))
  const b = Math.min(n - 1, Math.max(from, to))
  if (b - a < 1) throw new Error('A track needs at least two points')
  const times = lineTimes(f)
  withLine(f, f.geometry.coordinates.slice(a, b + 1), times?.slice(a, b + 1))
}

/** Keep the points whose floating local time lies in [fromIso, toIso]. Needs a timed track. */
export function trimLineByTime(f: LineFeature, fromIso: string, toIso: string) {
  const times = lineTimes(f)
  if (!times) throw new Error('This track has no times')
  const from = Date.parse(fromIso)
  const to = Date.parse(toIso)
  const keep = times
    .map((t, i) => [Date.parse(t), i] as const)
    .filter(([t]) => t >= from && t <= to)
  if (keep.length < 2) throw new Error('Fewer than two points fall in that time range')
  trimLine(f, keep[0]![1], keep.at(-1)![1])
}

const M_PER_DEG = 111_320

/** Douglas-Peucker on a local flat projection; returns the indices to keep (always first and last). */
export function simplifyIndices(coords: Position[], toleranceMeters: number): number[] {
  const n = coords.length
  if (n <= 2 || toleranceMeters <= 0) return coords.map((_, i) => i)
  const lat0 = (coords[0]![1]! * Math.PI) / 180
  const xs = coords.map((c) => c[0]! * M_PER_DEG * Math.cos(lat0))
  const ys = coords.map((c) => c[1]! * M_PER_DEG)
  const keep = new Uint8Array(n)
  keep[0] = keep[n - 1] = 1
  const stack: [number, number][] = [[0, n - 1]]
  while (stack.length) {
    const [a, b] = stack.pop()!
    let worst = -1
    let worstD = 0
    const dx = xs[b]! - xs[a]!
    const dy = ys[b]! - ys[a]!
    const len2 = dx * dx + dy * dy
    for (let i = a + 1; i < b; i++) {
      const t = len2
        ? Math.max(0, Math.min(1, ((xs[i]! - xs[a]!) * dx + (ys[i]! - ys[a]!) * dy) / len2))
        : 0
      const d = Math.hypot(xs[i]! - (xs[a]! + t * dx), ys[i]! - (ys[a]! + t * dy))
      if (d > worstD) {
        worstD = d
        worst = i
      }
    }
    if (worst >= 0 && worstD > toleranceMeters) {
      keep[worst] = 1
      stack.push([a, worst], [worst, b])
    }
  }
  return [...keep].flatMap((k, i) => (k ? [i] : []))
}

/** Thin out a track in place, keeping times in step. Returns point counts for the preview. */
export function simplifyLine(f: LineFeature, toleranceMeters: number) {
  const before = f.geometry.coordinates.length
  const idx = simplifyIndices(f.geometry.coordinates, toleranceMeters)
  const times = lineTimes(f)
  withLine(
    f,
    idx.map((i) => f.geometry.coordinates[i]!),
    times && idx.map((i) => times[i]!)
  )
  return { before, after: idx.length }
}

/** How many points a tolerance would leave, without changing anything. */
export function previewSimplify(f: LineFeature, toleranceMeters: number) {
  return {
    before: f.geometry.coordinates.length,
    after: simplifyIndices(f.geometry.coordinates, toleranceMeters).length
  }
}

/**
 * Join tracks end to start into one LineString placed where the first one was. Properties come from
 * the first track; times are kept only if every part has them.
 */
export function mergeLines(fc: FeatureCollection, ids: string[]): LineFeature {
  if (ids.length < 2) throw new Error('Pick at least two tracks to merge')
  const parts = ids.map((id) => {
    const f = fc.features.find((x) => x.id === id)
    if (!f || !isLine(f)) throw new Error(`Feature ${id} is not a track`)
    return f
  })
  const first = parts[0]!
  const coords = parts.flatMap((p) => p.geometry.coordinates)
  const allTimed = parts.every((p) => lineTimes(p))
  const times = allTimed ? parts.flatMap((p) => lineTimes(p)!) : undefined
  const labels = parts
    .map((p) => sgMeta(p).label ?? (p.properties?.name as string | undefined))
    .filter(Boolean)

  fc.features = fc.features.filter((f) => f === first || !parts.includes(f as LineFeature))
  withLine(first, coords, times)
  if (labels.length) sgMeta(first).label = labels.join(' + ')
  return first
}
