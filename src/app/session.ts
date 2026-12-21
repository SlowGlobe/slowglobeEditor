import { computed, reactive, ref, shallowRef, watch } from 'vue'
import type { FeatureCollection } from 'geojson'
import { LocalStore } from '../storage/LocalStore'
import { OpfsBlobStore, MemoryBlobStore } from '../storage/blobStore'
import { createAutosaver } from '../storage/autosave'
import type { DraftStore, PostSummary } from '../storage/types'
import {
  getActiveConnectionId,
  loadConnections,
  removeConnection,
  saveConnection,
  setActiveConnectionId,
  STANDALONE
} from '../blog/connections'
import { readBlogInfo, type BlogConnection, type BlogInfo, type BlogSource } from '../blog/types'
import { GithubSource } from '../blog/github'
import { toTripFiles } from '../core/transpile'
import { zipTripFiles } from '../export/zip'
import type { SgPost } from '../core/types'
import { newPost } from './blocks'
import { imageSize, makeThumbnail } from './images'
import { makeMediaItem, readPhotoMeta } from '../core/media'
import { removeMedia } from '../core/gallery'

export const connections = ref<BlogConnection[]>([STANDALONE, ...loadConnections()])
export const connection = shallowRef<BlogConnection>(
  connections.value.find((c) => c.id === getActiveConnectionId()) ?? STANDALONE
)
export const store = shallowRef<DraftStore>(makeStore(connection.value))
export const posts = ref<PostSummary[]>([])
export const blogInfo = ref<BlogInfo>()
export const blogError = ref<string>()

export const current = reactive<{
  post?: SgPost
  geojson: FeatureCollection
  rev: number
}>({ geojson: { type: 'FeatureCollection', features: [] }, rev: 0 })

export const saving = ref(false)

function makeStore(conn: BlogConnection): DraftStore {
  const blobs =
    typeof navigator !== 'undefined' && 'getDirectory' in (navigator.storage ?? {})
      ? new OpfsBlobStore(`sgeditor-${conn.id}`)
      : new MemoryBlobStore()
  return new LocalStore({ blogId: conn.id, blobs, makeThumbnail })
}

function sourceFor(conn: BlogConnection): BlogSource | undefined {
  if (conn.kind === 'github') return new GithubSource(conn)
  return undefined
}

export async function refreshPosts() {
  posts.value = await store.value.listPosts()
}

export async function refreshBlogInfo() {
  blogInfo.value = undefined
  blogError.value = undefined
  const source = sourceFor(connection.value)
  if (!source) return
  try {
    blogInfo.value = await readBlogInfo(source)
  } catch (e) {
    blogError.value = (e as Error).message
  }
}

const autosaver = createAutosaver(async () => {
  if (!current.post) return
  saving.value = true
  try {
    current.rev = await store.value.savePost(current.post.trip.id, current.post, current.geojson)
    await refreshPosts()
  } finally {
    saving.value = false
  }
})

watch(
  () => [current.post, current.geojson],
  () => {
    if (current.post) autosaver.schedule()
  },
  { deep: true }
)

export async function switchConnection(id: string) {
  await closePost()
  connection.value = connections.value.find((c) => c.id === id) ?? STANDALONE
  setActiveConnectionId(connection.value.id)
  store.value = makeStore(connection.value)
  await Promise.all([refreshPosts(), refreshBlogInfo()])
}

export async function addConnection(conn: BlogConnection) {
  saveConnection(conn)
  connections.value = [STANDALONE, ...loadConnections()]
  await switchConnection(conn.id)
}

export async function deleteConnection(id: string) {
  removeConnection(id)
  connections.value = [STANDALONE, ...loadConnections()]
  if (connection.value.id === id) await switchConnection(STANDALONE.id)
}

export async function openPost(id: string) {
  await closePost()
  const loaded = await store.value.loadPost(id)
  current.geojson = loaded.geojson
  current.rev = loaded.rev
  current.post = loaded.post
}

export async function createPost(id: string, name: string) {
  await closePost()
  current.geojson = { type: 'FeatureCollection', features: [] }
  current.post = newPost(id, name)
  await autosaver.flush()
  autosaver.schedule()
  await autosaver.flush()
  await refreshPosts()
}

export async function closePost() {
  await autosaver.flush()
  current.post = undefined
}

