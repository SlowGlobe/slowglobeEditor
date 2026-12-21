import type { BlobStore } from './types'

export class MemoryBlobStore implements BlobStore {
  private map = new Map<string, Blob>()
  async put(key: string, blob: Blob) {
    this.map.set(key, blob)
  }
  async get(key: string) {
    return this.map.get(key)
  }
  async delete(key: string) {
    this.map.delete(key)
  }
}

/** Origin Private File System: large files, no quota prompts, works on iOS Safari and Android. */
export class OpfsBlobStore implements BlobStore {
  constructor(private dirName: string) {}

  private async dir() {
    const root = await navigator.storage.getDirectory()
    return root.getDirectoryHandle(this.dirName, { create: true })
  }

  /** Keys may contain `/`; flatten so each blob is one file. */
  private fileName(key: string) {
    return encodeURIComponent(key)
  }

  async put(key: string, blob: Blob) {
    const handle = await (await this.dir()).getFileHandle(this.fileName(key), { create: true })
    const writable = await handle.createWritable()
    try {
      await writable.write(blob)
    } finally {
      await writable.close()
    }
  }

  async get(key: string) {
    try {
      const handle = await (await this.dir()).getFileHandle(this.fileName(key))
      return await handle.getFile()
    } catch (e) {
      if ((e as DOMException).name === 'NotFoundError') return undefined
      throw e
    }
  }

  async delete(key: string) {
    try {
      await (await this.dir()).removeEntry(this.fileName(key))
    } catch (e) {
      if ((e as DOMException).name !== 'NotFoundError') throw e
    }
  }
}
