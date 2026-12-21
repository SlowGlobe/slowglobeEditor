import { newBlockId } from './ids'
import { mergeHtml, isEmptyHtml } from './html'
import {
  type Block,
  type GalleryBlock,
  type GalleryItem,
  type MediaId,
  type SgPost,
  type TextBlock,
  type TimelineBlock
} from './types'
import { sortMediaIds, type SortMode } from './media'

export const isGallery = (b: Block): b is GalleryBlock => b.type === 'gallery' || b.type === 'photo'
export const isText = (b: Block): b is TextBlock => b.type === 'text'
export const itemMedia = (i: GalleryItem): MediaId => (typeof i === 'string' ? i : i.media)

export function usedMediaIds(post: SgPost): Set<MediaId> {
  const used = new Set<MediaId>()
  for (const b of post.blocks) {
    if (isGallery(b)) for (const i of b.items) used.add(itemMedia(i))
    if (b.type === 'timeline')
      for (const it of (b as TimelineBlock).items) if ('media' in it) used.add(it.media)
  }
  if (post.trip.headerImage) used.add(post.trip.headerImage)
  return used
}

/** Photos in the library that no block uses yet: nothing from the export gets forgotten. */
export function trayMediaIds(post: SgPost, mode: SortMode = 'time'): MediaId[] {
  const used = usedMediaIds(post)
  return sortMediaIds(
    post.media,
    Object.keys(post.media).filter((id) => !used.has(id)),
    mode
  )
}

function indexOfBlock(post: SgPost, blockId: string) {
  const i = post.blocks.findIndex((b) => b.id === blockId)
  if (i < 0) throw new Error(`Block ${blockId} not found`)
  return i
}

/** Insert a new gallery with these photos after a block (or at the start when `afterBlockId` is null). */
export function insertGallery(
  post: SgPost,
  afterBlockId: string | null,
  mediaIds: MediaId[],
  type: 'gallery' | 'photo' = 'gallery'
): GalleryBlock {
  const block: GalleryBlock = { id: newBlockId(), type, items: [...mediaIds] }
  post.blocks.splice(afterBlockId === null ? 0 : indexOfBlock(post, afterBlockId) + 1, 0, block)
  return block
}

/** Add photos to a gallery, at `at` or the end. Photos already in the gallery are skipped. */
export function addItems(block: GalleryBlock, mediaIds: MediaId[], at = block.items.length) {
  const have = new Set(block.items.map(itemMedia))
  const fresh = mediaIds.filter((id) => !have.has(id))
  block.items.splice(at, 0, ...fresh)
}

export function removeItem(block: GalleryBlock, index: number) {
  block.items.splice(index, 1)
}

export function moveItem(block: GalleryBlock, from: number, to: number) {
  const [item] = block.items.splice(from, 1)
  if (item !== undefined) block.items.splice(to, 0, item)
}

/**
 * Split a gallery before item `atIndex`: the rest moves to a new gallery after an empty text block,
 * ready for the next stretch of writing. Returns the new text and gallery blocks.
 */
export function splitGallery(post: SgPost, blockId: string, atIndex: number) {
  const i = indexOfBlock(post, blockId)
  const block = post.blocks[i]
  if (!block || !isGallery(block)) throw new Error(`Block ${blockId} is not a gallery`)
  if (atIndex <= 0 || atIndex >= block.items.length)
    throw new Error('Split needs at least one photo on each side')
  const { addPhotosToMap, smallThumbnails } = block
  const tail: GalleryBlock = {
    id: newBlockId(),
    type: block.type,
    items: block.items.splice(atIndex),
    ...(addPhotosToMap !== undefined && { addPhotosToMap }),
    ...(smallThumbnails !== undefined && { smallThumbnails })
  }
  const text: TextBlock = { id: newBlockId(), type: 'text', html: '<p></p>' }
  post.blocks.splice(i + 1, 0, text, tail)
  return { text, gallery: tail }
}

/** Join a text block with the text block after it. Returns false if the next block isn't text. */
export function mergeTextWithNext(post: SgPost, blockId: string): boolean {
  const i = indexOfBlock(post, blockId)
  const a = post.blocks[i]
  const b = post.blocks[i + 1]
  if (!a || !b || !isText(a) || !isText(b)) return false
  a.html = mergeHtml(a.html, b.html)
  post.blocks.splice(i + 1, 1)
  return true
}

/** Remove a block; if that leaves two text blocks side by side, join them. */
export function removeBlock(post: SgPost, blockId: string) {
  const i = indexOfBlock(post, blockId)
  post.blocks.splice(i, 1)
  const before = post.blocks[i - 1]
  if (before && isText(before)) mergeTextWithNext(post, before.id)
}

/** Delete a photo from the library and from every gallery that used it. */
export function removeMedia(post: SgPost, mediaId: MediaId) {
  delete post.media[mediaId]
  if (post.trip.headerImage === mediaId) delete post.trip.headerImage
  for (const b of post.blocks) {
    if (isGallery(b)) b.items = b.items.filter((i) => itemMedia(i) !== mediaId)
    if (b.type === 'timeline') {
      const t = b as TimelineBlock
      t.items = t.items.filter((it) => !('media' in it) || it.media !== mediaId)
    }
  }
}

/** Set the caption for one use of a photo, turning a bare id into an override object when needed. */
export function setItemCaption(block: GalleryBlock, index: number, caption: string) {
  const item = block.items[index]
  if (item === undefined) return
  const ref = typeof item === 'string' ? { media: item } : item
  if (caption) ref.caption = caption
  else delete ref.caption
  block.items[index] = ref.caption !== undefined || ref.coords !== undefined ? ref : ref.media
}

export { isEmptyHtml }

/** The `list` prop SGGallery and SGPhoto take: bare file names, or objects when a caption or location is set. */
export function resolveGalleryList(post: SgPost, block: GalleryBlock) {
  const out: Array<string | { img: string; caption?: string; coords?: [number, number] }> = []
  for (const item of block.items) {
    const ref = typeof item === 'string' ? { media: item } : item
    const media = post.media[ref.media]
    if (!media) throw new Error(`Media ${ref.media} is not in the post's media library`)
    const caption = ref.caption ?? media.caption
    // Library coordinates (EXIF, track match) only reach the map when the gallery asks for them.
    const coords = ref.coords ?? (block.addPhotosToMap ? media.coords : undefined)
    out.push(
      caption === undefined && coords === undefined
        ? media.file
        : { img: media.file, caption, coords }
    )
  }
  return out
}
