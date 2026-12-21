import { reactive, watch } from 'vue'
import type { MediaId } from '../core/types'
import { current, store } from './session'

export interface MediaUrls {
  thumb: string
  full: string
}

/** Object URLs for photos, loaded on first use and shared by the tray, galleries and preview. */
const urls = reactive<Record<MediaId, MediaUrls | 'loading' | 'missing'>>({})

export function mediaUrls(id: MediaId): MediaUrls | undefined {
  const entry = urls[id]
  if (entry === undefined) {
    urls[id] = 'loading'
    const s = store.value
    Promise.all([s.getMedia(id, 'thumb'), s.getMedia(id, 'original')])
      .then(([thumb, full]) => {
        urls[id] = { thumb: URL.createObjectURL(thumb), full: URL.createObjectURL(full) }
      })
      .catch(() => {
        urls[id] = 'missing'
      })
    return undefined
  }
  return typeof entry === 'string' ? undefined : entry
}

export function forgetMediaUrls(id: MediaId) {
  const entry = urls[id]
  if (entry && typeof entry !== 'string') {
    URL.revokeObjectURL(entry.thumb)
    URL.revokeObjectURL(entry.full)
  }
  delete urls[id]
}

export function resetMediaUrls() {
  for (const id of Object.keys(urls)) forgetMediaUrls(id)
}

export function isMediaMissing(id: MediaId) {
  return urls[id] === 'missing'
}

// Different post or blog: drop everything so ids from the old one can't leak.
watch(() => current.post?.trip.id, resetMediaUrls)