export async function exportZip(): Promise<{ bytes: Uint8Array; warnings: string[] } | undefined> {
  const post = current.post
  if (!post) return
  await autosaver.flush()
  const { files, warnings } = await toTripFiles(post, current.geojson, {
    allTripsSource: blogInfo.value?.allTripsSource ?? '',
    existingFileNames: blogInfo.value?.existingFileNames.filter(
      // Files from this trip's own earlier export are not collisions.
      (n) => !Object.values(post.media).some((m) => m.file === n) || false
    ),
    getMedia: (id) => store.value.getMedia(id, 'original')
  })
  return { bytes: await zipTripFiles(files), warnings }
}

export const engineMismatch = computed(() => {
  const theirs = blogInfo.value?.engineCommit
  const ours = current.post?.engine
  return theirs && ours && !theirs.startsWith(ours) && !ours.startsWith(theirs) ? theirs : undefined
})

export interface ImportProgress {
  total: number
  done: number
  failed: string[]
}
export const importProgress = ref<ImportProgress>()

const MEDIA_FILE = /\.(jpe?g|png|gif|webp|m4v|mp4|mov|webm)$/i

/** Add picked files (a folder, the camera roll, or a drop) to the post's photo library. */
export async function importFiles(files: File[]) {
  const post = current.post
  if (!post) return
  const wanted = files.filter(
    (f) => MEDIA_FILE.test(f.name) && !f.webkitRelativePath.includes('source_files')
  )
  const progress: ImportProgress = reactive({ total: wanted.length, done: 0, failed: [] })
  importProgress.value = progress
  for (const file of wanted) {
    try {
      const meta = await readPhotoMeta(file)
      const { id, item } = makeMediaItem(post, file.name, meta)
      const size = item.kind === 'image' ? await imageSize(file) : undefined
      if (size) Object.assign(item, size)
      await store.value.putMedia(id, file)
      post.media[id] = item
    } catch (e) {
      progress.failed.push(`${file.name}: ${(e as Error).message}`)
    }
    progress.done++
  }
  setTimeout(() => {
    if (importProgress.value === progress && !progress.failed.length)
      importProgress.value = undefined
  }, 1500)
}

export async function deletePhoto(id: string) {
  if (!current.post) return
  removeMedia(current.post, id)
  await store.value.deleteMedia(id)
}

// Tab hidden or closing: write pending edits now rather than waiting for the debounce.
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') void autosaver.flush()
  })
  window.addEventListener('pagehide', () => void autosaver.flush())
}

// --- Geometry -------------------------------------------------------------------------------

import { parseGeoFile } from '../core/geo/import'
import { addFeatures } from '../core/geo/features'
import { ensureFeatureIds } from '../core/geometry'

export const geoError = ref('')

/** Read GPX, KML or GeoJSON files into the post's geometry. Features from every file are added. */
export async function importGeoFiles(files: File[]) {
  geoError.value = ''
  const post = current.post
  if (!post) return
  for (const file of files) {
    try {
      addFeatures(current.geojson, parseGeoFile(file.name, await file.text()))
    } catch (e) {
      geoError.value = `${file.name}: ${(e as Error).message}`
    }
  }
}

export function importGeoText(name: string, text: string) {
  geoError.value = ''
  try {
    addFeatures(current.geojson, parseGeoFile(name, text))
  } catch (e) {
    geoError.value = (e as Error).message
  }
}

// post.geometry says whether the trip has a geometry.geojson at all; keep it in step with the features.
watch(
  () => [current.post?.trip.id, current.geojson.features.length] as const,
  () => {
    const post = current.post
    if (!post) return
    ensureFeatureIds(current.geojson)
    if (current.geojson.features.length && !post.geometry)
      post.geometry = { file: 'geometry.geojson' }
    else if (!current.geojson.features.length && post.geometry) delete post.geometry
  }
)

// --- Mapbox token (per blog, this device only) -----------------------------------------------

const tokenKey = () => `sgeditor:mapboxToken:${connection.value.id}`
export const mapboxToken = ref(localStorage.getItem(tokenKey()) ?? '')
watch(connection, () => (mapboxToken.value = localStorage.getItem(tokenKey()) ?? ''))
export function setMapboxToken(token: string) {
  mapboxToken.value = token.trim()
  localStorage.setItem(tokenKey(), mapboxToken.value)
}
