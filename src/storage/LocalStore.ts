import type { FeatureCollection } from 'geojson'
import type { MediaId, SgPost } from '../core/types'
import { openDb, reqToPromise, txDone } from './idb'
import {
  NotFoundError,
  RevisionConflictError,
  type BlobStore,
  type DraftStore,
  type LoadedPost,
  type PostSummary
} from './types'

interface PostRecord {
  id: string
  post: SgPost
  geojson: FeatureCollection
  rev: number
  updatedAt: number
}

export interface LocalStoreOptions {
  /** Separates data per connected blog, so two blogs never share drafts. */
  blogId: string
  blobs: BlobStore
  /** Makes a small preview for the editor's own UI. Without it thumbnails are the originals. */
  makeThumbnail?: (original: Blob) => Promise<Blob>
  indexedDB?: IDBFactory
}

const POSTS = 'posts'

/** v1 default: post JSON in IndexedDB, photos in a BlobStore (OPFS in the browser). */
export class LocalStore implements DraftStore {
  private db: Promise<IDBDatabase>

  constructor(private opts: LocalStoreOptions) {
    this.db = openDb(
      `sgeditor:${opts.blogId}`,
      1,
      (db) => db.createObjectStore(POSTS, { keyPath: 'id' }),
      opts.indexedDB
    )
  }

  private async get(id: string): Promise<PostRecord | undefined> {
    const db = await this.db
    return reqToPromise(db.transaction(POSTS).objectStore(POSTS).get(id))
  }

  async listPosts(): Promise<PostSummary[]> {
    const db = await this.db
    const all = await reqToPromise<PostRecord[]>(db.transaction(POSTS).objectStore(POSTS).getAll())
    return all
      .map((r) => ({
        id: r.id,
        name: r.post.trip.name,
        date: r.post.trip.date,
        updatedAt: r.updatedAt,
        rev: r.rev
      }))
      .sort((a, b) => b.updatedAt - a.updatedAt)
  }

  async loadPost(id: string): Promise<LoadedPost> {
    const r = await this.get(id)
    if (!r) throw new NotFoundError(`Post ${id}`)
    return { post: r.post, geojson: r.geojson, rev: r.rev }
  }

  async savePost(
    id: string,
    post: SgPost,
    geojson: FeatureCollection,
    expectedRev?: number
  ): Promise<number> {
    const db = await this.db
    // Read and write in one transaction so the revision check can't race another tab.
    const tx = db.transaction(POSTS, 'readwrite')
    const store = tx.objectStore(POSTS)
    const existing = await reqToPromise<PostRecord | undefined>(store.get(id))
    const current = existing?.rev ?? 0
    if (expectedRev !== undefined && expectedRev !== current) {
      tx.abort()
      throw new RevisionConflictError(id, expectedRev, current)
    }
    const rev = current + 1
    // Structured clone drops Vue proxies' reactivity wrappers poorly; store plain JSON.
    const record: PostRecord = {
      id,
      post: JSON.parse(JSON.stringify(post)),
      geojson: JSON.parse(JSON.stringify(geojson)),
      rev,
      updatedAt: Date.now()
    }
    store.put(record)
    await txDone(tx)
    return rev
  }

  async deletePost(id: string): Promise<void> {
    const db = await this.db
    const tx = db.transaction(POSTS, 'readwrite')
    tx.objectStore(POSTS).delete(id)
    await txDone(tx)
  }

  async putMedia(id: MediaId, file: Blob): Promise<void> {
    await this.opts.blobs.put(`${id}/original`, file)
    if (this.opts.makeThumbnail) {
      await this.opts.blobs.put(`${id}/thumb`, await this.opts.makeThumbnail(file))
    }
  }

  async getMedia(id: MediaId, size: 'thumb' | 'original'): Promise<Blob> {
    const blob =
      (size === 'thumb' ? await this.opts.blobs.get(`${id}/thumb`) : undefined) ??
      (await this.opts.blobs.get(`${id}/original`))
    if (!blob) throw new NotFoundError(`Media ${id}`)
    return blob
  }

  async deleteMedia(id: MediaId): Promise<void> {
    await this.opts.blobs.delete(`${id}/original`)
    await this.opts.blobs.delete(`${id}/thumb`)
  }
}
