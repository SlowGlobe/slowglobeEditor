import type { FeatureCollection } from 'geojson'
import type { MediaId, SgPost } from '../core/types'

export interface PostSummary {
  id: string
  name: string
  date: string
  updatedAt: number
  rev: number
}

export interface LoadedPost {
  post: SgPost
  geojson: FeatureCollection
  /** Local revision counter, bumped on every save. A cloud adapter can use it for conflict checks. */
  rev: number
}

/** The only thing the editor UI talks to. Adapters: LocalStore now, FolderStore and CloudflareStore later. */
export interface DraftStore {
  listPosts(): Promise<PostSummary[]>
  loadPost(id: string): Promise<LoadedPost>
  /** Returns the new revision. Pass `expectedRev` to refuse overwriting a newer save. */
  savePost(
    id: string,
    post: SgPost,
    geojson: FeatureCollection,
    expectedRev?: number
  ): Promise<number>
  deletePost(id: string): Promise<void>
  putMedia(id: MediaId, file: Blob): Promise<void>
  getMedia(id: MediaId, size: 'thumb' | 'original'): Promise<Blob>
  deleteMedia(id: MediaId): Promise<void>
}

export class RevisionConflictError extends Error {
  constructor(
    public postId: string,
    public expected: number,
    public actual: number
  ) {
    super(`Post ${postId} was saved elsewhere (revision ${actual}, expected ${expected})`)
    this.name = 'RevisionConflictError'
  }
}

export class NotFoundError extends Error {
  constructor(what: string) {
    super(`${what} not found`)
    this.name = 'NotFoundError'
  }
}

/** Bytes of media, kept apart from post JSON so each can use the best browser storage. */
export interface BlobStore {
  put(key: string, blob: Blob): Promise<void>
  get(key: string): Promise<Blob | undefined>
  delete(key: string): Promise<void>
}
