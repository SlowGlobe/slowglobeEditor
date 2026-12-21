import type { BlogSource, BlogWriter } from './types'

/** Reads a local blog checkout through the File System Access API (desktop Chrome or Edge). */
export class FolderSource implements BlogSource, BlogWriter {
  constructor(private root: FileSystemDirectoryHandle) {}

  private async dirAt(path: string[]) {
    let dir = this.root
    for (const part of path) dir = await dir.getDirectoryHandle(part)
    return dir
  }

  async readText(path: string) {
    const parts = path.split('/')
    try {
      const dir = await this.dirAt(parts.slice(0, -1))
      return await (await (await dir.getFileHandle(parts.at(-1)!)).getFile()).text()
    } catch (e) {
      if ((e as DOMException).name === 'NotFoundError') return undefined
      throw e
    }
  }

  async readBinary(path: string) {
    const parts = path.split('/')
    try {
      const dir = await this.dirAt(parts.slice(0, -1))
      return await (await dir.getFileHandle(parts.at(-1)!)).getFile()
    } catch (e) {
      if ((e as DOMException).name === 'NotFoundError') return undefined
      throw e
    }
  }

  /** Create or replace a file, making any missing folders on the way. */
  async writeFile(path: string, data: string | Uint8Array | Blob) {
    const parts = path.split('/')
    let dir = this.root
    for (const part of parts.slice(0, -1))
      dir = await dir.getDirectoryHandle(part, { create: true })
    const handle = await dir.getFileHandle(parts.at(-1)!, { create: true })
    const out = await handle.createWritable()
    try {
      await out.write(data as FileSystemWriteChunkType)
    } finally {
      await out.close()
    }
  }

  /** A submodule checkout keeps its commit in the engine folder's own .git; read HEAD from there. */
  async engineCommit() {
    try {
      const engine = await this.dirAt(['engine'])
      const gitFile = await (await engine.getFileHandle('.git')).getFile()
      const gitdir = /gitdir:\s*(.+)/.exec(await gitFile.text())?.[1]?.trim()
      if (!gitdir) return undefined
      const parts = gitdir.split('/').filter((p) => p && p !== '.')
      // "../.git/modules/engine": walk up from engine/ to the root, then down.
      const up = parts.filter((p) => p === '..').length - 1
      if (up !== 0) return undefined
      const target = await this.dirAt(parts.filter((p) => p !== '..'))
      return (await (await (await target.getFileHandle('HEAD')).getFile()).text()).trim()
    } catch {
      return undefined
    }
  }

  /** Only the part of the tree the editor cares about: trips/<id>/{files,images,videos}. */
  async listPaths() {
    const out: string[] = []
    let trips: FileSystemDirectoryHandle
    try {
      trips = await this.dirAt(['trips'])
    } catch {
      return out
    }
    for await (const [name, handle] of trips.entries()) {
      if (handle.kind === 'file') {
        out.push(`trips/${name}`)
        continue
      }
      for await (const [sub, subHandle] of (handle as FileSystemDirectoryHandle).entries()) {
        if (subHandle.kind === 'file') out.push(`trips/${name}/${sub}`)
        else if (sub === 'images' || sub === 'videos')
          for await (const [file] of (subHandle as FileSystemDirectoryHandle).entries())
            out.push(`trips/${name}/${sub}/${file}`)
      }
    }
    return out
  }
}
