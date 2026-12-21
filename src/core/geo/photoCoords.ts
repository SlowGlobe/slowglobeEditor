import type { FeatureCollection } from 'geojson'
import type { LngLat, MediaId, SgPost } from '../types'
import { isLine, lineTimes } from './lines'

export interface CoordSuggestion {
  mediaId: MediaId
  coords: LngLat
  featureId: string
  /** Seconds between the photo and the nearest track point (0 when inside the track's time range). */
  gapSeconds: number
}

export interface SuggestOptions {
  /** Photos outside a track's time range still match if within this many seconds of its ends. */
  maxGapSeconds?: number
  /** Shift photo times, for a camera clock that was wrong or on another zone. */
  offsetMinutes?: number
}

/**
 * Photo times (EXIF, local) and track times (the engine's floating local time) share one clock, so
 * they compare directly. Finds a position for photos that have none by interpolating along timed
 * tracks. Nothing is written; the caller decides which suggestions to accept.
 */
export function suggestCoordsFromTracks(
  post: SgPost,
  fc: FeatureCollection,
  { maxGapSeconds = 600, offsetMinutes = 0 }: SuggestOptions = {}
): CoordSuggestion[] {
  const tracks = fc.features.flatMap((f) => {
    const times = isLine(f) ? lineTimes(f) : undefined
    if (!isLine(f) || !times) return []
    return [
      { id: f.id as string, coords: f.geometry.coordinates, ms: times.map((t) => Date.parse(t)) }
    ]
  })
  const out: CoordSuggestion[] = []

  for (const [mediaId, m] of Object.entries(post.media)) {
    if (m.coords || !m.takenAt) continue
    const t = Date.parse(m.takenAt) + offsetMinutes * 60_000
    if (Number.isNaN(t)) continue

    let best: CoordSuggestion | undefined
    for (const tr of tracks) {
      if (tr.ms.length < 2 || tr.ms.some(Number.isNaN)) continue
      const first = tr.ms[0]!
      const last = tr.ms.at(-1)!
      const gap = t < first ? first - t : t > last ? t - last : 0
      if (gap / 1000 > maxGapSeconds) continue
      let coords: LngLat
      if (gap > 0) {
        const c = tr.coords[t < first ? 0 : tr.coords.length - 1]!
        coords = [c[0]!, c[1]!]
      } else {
        // binary search for the segment that contains t
        let lo = 0
        let hi = tr.ms.length - 1
        while (hi - lo > 1) {
          const mid = (lo + hi) >> 1
          if (tr.ms[mid]! <= t) lo = mid
          else hi = mid
        }
        const span = tr.ms[hi]! - tr.ms[lo]!
        const k = span > 0 ? (t - tr.ms[lo]!) / span : 0
        const a = tr.coords[lo]!
        const b = tr.coords[hi]!
        coords = [a[0]! + (b[0]! - a[0]!) * k, a[1]! + (b[1]! - a[1]!) * k]
      }
      if (!best || gap / 1000 < best.gapSeconds)
        best = { mediaId, coords, featureId: tr.id, gapSeconds: gap / 1000 }
    }
    if (best) out.push(best)
  }
  return out
}

/** Write accepted suggestions into the library, marked as track-derived. */
export function applySuggestions(post: SgPost, suggestions: CoordSuggestion[]) {
  for (const s of suggestions) {
    const m = post.media[s.mediaId]
    if (!m || m.coords) continue
    m.coords = s.coords
    m.coordsSource = 'track'
  }
}
