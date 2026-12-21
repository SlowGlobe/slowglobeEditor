import exifr from 'exifr'
import { newMediaId } from './ids'
import type { LngLat, MediaId, MediaItem, SgPost, TimelineAspect } from './types'

/** What shape a photo is, from its pixel size, so a timeline lays it out sensibly. */
export function aspectFor(m: Pick<MediaItem, 'width' | 'height'> | undefined): TimelineAspect {
  if (!m?.width || !m.height) return 'landscape'
  const r = m.width / m.height
  return r > 2.2 ? 'pano' : r > 1.15 ? 'landscape' : r < 0.87 ? 'portrait' : 'square'
}

export interface PhotoMeta {
  takenAt?: string
  coords?: LngLat
}

/** "2024:09:06 10:41:19" -> "2024-09-06T10:41:19" (local camera time, no zone). */
export function parseExifDate(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined
  const m = /^(\d{4})[:-](\d{2})[:-](\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(raw.trim())
  if (!m || m[1] === '0000') return undefined
  return `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`
}

/** Capture time and GPS from EXIF. Never throws: photos without EXIF just have no metadata. */
export async function readPhotoMeta(file: Blob | ArrayBuffer | Uint8Array): Promise<PhotoMeta> {
  const meta: PhotoMeta = {}
  try {
    const tags = await exifr.parse(file, {
      pick: ['DateTimeOriginal', 'CreateDate'],
      reviveValues: false
    })
    meta.takenAt = parseExifDate(tags?.DateTimeOriginal ?? tags?.CreateDate)
  } catch {
    // not a JPEG/HEIC with EXIF
  }
  try {
    const gps = await exifr.gps(file)
    if (gps && Number.isFinite(gps.longitude) && Number.isFinite(gps.latitude))
      meta.coords = [gps.longitude, gps.latitude]
  } catch {
    // no GPS block
  }
  return meta
}

export function isVideoName(name: string) {
  return /\.(m4v|mp4|mov|webm)$/i.test(name)
}

/** `a.jpg` -> `a-2.jpg` until it no longer collides. */
export function uniqueFileName(name: string, taken: Set<string>): string {
  if (!taken.has(name)) return name
  const dot = name.lastIndexOf('.')
  const base = dot > 0 ? name.slice(0, dot) : name
  const ext = dot > 0 ? name.slice(dot) : ''
  for (let n = 2; ; n++) if (!taken.has(`${base}-${n}${ext}`)) return `${base}-${n}${ext}`
}

export interface NewMedia {
  id: MediaId
  item: MediaItem
}

/** Build a library entry for a picked file. The caller stores the bytes under `id`. */
export function makeMediaItem(post: SgPost, fileName: string, meta: PhotoMeta): NewMedia {
  const taken = new Set(Object.values(post.media).map((m) => m.file))
  const item: MediaItem = {
    file: uniqueFileName(fileName.replace(/[\\/]/g, '_'), taken),
    kind: isVideoName(fileName) ? 'video' : 'image'
  }
  if (meta.takenAt) item.takenAt = meta.takenAt
  if (meta.coords) {
    item.coords = meta.coords
    item.coordsSource = 'exif'
  }
  return { id: newMediaId(), item }
}

export type SortMode = 'time' | 'name'

/** Capture time first, file name as tie-break and as the fallback for photos without EXIF. */
export function sortMediaIds(
  media: Record<MediaId, MediaItem>,
  ids: MediaId[],
  mode: SortMode = 'time'
) {
  const byName = (a: MediaId, b: MediaId) =>
    media[a]!.file.localeCompare(media[b]!.file, undefined, { numeric: true })
  return [...ids].sort((a, b) => {
    if (mode === 'time') {
      const ta = media[a]!.takenAt
      const tb = media[b]!.takenAt
      if (ta && tb && ta !== tb) return ta < tb ? -1 : 1
      if (ta && !tb) return -1
      if (!ta && tb) return 1
    }
    return byName(a, b)
  })
}
