const MIME = 'application/x-sg-media'

export interface MediaDrag {
  ids: string[]
  /** Set when dragging out of a gallery, so the drop can move rather than copy. */
  from?: { block: string; index: number }
}

export function startMediaDrag(e: DragEvent, ids: string[], from?: MediaDrag['from']) {
  e.dataTransfer?.setData(MIME, JSON.stringify({ ids, from } satisfies MediaDrag))
  if (e.dataTransfer) e.dataTransfer.effectAllowed = 'copyMove'
}

export function readDragIds(e: DragEvent): MediaDrag | undefined {
  const raw = e.dataTransfer?.getData(MIME)
  if (!raw) return undefined
  try {
    return JSON.parse(raw) as MediaDrag
  } catch {
    return undefined
  }
}
