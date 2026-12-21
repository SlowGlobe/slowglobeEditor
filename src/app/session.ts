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
import {
  isWriter,
  readBlogInfo,
  type BlogConnection,
  type BlogInfo,
  type BlogSource
} from '../blog/types'
import { GithubSource } from '../blog/github'
import { FolderSource } from '../blog/folder'
import { readTrip } from '../blog/importTrip'
import { GithubPublisher, type PublishMode, type PublishResult } from '../blog/githubPublish'
import { loadHandle, hasPermission, requestPermission, saveHandle } from '../blog/folderHandles'
import {
  findConflicts,
  hashTracked,
  rememberHashes,
  trackedPaths,
  type Conflict
} from '../core/sync'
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

/** Set when a folder connection exists but the browser wants the user to allow access again. */
export const needsFolderPermission = ref(false)

async function sourceFor(conn: BlogConnection): Promise<BlogSource | undefined> {
  needsFolderPermission.value = false
  if (conn.kind === 'github') return new GithubSource(conn)
  if (conn.kind === 'folder') {
    const handle = await loadHandle(conn.handleKey)
    if (!handle) throw new Error('The blog folder is no longer remembered; connect it again')
    if (!(await hasPermission(handle))) {
      needsFolderPermission.value = true
      throw new Error('Allow access to the blog folder to continue')
    }
    return new FolderSource(handle)
  }
  return undefined
}

/** Run from a click: the browser only shows its permission prompt after a user gesture. */
export async function allowFolderAccess() {
  const conn = connection.value
  if (conn.kind !== 'folder') return
  const handle = await loadHandle(conn.handleKey)
  if (handle && (await requestPermission(handle))) await refreshBlogInfo()
}

/** Pick a local blog checkout. Chromium only; the handle is remembered across visits. */
export async function addFolderConnection() {
  const picker = (
    window as unknown as {
      showDirectoryPicker: (o: { mode: 'readwrite' }) => Promise<FileSystemDirectoryHandle>
    }
  ).showDirectoryPicker
  const handle = await picker.call(window, { mode: 'readwrite' })
  const id = `folder-${handle.name}`
  await saveHandle(id, handle)
  await addConnection({ id, label: `Folder: ${handle.name}`, kind: 'folder', handleKey: id })
}

export async function refreshPosts() {
  posts.value = await store.value.listPosts()
}

