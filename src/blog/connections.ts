import type { BlogConnection } from './types'

const KEY = 'sgeditor:connections'
const ACTIVE = 'sgeditor:activeConnection'

export function loadConnections(storage: Storage = localStorage): BlogConnection[] {
  try {
    return JSON.parse(storage.getItem(KEY) ?? '[]') as BlogConnection[]
  } catch {
    return []
  }
}

export function saveConnection(conn: BlogConnection, storage: Storage = localStorage) {
  const all = loadConnections(storage).filter((c) => c.id !== conn.id)
  all.push(conn)
  storage.setItem(KEY, JSON.stringify(all))
}

export function removeConnection(id: string, storage: Storage = localStorage) {
  storage.setItem(KEY, JSON.stringify(loadConnections(storage).filter((c) => c.id !== id)))
  if (getActiveConnectionId(storage) === id) storage.removeItem(ACTIVE)
}

export function getActiveConnectionId(storage: Storage = localStorage) {
  return storage.getItem(ACTIVE) ?? undefined
}

export function setActiveConnectionId(id: string, storage: Storage = localStorage) {
  storage.setItem(ACTIVE, id)
}

export const STANDALONE: BlogConnection = {
  id: 'standalone',
  label: 'No blog (zip export only)',
  kind: 'standalone'
}
