// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'
import {
  addItems,
  insertGallery,
  mergeTextWithNext,
  moveItem,
  removeBlock,
  removeItem,
  removeMedia,
  setItemCaption,
  splitGallery,
  trayMediaIds,
  usedMediaIds
} from '../src/core/gallery'
import { makeMediaItem, parseExifDate, sortMediaIds, uniqueFileName } from '../src/core/media'
import type { GalleryBlock, SgPost } from '../src/core/types'

function post(): SgPost {
  return {
    format: 'sgpost',
    version: 1,
    engine: 'x',
    trip: {
      id: 't',
      name: 'T',
      date: '2025-01-01',
      locationText: '',
      overview: { center: [0, 0], zoom: 1 }
    },
    media: {
      m_a: { file: 'IMG_2.jpg', kind: 'image', takenAt: '2025-01-01T10:00:00' },
      m_b: { file: 'IMG_1.jpg', kind: 'image', takenAt: '2025-01-01T11:00:00' },
      m_c: { file: 'IMG_10.jpg', kind: 'image' },
      m_d: { file: 'IMG_3.jpg', kind: 'image', takenAt: '2025-01-01T09:00:00' }
    },
    blocks: [
      { id: 'b_h', type: 'header' },
      { id: 'b_t1', type: 'text', html: '<p>one</p>' },
      { id: 'b_g', type: 'gallery', items: ['m_a', 'm_b', 'm_c'], addPhotosToMap: true },
      { id: 'b_t2', type: 'text', html: '<p>two</p>' }
    ]
  }
}

describe('media helpers', () => {
  it('parses EXIF dates', () => {
    expect(parseExifDate('2024:09:06 10:41:19')).toBe('2024-09-06T10:41:19')
    expect(parseExifDate('0000:00:00 00:00:00')).toBeUndefined()
    expect(parseExifDate(undefined)).toBeUndefined()
    expect(parseExifDate('garbage')).toBeUndefined()
  })

  it('sorts by capture time, then name; photos without time go last', () => {
    const p = post()
    expect(sortMediaIds(p.media, Object.keys(p.media))).toEqual(['m_d', 'm_a', 'm_b', 'm_c'])
    expect(sortMediaIds(p.media, Object.keys(p.media), 'name')).toEqual([
      'm_b',
      'm_a',
      'm_d',
      'm_c'
    ])
  })

  it('makes unique file names', () => {
    expect(uniqueFileName('a.jpg', new Set(['a.jpg', 'a-2.jpg']))).toBe('a-3.jpg')
    expect(uniqueFileName('a.jpg', new Set())).toBe('a.jpg')
  })

  it('builds library items with EXIF source and detects videos', () => {
    const p = post()
    const photo = makeMediaItem(p, 'IMG_2.jpg', { takenAt: '2025-02-02T00:00:00', coords: [1, 2] })
    expect(photo.id).toMatch(/^m_/)
    expect(photo.item).toEqual({
      file: 'IMG_2-2.jpg',
      kind: 'image',
      takenAt: '2025-02-02T00:00:00',
      coords: [1, 2],
      coordsSource: 'exif'
    })
    expect(makeMediaItem(p, 'o_clip.m4v', {}).item).toEqual({ file: 'o_clip.m4v', kind: 'video' })
  })
})

describe('tray', () => {
  it('lists unused photos in time order, and header images count as used', () => {
    const p = post()
    expect(trayMediaIds(p)).toEqual(['m_d'])
    p.trip.headerImage = 'm_d'
    expect(trayMediaIds(p)).toEqual([])
    expect([...usedMediaIds(p)].sort()).toEqual(['m_a', 'm_b', 'm_c', 'm_d'])
  })
})

describe('gallery operations', () => {
  it('inserts a gallery after a block', () => {
    const p = post()
    const g = insertGallery(p, 'b_t1', ['m_d'])
    expect(p.blocks.map((b) => b.id)).toEqual(['b_h', 'b_t1', g.id, 'b_g', 'b_t2'])
    expect(insertGallery(p, null, [], 'photo').type).toBe('photo')
    expect(p.blocks[0]!.type).toBe('photo')
  })

  it('adds without duplicating, moves and removes', () => {
    const g = post().blocks[2] as GalleryBlock
    addItems(g, ['m_a', 'm_d'], 1)
    expect(g.items).toEqual(['m_a', 'm_d', 'm_b', 'm_c'])
    moveItem(g, 0, 3)
    expect(g.items).toEqual(['m_d', 'm_b', 'm_c', 'm_a'])
    removeItem(g, 1)
    expect(g.items).toEqual(['m_d', 'm_c', 'm_a'])
  })

  it('splits a gallery with a text block between and keeps its options', () => {
    const p = post()
    const { text, gallery } = splitGallery(p, 'b_g', 1)
    expect(p.blocks.map((b) => b.type)).toEqual([
      'header',
      'text',
      'gallery',
      'text',
      'gallery',
      'text'
    ])
    expect((p.blocks[2] as GalleryBlock).items).toEqual(['m_a'])
    expect(gallery.items).toEqual(['m_b', 'm_c'])
    expect(gallery.addPhotosToMap).toBe(true)
    expect(text).toMatchObject({ type: 'text', html: '<p></p>' })
    expect(() => splitGallery(p, 'b_g', 1)).toThrow('at least one photo')
    expect(() => splitGallery(p, 'b_t1', 1)).toThrow('not a gallery')
  })

  it('merges adjacent text and refuses otherwise', () => {
    const p = post()
    expect(mergeTextWithNext(p, 'b_t1')).toBe(false) // gallery follows
    removeBlock(p, 'b_g')
    expect(p.blocks.map((b) => b.id)).toEqual(['b_h', 'b_t1'])
    expect((p.blocks[1] as { html: string }).html).toBe('<p>one</p>\n<p>two</p>')
  })

  it('removing a photo from the library clears every use', () => {
    const p = post()
    p.trip.headerImage = 'm_a'
    removeMedia(p, 'm_a')
    expect(p.media.m_a).toBeUndefined()
    expect(p.trip.headerImage).toBeUndefined()
    expect((p.blocks[2] as GalleryBlock).items).toEqual(['m_b', 'm_c'])
  })

  it('captions turn bare ids into overrides and back', () => {
    const g = post().blocks[2] as GalleryBlock
    setItemCaption(g, 0, 'Hello')
    expect(g.items[0]).toEqual({ media: 'm_a', caption: 'Hello' })
    setItemCaption(g, 0, '')
    expect(g.items[0]).toBe('m_a')
  })
})
