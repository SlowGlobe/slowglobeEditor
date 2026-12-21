import { DEFAULT_OVERVIEW } from '../core/geo/features'
import { newBlockId, newMediaId } from '../core/ids'
import { KNOWN_BLOCK_TYPES, type Block, type SgPost } from '../core/types'
import { newFeatureId } from '../core/ids'

export const ENGINE_COMMIT = '4dd5939'

export function newPost(id: string, name: string): SgPost {
  return {
    format: 'sgpost',
    version: 1,
    engine: ENGINE_COMMIT,
    trip: {
      id,
      name,
      date: new Date().toISOString().slice(0, 10),
      locationText: '',
      overview: { center: [...DEFAULT_OVERVIEW.center], zoom: DEFAULT_OVERVIEW.zoom }
    },
    media: {},
    blocks: [
      { id: newBlockId(), type: 'header' },
      { id: newBlockId(), type: 'text', html: '<p>Words here.</p>' }
    ]
  }
}

export function newBlock(type: string): Block {
  const id = newBlockId()
  switch (type) {
    case 'text':
      return { id, type, html: '<p></p>' }
    case 'gallery':
    case 'photo':
      return { id, type, items: [] }
    case 'mapCutout':
      return { id, type, fit: 'all' }
    case 'mapOrbit':
      return { id, type, center: [0, 0], zoom: 12 }
    case 'mapFollow':
      return { id, type, feature: newFeatureId(), follow: true }
    case 'embed':
      return { id, type, provider: 'spotify', url: '' }
    case 'timeline':
      return { id, type, items: [] }
    case 'raw':
      return { id, type, vue: '' }
    default:
      return { id, type } as Block
  }
}

export const ADDABLE_TYPES = KNOWN_BLOCK_TYPES
export { newMediaId }