export async function refreshBlogInfo() {
  blogInfo.value = undefined
  blogError.value = undefined
  try {
    const source = await sourceFor(connection.value)
    if (!source) return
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

async function generate(withMedia: boolean) {
  const post = current.post!
  await autosaver.flush()
  return await toTripFiles(post, current.geojson, {
    allTripsSource: blogInfo.value?.allTripsSource ?? '',
    existingFileNames: blogInfo.value?.existingFileNames.filter(
      // Files from this trip's own earlier export are not collisions.
      (n) => !Object.values(post.media).some((m) => m.file === n)
    ),
    getMedia: withMedia ? (id) => store.value.getMedia(id, 'original') : undefined
  })
}

/** Remember what we just wrote, so the next export can tell if the blog's copy was edited since. */
function recordSync(files: Map<string, unknown>) {
  const post = current.post
  if (!post) return
  const texts = new Map<string, string | undefined>()
  for (const p of trackedPaths(post.trip.id)) {
    const f = files.get(p)
    if (typeof f === 'string') texts.set(p, f)
  }
  post.sync = { files: rememberHashes(post.sync?.files, hashTracked(post.trip.id, texts)) }
}

/**
 * Files in the blog that an export would overwrite and that were changed there since this draft
 * last imported or exported them. Empty when there is no blog to compare with.
 */
export async function checkOverwrite(): Promise<Conflict[]> {
  const post = current.post
  if (!post) return []
  const source = await sourceFor(connection.value)
  if (!source) return []
  const { files } = await generate(false)
  const remote = new Map<string, string | undefined>()
  for (const p of trackedPaths(post.trip.id)) remote.set(p, await source.readText(p))
  return findConflicts(post.trip.id, files, remote, post.sync?.files)
}

export async function exportZip(): Promise<{ bytes: Uint8Array; warnings: string[] } | undefined> {
  if (!current.post) return
  const { files, warnings } = await generate(true)
  const bytes = await zipTripFiles(files)
  recordSync(files)
  return { bytes, warnings }
}

/** Write the trip straight into a connected local checkout. New photos only: existing ones stay. */
export async function writeToFolder(): Promise<
  { written: string[]; warnings: string[] } | undefined
> {
  if (!current.post) return
  const source = await sourceFor(connection.value)
  if (!source || !isWriter(source)) throw new Error('Connect a local blog folder to write into it')
  const { files, warnings } = await generate(true)
  const have = new Set(await source.listPaths())
  const written: string[] = []
  for (const [path, data] of files) {
    if (/\/(images|videos)\//.test(path) && have.has(path)) continue
    await source.writeFile(path, data)
    written.push(path)
  }
  recordSync(files)
  await refreshBlogInfo()
  return { written, warnings }
}

// --- Publishing to GitHub ----------------------------------------------------------------------

const modeKey = () => `sgeditor:publishMode:${connection.value.id}`
const readMode = (): PublishMode => {
  const v = localStorage.getItem(modeKey())
  return v === 'branch' || v === 'direct' ? v : 'pr'
}
export const publishMode = ref<PublishMode>(readMode())
watch(connection, () => (publishMode.value = readMode()))
export function setPublishMode(mode: PublishMode) {
  publishMode.value = mode
  localStorage.setItem(modeKey(), mode)
}

/** Commit the trip (files, new photos, allTrips entry) to the connected GitHub repo in one commit. */
export async function publishTrip(): Promise<
  { result: PublishResult; warnings: string[] } | undefined
> {
  const conn = connection.value
  const post = current.post
  if (!post) return
  if (conn.kind !== 'github') throw new Error('Connect a GitHub repo to publish')
  const source = new GithubSource(conn)
  const { files, warnings } = await generate(true)
  const have = new Set(await source.listPaths())
  const skip = new Set(
    [...files.keys()].filter((p) => /\/(images|videos)\//.test(p) && have.has(p))
  )
  const result = await new GithubPublisher(conn).publish({
    tripId: post.trip.id,
    tripName: post.trip.name,
    files,
    skip,
    mode: publishMode.value,
    notes: warnings,
    isNewTrip: !blogInfo.value?.existingTripIds.includes(post.trip.id)
  })
  recordSync(files)
  if (result.mode === 'direct') await refreshBlogInfo()
  return { result, warnings }
}

// --- Importing a trip from the blog ---------------------------------------------------------

export const importReport = ref<{ tripId: string; warnings: string[] }>()

/** Open a trip that already exists in the blog as an editable draft. */
export async function importTrip(tripId: string) {
  const source = await sourceFor(connection.value)
  if (!source) throw new Error('Connect a blog to import from it')
  await closePost()
  const imported = await readTrip(source, tripId, { engine: blogInfo.value?.engineCommit })
  const progress: ImportProgress = reactive({
    total: imported.mediaPaths.size,
    done: 0,
    failed: []
  })
  importProgress.value = progress

  if (posts.value.some((p) => p.id === tripId)) await store.value.deletePost(tripId)
  const queue = [...imported.mediaPaths]
  const worker = async () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      const [id, path] = next
      const item = imported.post.media[id]!
      try {
        const blob = await source.readBinary(path)
        if (!blob) throw new Error('not found')
        const meta = await readPhotoMeta(blob)
        // Capture time only. GPS from EXIF would put photos on the map that the author never placed there.
        if (meta.takenAt) item.takenAt = meta.takenAt
        const size = item.kind === 'image' ? await imageSize(blob) : undefined
        if (size) Object.assign(item, size)
        await store.value.putMedia(id, blob)
      } catch (e) {
        progress.failed.push(`${item.file}: ${(e as Error).message}`)
      }
      progress.done++
    }
  }
  await Promise.all([worker(), worker(), worker()])

  current.geojson = imported.geojson
  current.post = imported.post
  current.rev = 0
  await autosaver.flush()
  autosaver.schedule()
  await autosaver.flush()
  await refreshPosts()
  importReport.value = {
    tripId,
    warnings: [...imported.warnings, ...progress.failed.map((f) => `Could not fetch ${f}`)]
  }
  importProgress.value = undefined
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
