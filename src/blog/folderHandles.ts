import { openDb, reqToPromise, txDone } from '../storage/idb'

const DB = 'sgeditor-folders'
const STORE = 'handles'
const open = () => openDb(DB, 1, (db) => db.createObjectStore(STORE))

/** Directory handles survive reloads only if kept in IndexedDB; permission is re-asked per session. */
export async function saveHandle(key: string, handle: FileSystemDirectoryHandle) {
  const db = await open()
  const tx = db.transaction(STORE, 'readwrite')
  tx.objectStore(STORE).put(handle, key)
  await txDone(tx)
  db.close()
}

export async function loadHandle(key: string): Promise<FileSystemDirectoryHandle | undefined> {
  const db = await open()
  const out = await reqToPromise(db.transaction(STORE).objectStore(STORE).get(key))
  db.close()
  return out as FileSystemDirectoryHandle | undefined
}

export async function deleteHandle(key: string) {
  const db = await open()
  const tx = db.transaction(STORE, 'readwrite')
  tx.objectStore(STORE).delete(key)
  await txDone(tx)
  db.close()
}

type Permissioned = FileSystemDirectoryHandle & {
  queryPermission(d: { mode: 'readwrite' }): Promise<PermissionState>
  requestPermission(d: { mode: 'readwrite' }): Promise<PermissionState>
}

export async function hasPermission(handle: FileSystemDirectoryHandle) {
  return (await (handle as Permissioned).queryPermission({ mode: 'readwrite' })) === 'granted'
}

/** Must run inside a click handler: browsers only show the prompt after a user gesture. */
export async function requestPermission(handle: FileSystemDirectoryHandle) {
  return (await (handle as Permissioned).requestPermission({ mode: 'readwrite' })) === 'granted'
}

export const folderPickerSupported = () =>
  typeof window !== 'undefined' && 'showDirectoryPicker' in window
